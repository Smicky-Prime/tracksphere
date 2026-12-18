// Handles the links from verification and password-reset emails.
import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { MapPin } from "lucide-react";
import { api, ApiError } from "../lib/api";

export default function ResetPage() {
  const [params] = useSearchParams();
  const token = params.get("token") || "";
  const verifyMode = params.get("mode") === "verify";
  const [status, setStatus] = useState<"idle" | "working" | "done" | "error">("idle");
  const [message, setMessage] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const verifyStarted = useRef(false);

  useEffect(() => {
    if (!verifyMode || verifyStarted.current) return;
    verifyStarted.current = true;
    if (!token) {
      setStatus("error");
      setMessage("This link is missing its token.");
      return;
    }
    setStatus("working");
    api("/auth/verify", { method: "POST", json: { token } })
      .then(() => {
        setStatus("done");
        setMessage("Your email address is verified. You can close this page.");
      })
      .catch((err) => {
        setStatus("error");
        setMessage(err instanceof ApiError ? err.message : "Verification failed.");
      });
  }, [verifyMode, token]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (password.length < 8) {
      setStatus("error");
      setMessage("Password must be at least 8 characters.");
      return;
    }
    if (password !== confirm) {
      setStatus("error");
      setMessage("The two passwords do not match.");
      return;
    }
    setStatus("working");
    try {
      await api("/auth/reset", { method: "POST", json: { token, password } });
      setStatus("done");
      setMessage("Your password was changed. You can sign in with the new password now.");
    } catch (err) {
      setStatus("error");
      setMessage(err instanceof ApiError ? err.message : "Could not reset the password.");
    }
  };

  return (
    <div className="grid min-h-screen place-items-center px-4 py-8">
      <div className="w-full max-w-md rounded-3xl border border-white/10 bg-[#070d19]/80 p-7 shadow-2xl shadow-black/50 backdrop-blur-xl">
        <div className="mb-6 flex items-center gap-2.5">
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-cyan-400 to-blue-600 text-slate-950">
            <MapPin size={18} />
          </span>
          <span className="font-display text-xl font-semibold text-white">TrackSphere</span>
        </div>

        {!verifyMode ? (
          <>
            <h1 className="font-display text-2xl font-semibold text-white">Choose a new password</h1>
            <p className="mt-1 text-sm muted">Enter a new password for your account.</p>
            <form onSubmit={submit} className="mt-5 space-y-4">
              <div>
                <label className="label" htmlFor="reset-password">
                  New password
                </label>
                <input
                  id="reset-password"
                  type="password"
                  className="input"
                  autoComplete="new-password"
                  placeholder="At least 8 characters"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={status === "working" || status === "done"}
                />
              </div>
              <div>
                <label className="label" htmlFor="reset-confirm">
                  Repeat password
                </label>
                <input
                  id="reset-confirm"
                  type="password"
                  className="input"
                  autoComplete="new-password"
                  placeholder="Repeat the password"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  disabled={status === "working" || status === "done"}
                />
              </div>
              <button type="submit" className="btn btn-primary w-full py-2.5" disabled={status === "working" || status === "done" || !token}>
                {status === "working" ? "Saving…" : "Change password"}
              </button>
            </form>
          </>
        ) : (
          <h1 className="font-display text-2xl font-semibold text-white">Email verification</h1>
        )}

        {status === "done" ? (
          <div className="mt-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">{message}</div>
        ) : null}
        {status === "error" ? (
          <div className="mt-4 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">{message}</div>
        ) : null}
        {status === "working" && verifyMode ? <p className="mt-4 text-sm muted">Checking your link…</p> : null}
        {!token && verifyMode ? null : null}

        <div className="mt-6 text-sm">
          <Link to="/" className="text-cyan-300 hover:underline">
            Go to TrackSphere
          </Link>
        </div>
      </div>
    </div>
  );
}
