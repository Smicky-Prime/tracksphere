// Sign in, create account and forgot-password screens.
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { MapPin, ShieldCheck, Wifi, Map as MapIcon } from "lucide-react";
import { api, ApiError, type AuthConfig, type User } from "../lib/api";
import { useAuth } from "../state/Auth";

declare global {
  interface Window {
    google?: any;
  }
}

type Mode = "login" | "register" | "forgot";

const FEATURES = [
  { icon: MapIcon, title: "Live location", text: "HD maps with trails, accuracy and follow mode." },
  { icon: Wifi, title: "Network intelligence", text: "Wi-Fi signal, battery and connection health." },
  { icon: ShieldCheck, title: "Consent first", text: "Tracking starts only after the phone approves it." },
];

export default function AuthPage({ redirectTo = "/" }: { redirectTo?: string }) {
  const { setUser } = useAuth();
  const navigate = useNavigate();
  const [mode, setMode] = useState<Mode>("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [devLink, setDevLink] = useState<string | null>(null);
  const [config, setConfig] = useState<AuthConfig | null>(null);
  const googleRef = useRef<HTMLDivElement | null>(null);
  const googleInitialized = useRef(false);

  useEffect(() => {
    let cancelled = false;
    api<AuthConfig>("/auth/config")
      .then((cfg) => {
        if (!cancelled) setConfig(cfg);
      })
      .catch(() => {
        if (!cancelled) setConfig({ googleClientId: null, googleEnabled: false, devLinks: true });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleGoogleCredential = useCallback(
    async (response: { credential?: string }) => {
      if (!response?.credential) return;
      setBusy(true);
      setError(null);
      try {
        const data = await api<{ user: User }>("/auth/google", { method: "POST", json: { credential: response.credential } });
        setUser(data.user);
        navigate(redirectTo || "/", { replace: true });
      } catch (err) {
        setError(err instanceof ApiError ? err.message : "Google sign-in failed.");
      } finally {
        setBusy(false);
      }
    },
    [navigate, redirectTo, setUser],
  );

  // Google Identity Services button.
  useEffect(() => {
    const clientId = config?.googleClientId;
    if (!clientId || !googleRef.current || googleInitialized.current) return;
    const render = () => {
      if (!window.google?.accounts?.id || !googleRef.current || googleInitialized.current) return;
      googleInitialized.current = true;
      window.google.accounts.id.initialize({
        client_id: clientId,
        callback: handleGoogleCredential,
        ux_mode: "popup",
      });
      window.google.accounts.id.renderButton(googleRef.current, {
        theme: "filled_black",
        size: "large",
        shape: "pill",
        text: "continue_with",
        logo_alignment: "left",
        width: 320,
      });
    };
    const existing = document.getElementById("gsi-script") as HTMLScriptElement | null;
    if (window.google?.accounts?.id) {
      render();
      return;
    }
    if (existing) {
      existing.addEventListener("load", render);
      return () => existing.removeEventListener("load", render);
    }
    const script = document.createElement("script");
    script.id = "gsi-script";
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.defer = true;
    script.addEventListener("load", render);
    document.head.appendChild(script);
    return () => script.removeEventListener("load", render);
  }, [config?.googleClientId, handleGoogleCredential]);

  const switchMode = (next: Mode) => {
    setMode(next);
    setError(null);
    setNotice(null);
    setDevLink(null);
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setDevLink(null);
    if (mode === "forgot") {
      setBusy(true);
      try {
        const data = await api<{ ok: boolean; devLink: string | null }>("/auth/forgot", { method: "POST", json: { email: email.trim() } });
        setNotice("If an account exists for that email, a reset link has been sent. Check your inbox.");
        if (data.devLink) setDevLink(data.devLink);
      } catch (err) {
        setError(err instanceof ApiError ? err.message : "Could not send the reset link.");
      } finally {
        setBusy(false);
      }
      return;
    }
    if (!email.trim()) {
      setError("Enter your email address.");
      return;
    }
    if (!password) {
      setError("Enter your password.");
      return;
    }
    if (mode === "register" && !name.trim()) {
      setError("Enter your name.");
      return;
    }
    setBusy(true);
    try {
      const path = mode === "login" ? "/auth/login" : "/auth/register";
      const payload = mode === "login" ? { email: email.trim(), password } : { name: name.trim(), email: email.trim(), password };
      const data = await api<{ user: User; devLink?: string | null }>(path, { method: "POST", json: payload });
      setUser(data.user);
      navigate(redirectTo || "/", { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid min-h-screen place-items-center px-4 py-8">
      <div className="grid w-full max-w-4xl overflow-hidden rounded-3xl border border-white/10 bg-[#070d19]/80 shadow-2xl shadow-black/50 backdrop-blur-xl md:grid-cols-2">
        {/* Brand panel */}
        <div className="relative hidden flex-col justify-between overflow-hidden bg-gradient-to-br from-cyan-500/15 via-blue-600/10 to-transparent p-8 md:flex">
          <div>
            <div className="flex items-center gap-2.5">
              <span className="grid h-10 w-10 place-items-center rounded-xl bg-gradient-to-br from-cyan-400 to-blue-600 text-slate-950 shadow-lg shadow-cyan-500/25">
                <MapPin size={20} />
              </span>
              <span className="font-display text-2xl font-semibold text-white">TrackSphere</span>
            </div>
            <p className="mt-6 font-display text-3xl font-semibold leading-tight text-white">
              Your phones,
              <br />
              on one live map.
            </p>
            <p className="mt-3 text-sm leading-relaxed text-slate-300">
              A private control room for the devices you own. Location, Wi-Fi signal, battery and remote alerts — with consent on the device first.
            </p>
          </div>
          <ul className="mt-8 space-y-4">
            {FEATURES.map((f) => (
              <li key={f.title} className="flex items-start gap-3">
                <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-cyan-300/20 bg-cyan-400/10 text-cyan-200">
                  <f.icon size={16} />
                </span>
                <span>
                  <span className="block text-sm font-semibold text-slate-100">{f.title}</span>
                  <span className="block text-xs text-slate-400">{f.text}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>

        {/* Form panel */}
        <div className="p-6 sm:p-8">
          <div className="mb-5 flex items-center gap-2 md:hidden">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-cyan-400 to-blue-600 text-slate-950">
              <MapPin size={18} />
            </span>
            <span className="font-display text-xl font-semibold text-white">TrackSphere</span>
          </div>

          <h1 className="font-display text-2xl font-semibold text-white">
            {mode === "login" ? "Welcome back" : mode === "register" ? "Create your account" : "Reset your password"}
          </h1>
          <p className="mt-1 text-sm muted">
            {mode === "login"
              ? "Sign in to open your dashboard."
              : mode === "register"
                ? "Use Google or an email and password."
                : "We will send a reset link to your email."}
          </p>

          {error ? (
            <div className="mt-4 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200" role="alert">
              {error}
            </div>
          ) : null}
          {notice ? (
            <div className="mt-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">
              {notice}
              {devLink ? (
                <div className="mt-2 break-all">
                  <a href={devLink} className="font-medium text-cyan-200 underline">
                    Local development link: open reset page
                  </a>
                </div>
              ) : null}
            </div>
          ) : null}

          <form onSubmit={submit} className="mt-5 space-y-4" noValidate>
            {mode === "register" ? (
              <div>
                <label className="label" htmlFor="auth-name">
                  Name
                </label>
                <input
                  id="auth-name"
                  className="input"
                  autoComplete="name"
                  placeholder="Your name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  disabled={busy}
                  maxLength={80}
                />
              </div>
            ) : null}
            <div>
              <label className="label" htmlFor="auth-email">
                Email
              </label>
              <input
                id="auth-email"
                className="input"
                type="email"
                inputMode="email"
                autoComplete="email"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={busy}
                maxLength={254}
              />
            </div>
            {mode !== "forgot" ? (
              <div>
                <label className="label" htmlFor="auth-password">
                  Password
                </label>
                <input
                  id="auth-password"
                  className="input"
                  type="password"
                  autoComplete={mode === "login" ? "current-password" : "new-password"}
                  placeholder={mode === "register" ? "At least 8 characters" : "Your password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={busy}
                  maxLength={200}
                />
              </div>
            ) : null}

            <button type="submit" className="btn btn-primary w-full py-2.5" disabled={busy}>
              {busy ? "Please wait…" : mode === "login" ? "Sign in" : mode === "register" ? "Create account" : "Send reset link"}
            </button>
          </form>

          {mode !== "forgot" && config?.googleEnabled ? (
            <>
              <div className="my-5 flex items-center gap-3 text-xs muted">
                <span className="h-px flex-1 bg-white/10" />
                or
                <span className="h-px flex-1 bg-white/10" />
              </div>
              <div ref={googleRef} className="flex min-h-[40px] justify-center" />
              {busy ? <p className="mt-2 text-center text-xs muted">Checking Google sign-in…</p> : null}
            </>
          ) : null}
          {mode === "login" && config && !config.googleEnabled ? (
            <p className="mt-4 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs muted">
              Google sign-in is not set up yet. Email and password sign-in works. To enable Google, set <code className="text-slate-300">GOOGLE_CLIENT_ID</code> on the server.
            </p>
          ) : null}

          <div className="mt-6 flex flex-wrap items-center justify-between gap-2 text-sm">
            {mode === "login" ? (
              <>
                <button type="button" className="text-cyan-300 hover:underline" onClick={() => switchMode("register")}>
                  New here? Create an account
                </button>
                <button type="button" className="muted hover:text-slate-200" onClick={() => switchMode("forgot")}>
                  Forgot password?
                </button>
              </>
            ) : (
              <button type="button" className="text-cyan-300 hover:underline" onClick={() => switchMode("login")}>
                Back to sign in
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
