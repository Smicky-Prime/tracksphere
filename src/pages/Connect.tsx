// Phone connector (/connect): consent, location sharing, device controls and lock screen.
// This page runs on the phone. Sliders and switches are large for touch.
import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Bell, Check, Lightbulb, Lock, LogOut, MapPin, Pause, Play, ShieldCheck, Vibrate, Volume2, X } from "lucide-react";
import AuthPage from "./AuthPage";
import { FullScreenLoader } from "../components/ui";
import { api, ApiError, type Device } from "../lib/api";
import { accuracyQuality, pickBestFix, pruneFixes, type GpsFix } from "../lib/gps";
import { clearNetworkNameCache, lookupNetworkName, readNetworkInfo, type NetworkInfo } from "../lib/network";
import { useAuth } from "../state/Auth";
import { fmtCoord, fmtDuration, fmtTime, statusInfo, timeAgo } from "../lib/util";

type Phase = "loading" | "consent" | "tracking" | "revoked" | "error";
type Fix = GpsFix;

function describeClient(): { name: string; model: string; os: string } {
  const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
  let model = "Computer";
  let os = "Unknown";
  if (/iPhone/i.test(ua)) {
    model = "iPhone";
    os = "iOS";
  } else if (/iPad/i.test(ua)) {
    model = "iPad";
    os = "iPadOS";
  } else if (/Android/i.test(ua)) {
    model = "Android phone";
    os = "Android";
  } else if (/Windows/i.test(ua)) {
    model = "Windows PC";
    os = "Windows";
  } else if (/Macintosh|Mac OS X/i.test(ua)) {
    model = "Mac";
    os = "macOS";
  } else if (/Linux/i.test(ua)) {
    model = "Linux computer";
    os = "Linux";
  }
  let browser = "Browser";
  if (/Edg\//i.test(ua)) browser = "Edge";
  else if (/OPR\//i.test(ua)) browser = "Opera";
  else if (/Chrome\//i.test(ua) && !/Chromium/i.test(ua)) browser = "Chrome";
  else if (/Firefox\//i.test(ua)) browser = "Firefox";
  else if (/Safari\//i.test(ua)) browser = "Safari";
  return { name: `${browser} on ${model}`, model, os };
}

function urlBase64ToUint8Array(base64: string): Uint8Array {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const normalized = (base64 + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(normalized);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

export default function ConnectPage() {
  const { user, loading: authLoading, logout } = useAuth();
  const [phase, setPhase] = useState<Phase>("loading");
  const [device, setDevice] = useState<Device | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [telemetryError, setTelemetryError] = useState<string | null>(null);
  const [geoError, setGeoError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [allowControls, setAllowControls] = useState(false);
  const [lockCode, setLockCode] = useState("");
  const [lastFix, setLastFix] = useState<Fix | null>(null);
  const [network, setNetwork] = useState<NetworkInfo>(() => readNetworkInfo());
  const [networkName, setNetworkName] = useState<string | null>(null);
  const [startedAt, setStartedAt] = useState<number>(Date.now());
  const [nowTick, setNowTick] = useState(0);

  const [locked, setLocked] = useState(false);
  const [unlockCode, setUnlockCode] = useState("");
  const [unlockError, setUnlockError] = useState<string | null>(null);

  const [alarmOn, setAlarmOn] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [pushState, setPushState] = useState<"off" | "busy" | "on">("off");

  const deviceRef = useRef<Device | null>(null);
  const fixesRef = useRef<Fix[]>([]);
  const lastFixRef = useRef<Fix | null>(null);
  const batteryRef = useRef<{ battery: number | null; charging: boolean | null }>({ battery: null, charging: null });
  const audioRef = useRef<any>(null);
  const alarmRef = useRef<any>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const ackRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    deviceRef.current = device;
  }, [device]);

  // Battery level and charging state (where the browser exposes them).
  useEffect(() => {
    let bat: any = null;
    let onChange: (() => void) | null = null;
    try {
      const getBattery = (navigator as any).getBattery;
      if (typeof getBattery === "function") {
        void getBattery.call(navigator).then((b: any) => {
          bat = b;
          onChange = () => {
            batteryRef.current = { battery: Math.round((b.level ?? 0) * 100), charging: !!b.charging };
          };
          onChange();
          b.addEventListener?.("levelchange", onChange);
          b.addEventListener?.("chargingchange", onChange);
        });
      }
    } catch {
      // Battery API not available.
    }
    return () => {
      try {
        if (bat && onChange) {
          bat.removeEventListener?.("levelchange", onChange);
          bat.removeEventListener?.("chargingchange", onChange);
        }
      } catch {
        // ignore
      }
    };
  }, []);

  // Live network state (online/offline and connection changes).
  useEffect(() => {
    const update = () => setNetwork(readNetworkInfo());
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    const nav: any = navigator;
    const conn = nav.connection || nav.mozConnection || nav.webkitConnection;
    conn?.addEventListener?.("change", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
      conn?.removeEventListener?.("change", update);
    };
  }, []);


  // Look up the network (carrier/ISP) name and refresh when the connection changes.
  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      const name = await lookupNetworkName();
      if (!cancelled && name) setNetworkName(name);
    };
    void run();
    const update = () => {
      clearNetworkNameCache();
      void run();
    };
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    const nav: any = navigator;
    const conn = nav.connection || nav.mozConnection || nav.webkitConnection;
    conn?.addEventListener?.("change", update);
    return () => {
      cancelled = true;
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
      conn?.removeEventListener?.("change", update);
    };
  }, []);
  const enroll = useCallback(async () => {
    if (!user) return;
    setPhase("loading");
    setError(null);
    setInfo(null);
    try {
      let clientKey = "";
      try {
        clientKey = localStorage.getItem("ts_client_key") || "";
      } catch {
        clientKey = "";
      }
      if (clientKey.length < 12) {
        const uuid = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
        clientKey = `${uuid}-${Math.random().toString(36).slice(2)}`;
        try {
          localStorage.setItem("ts_client_key", clientKey);
        } catch {
          // Storage may be blocked; the key still works for this page load.
        }
      }
      const data = await api<{ device: Device }>("/devices/connect", {
        method: "POST",
        json: { clientKey, ...describeClient() },
      });
      const d = data.device;
      deviceRef.current = d;
      setDevice(d);
      if (d.networkName) setNetworkName(d.networkName);
      if (d.status === "revoked") {
        setPhase("revoked");
        return;
      }
      if (d.status === "pending") {
        setPhase("consent");
        return;
      }
      setStartedAt(d.approvedAt || Date.now());
      setAllowControls(!!d.controlsApprovedAt);
      try {
        if (d.hasLockCode && localStorage.getItem("ts_locked") === d.id) setLocked(true);
      } catch {
        // ignore storage errors
      }
      setPhase("tracking");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not connect this browser. Check your connection.");
      setPhase("error");
    }
  }, [user]);

  useEffect(() => {
    if (user) void enroll();
  }, [user, enroll]);

  // ---- audio / torch -------------------------------------------------------

  function unlockAudio() {
    try {
      const Ctor = (window as any).AudioContext || (window as any).webkitAudioContext;
      if (!Ctor) return;
      if (!audioRef.current) audioRef.current = new Ctor();
      void audioRef.current.resume?.();
    } catch {
      // Audio blocked.
    }
  }

  function stopAlarm() {
    const a = alarmRef.current;
    alarmRef.current = null;
    if (a) {
      try {
        clearInterval(a.lfo);
        clearTimeout(a.timeout);
      } catch {
        // ignore
      }
      try {
        a.osc.stop();
      } catch {
        // already stopped
      }
      try {
        a.osc.disconnect();
        a.gain.disconnect();
      } catch {
        // ignore
      }
    }
    setAlarmOn(false);
  }

  function startAlarm() {
    unlockAudio();
    const ctx = audioRef.current;
    if (!ctx) {
      setInfo("This browser cannot play the alarm sound.");
      return;
    }
    stopAlarm();
    try {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sawtooth";
      osc.frequency.value = 920;
      gain.gain.value = 0.32;
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      let high = true;
      const lfo = setInterval(() => {
        high = !high;
        try {
          osc.frequency.setValueAtTime(high ? 920 : 660, ctx.currentTime);
        } catch {
          // ignore
        }
      }, 320);
      const timeout = setTimeout(() => stopAlarm(), 20_000);
      alarmRef.current = { osc, gain, lfo, timeout };
      setAlarmOn(true);
    } catch {
      setInfo("This browser cannot play the alarm sound.");
    }
  }

  async function setTorch(on: boolean): Promise<boolean> {
    try {
      if (!on) {
        const track = streamRef.current?.getVideoTracks()[0];
        if (track) {
          try {
            await track.applyConstraints({ advanced: [{ torch: false }] } as any);
          } catch {
            // ignore
          }
        }
        streamRef.current?.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
        setTorchOn(false);
        return true;
      }
      if (!navigator.mediaDevices?.getUserMedia) return false;
      if (!streamRef.current) {
        streamRef.current = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" } },
          audio: false,
        });
      }
      const track = streamRef.current.getVideoTracks()[0];
      if (!track) return false;
      const caps: any = (track as any).getCapabilities?.() || {};
      if (!("torch" in caps) || !caps.torch) return false;
      await track.applyConstraints({ advanced: [{ torch: true }] } as any);
      setTorchOn(true);
      return true;
    } catch {
      return false;
    }
  }

  // Clean up on unmount.
  useEffect(() => {
    return () => {
      stopAlarm();
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- location + telemetry loop ------------------------------------------

  const active = phase === "tracking" && device?.status === "active";
  const activeRef = useRef(active);
  activeRef.current = active;

  useEffect(() => {
    if (!active) return;
    if (!navigator.geolocation) {
      setGeoError("This browser does not support location.");
      return;
    }
    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const c = pos.coords;
        const fix: Fix = {
          lat: c.latitude,
          lng: c.longitude,
          accuracy: Number.isFinite(c.accuracy) ? c.accuracy : null,
          at: Date.now(),
          speed: c.speed !== null && c.speed !== undefined && Number.isFinite(c.speed) && c.speed >= 0 ? c.speed : null,
        };
        fixesRef.current = pruneFixes([...fixesRef.current, fix]);
        const best = pickBestFix(fixesRef.current) || fix;
        lastFixRef.current = best;
        setLastFix(best);
        setGeoError(null);
      },
      (err) => {
        if (err.code === 1) setGeoError("Location permission was denied. Allow location for this site in your browser settings.");
        else if (err.code === 3) setGeoError("Location is taking too long. Still trying…");
        else setGeoError("Could not get your location. Move to an open area and try again.");
      },
      // No cached fixes: ask the phone for a fresh, high-accuracy GPS fix every time.
      { enableHighAccuracy: true, maximumAge: 0, timeout: 30_000 },
    );

    let sending = false;
    const send = async () => {
      if (sending) return;
      const d = deviceRef.current;
      if (!d || !activeRef.current) return;
      const fix = pickBestFix(fixesRef.current);
      if (!fix) return;
      const net = readNetworkInfo();
      setNetwork(net);
      const bat = batteryRef.current;
      const payload: Record<string, unknown> = {
        lat: fix.lat,
        lng: fix.lng,
        accuracy: fix.accuracy,
        battery: bat.battery,
        charging: bat.charging,
        connectionType: net.label,
        networkEffective: net.effectiveType,
        networkDownlink: net.downlinkMbps,
        networkRtt: net.rttMs,
        networkSaveData: net.saveData,
        networkName: networkName || undefined,
      };
      if (fix.speed !== null && fix.speed >= 0) {
        payload.speedKmh = fix.speed * 3.6;
      }
      sending = true;
      try {
        const data = await api<{ device: Device }>(`/devices/${d.id}/telemetry`, { method: "POST", json: payload });
        setTelemetryError(null);
        if (data.device.networkName) setNetworkName(data.device.networkName);
        if (data.device.status !== deviceRef.current?.status) {
          deviceRef.current = data.device;
          setDevice(data.device);
        }
      } catch (err) {
        if (err instanceof ApiError) {
          setTelemetryError(err.message);
          if (err.status === 403) {
            // Paused, revoked or not approved: refresh device state.
            try {
              const list = await api<{ devices: Device[] }>("/devices");
              const fresh = list.devices.find((x) => x.id === d.id) || null;
              if (fresh) {
                deviceRef.current = fresh;
                setDevice(fresh);
              }
            } catch {
              // ignore
            }
          }
        }
      } finally {
        sending = false;
      }
    };

    void send();
    const interval = setInterval(() => void send(), 8000);
    return () => {
      navigator.geolocation.clearWatch(watchId);
      clearInterval(interval);
    };
  }, [active, device?.id]);

  // Session clock.
  useEffect(() => {
    if (phase !== "tracking") return;
    const timer = setInterval(() => setNowTick((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, [phase]);

  // ---- remote commands ----------------------------------------------------

  async function runCommand(kind: string): Promise<string> {
    const d = deviceRef.current;
    if (!d) return "failed";
    try {
      if (kind === "alarm") {
        startAlarm();
        return "ok";
      }
      if (kind === "torch") return (await setTorch(true)) ? "ok" : "unsupported";
      if (kind === "torch_off") return (await setTorch(false)) ? "ok" : "unsupported";
      if (kind === "vibrate") {
        const ok = typeof navigator.vibrate === "function" ? navigator.vibrate([500, 200, 500, 200, 900]) : false;
        return ok ? "ok" : "unsupported";
      }
      if (kind === "lock") {
        if (!d.hasLockCode) return "unsupported";
        setUnlockCode("");
        setUnlockError(null);
        setLocked(true);
        try {
          localStorage.setItem("ts_locked", d.id);
        } catch {
          // ignore
        }
        return "ok";
      }
      return "unsupported";
    } catch {
      return "unsupported";
    }
  }

  const pollCommands = useCallback(async () => {
    const d = deviceRef.current;
    if (!d || d.status !== "active") return;
    try {
      const data = await api<{ commands: { id: string; kind: string }[] }>(`/devices/${d.id}/commands`);
      for (const cmd of data.commands || []) {
        if (ackRef.current.has(cmd.id)) continue;
        ackRef.current.add(cmd.id);
        // runCommand is read through a ref-like closure below; see runCommandRef.
        const result = await runCommandRef.current(cmd.kind);
        try {
          await api(`/devices/${d.id}/commands/${cmd.id}/ack`, { method: "POST", json: { result } });
        } catch {
          // The command will expire or the device will retry later.
        }
        ackRef.current.delete(cmd.id);
      }
    } catch {
      // Offline or revoked: try again on the next poll.
    }
  }, []);

  const runCommandRef = useRef(runCommand);
  runCommandRef.current = runCommand;

  useEffect(() => {
    if (!active) return;
    void pollCommands();
    const interval = setInterval(() => void pollCommands(), 4000);
    return () => clearInterval(interval);
  }, [active, device?.id, pollCommands]);

  // Service worker messages (notification tap) trigger an immediate poll.
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const onMessage = (event: MessageEvent) => {
      if (event.data?.type === "ts-command") void pollCommands();
    };
    navigator.serviceWorker.addEventListener("message", onMessage);
    return () => navigator.serviceWorker.removeEventListener("message", onMessage);
  }, [pollCommands]);

  // ---- actions -------------------------------------------------------------

  const handleAllow = async () => {
    if (!device) return;
    setBusy(true);
    setError(null);
    unlockAudio();
    try {
      if (lockCode && (lockCode.length < 4 || lockCode.length > 12)) {
        throw new ApiError("The lock-screen code must be 4 to 12 characters.", 400);
      }
      if (!navigator.geolocation) throw new ApiError("This browser does not support location.", 400);
      const pos = await new Promise<GeolocationPosition>((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, timeout: 30_000, maximumAge: 0 });
      });
      const c = pos.coords;
      const fix: Fix = {
        lat: c.latitude,
        lng: c.longitude,
        accuracy: Number.isFinite(c.accuracy) ? c.accuracy : null,
        at: Date.now(),
        speed: c.speed !== null && c.speed !== undefined && Number.isFinite(c.speed) && c.speed >= 0 ? c.speed : null,
      };
      fixesRef.current = [fix];
      lastFixRef.current = fix;
      setLastFix(fix);
      const data = await api<{ device: Device }>(`/devices/${encodeURIComponent(device.id)}/approve`, {
        method: "POST",
        json: { controls: allowControls, lockCode: lockCode || undefined },
      });
      deviceRef.current = data.device;
      setDevice(data.device);
      setStartedAt(Date.now());
      setPhase("tracking");
      setInfo("Location sharing is active. You can pause or stop it at any time.");
    } catch (err: any) {
      if (err && typeof err === "object" && typeof err.code === "number") {
        setError(
          err.code === 1
            ? "Location permission was denied. Allow location for this site in your browser settings, then try again."
            : err.code === 3
              ? "Getting your location took too long. Move to an open area and try again."
              : "Could not get your location. Try again.",
        );
      } else {
        setError(err instanceof ApiError ? err.message : "Could not start sharing.");
      }
    } finally {
      setBusy(false);
    }
  };

  const setTracking = async (action: "pause" | "resume") => {
    if (!device) return;
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const data = await api<{ device: Device }>(`/devices/${encodeURIComponent(device.id)}/tracking`, { method: "POST", json: { action } });
      deviceRef.current = data.device;
      setDevice(data.device);
      if (action === "resume") setStartedAt(Date.now());
      setInfo(action === "pause" ? "Sharing is paused. No new positions are sent." : "Sharing resumed.");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not change tracking.");
    } finally {
      setBusy(false);
    }
  };

  const revokeSharing = async () => {
    if (!device) return;
    if (!window.confirm("Stop sharing from this browser? You must enroll again to share later.")) return;
    setBusy(true);
    setError(null);
    try {
      const data = await api<{ device: Device }>(`/devices/${encodeURIComponent(device.id)}/tracking`, { method: "POST", json: { action: "revoke" } });
      deviceRef.current = data.device;
      setDevice(data.device);
      stopAlarm();
      void setTorch(false);
      try {
        localStorage.removeItem("ts_locked");
      } catch {
        // ignore
      }
      setLocked(false);
      setPhase("revoked");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not stop sharing.");
    } finally {
      setBusy(false);
    }
  };

  const updateControls = async (value: boolean) => {
    if (!device) return;
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const data = await api<{ device: Device }>(`/devices/${encodeURIComponent(device.id)}/approve`, { method: "POST", json: { controls: value } });
      deviceRef.current = data.device;
      setDevice(data.device);
      setAllowControls(!!data.device.controlsApprovedAt);
      setInfo(value ? "Device controls allowed." : "Device controls turned off.");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not change device controls.");
    } finally {
      setBusy(false);
    }
  };

  const reEnroll = async () => {
    try {
      localStorage.removeItem("ts_client_key");
      localStorage.removeItem("ts_locked");
    } catch {
      // ignore
    }
    setDevice(null);
    deviceRef.current = null;
    await enroll();
  };

  const handleUnlock = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!device) return;
    setBusy(true);
    setUnlockError(null);
    try {
      const data = await api<{ ok: boolean }>(`/devices/${encodeURIComponent(device.id)}/unlock`, { method: "POST", json: { code: unlockCode } });
      if (data.ok) {
        setLocked(false);
        setUnlockCode("");
        try {
          localStorage.removeItem("ts_locked");
        } catch {
          // ignore
        }
      } else {
        setUnlockError("Incorrect code. Try again.");
      }
    } catch (err) {
      setUnlockError(err instanceof ApiError ? err.message : "Could not check the code.");
    } finally {
      setBusy(false);
    }
  };

  const enableAlerts = async () => {
    setError(null);
    setInfo(null);
    setPushState("busy");
    try {
      if (!device) throw new ApiError("Connect this device first.", 400);
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
        throw new ApiError("This browser does not support background alerts. On iPhone, add this page to the Home Screen first.", 400);
      }
      const permission = await Notification.requestPermission();
      if (permission !== "granted") throw new ApiError("Notifications are blocked. Allow them in your browser settings.", 400);
      const reg = await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;
      const { publicKey } = await api<{ publicKey: string }>("/push/key");
      let sub = await reg.pushManager.getSubscription();
      if (!sub) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(publicKey) as unknown as BufferSource,
        });
      }
      const json = sub.toJSON();
      await api(`/devices/${encodeURIComponent(device.id)}/push`, {
        method: "POST",
        json: { subscription: { endpoint: json.endpoint, keys: json.keys } },
      });
      setPushState("on");
      setInfo("Background alerts are on. Keep this page signed in to receive them.");
    } catch (err) {
      setPushState("off");
      setError(err instanceof ApiError ? err.message : "Could not turn on background alerts.");
    }
  };

  const localAction = async (kind: string) => {
    unlockAudio();
    setError(null);
    if (kind === "alarm") {
      startAlarm();
      setInfo("Alarm sound is playing on this phone.");
      return;
    }
    if (kind === "torch") {
      const ok = await setTorch(true);
      setInfo(ok ? "Torch is on." : "This browser or phone cannot switch on the torch.");
      return;
    }
    if (kind === "torch_off") {
      await setTorch(false);
      setInfo("Torch is off.");
      return;
    }
    if (kind === "vibrate") {
      const ok = typeof navigator.vibrate === "function" ? navigator.vibrate([400, 150, 400]) : false;
      setInfo(ok ? "Vibrating." : "This browser cannot vibrate.");
    }
  };

  const signOut = async () => {
    stopAlarm();
    await logout();
  };

  // ---- render --------------------------------------------------------------

  if (authLoading) return <FullScreenLoader label="Loading TrackSphere…" />;
  if (!user) return <AuthPage redirectTo="/connect" />;

  if (locked && phase === "tracking") {
    return (
      <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#02040a] px-6 text-center">
        <span className="grid h-20 w-20 place-items-center rounded-full border border-rose-400/30 bg-rose-500/10 text-rose-300">
          <Lock size={34} />
        </span>
        <h1 className="font-display mt-5 text-2xl font-semibold text-white">This device is locked</h1>
        <p className="mt-1 text-sm muted">
          {device?.name || "This device"} was locked by its owner. Enter the lock-screen code to continue.
        </p>
        <form onSubmit={handleUnlock} className="mt-6 w-full max-w-xs space-y-3">
          <label className="label text-left" htmlFor="unlock-code">
            Lock-screen code
          </label>
          <input
            id="unlock-code"
            className="input text-center text-lg tracking-[0.3em]"
            type="password"
            inputMode="numeric"
            autoComplete="off"
            autoFocus
            maxLength={12}
            placeholder="••••"
            value={unlockCode}
            onChange={(e) => setUnlockCode(e.target.value)}
            disabled={busy}
          />
          {unlockError ? (
            <p className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-200" role="alert">
              {unlockError}
            </p>
          ) : null}
          <button type="submit" className="btn btn-primary w-full py-2.5" disabled={busy || !unlockCode}>
            {busy ? "Checking…" : "Unlock"}
          </button>
        </form>
        <p className="mt-5 text-xs muted">Ask the account owner for the code. The screen stays locked until the correct code is entered.</p>
      </div>
    );
  }

  const wrapper = (content: React.ReactNode) => (
    <div className="mx-auto min-h-screen w-full max-w-lg px-4 py-5 sm:py-8">
      <div className="mb-5 flex items-center justify-between">
        <Link to="/" className="flex items-center gap-2">
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-cyan-400 to-blue-600 text-slate-950">
            <MapPin size={18} />
          </span>
          <span className="font-display text-xl font-semibold text-white">TrackSphere</span>
        </Link>
        <button type="button" onClick={() => void signOut()} className="btn btn-sm btn-ghost" title="Sign out">
          <LogOut size={14} /> Sign out
        </button>
      </div>
      {content}
      <p className="mt-6 text-center text-[11px] muted">
        Signed in as {user.email}. Location sharing is controlled by the person holding this device.
      </p>
    </div>
  );

  if (phase === "loading") return wrapper(<FullScreenLoader label="Checking this browser…" />);

  if (phase === "error") {
    return wrapper(
      <div className="card p-5">
        <h1 className="font-display text-xl font-semibold text-white">Could not connect this browser</h1>
        <p className="mt-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-200">{error || "Unknown error."}</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" className="btn btn-primary" onClick={() => void enroll()}>
            Try again
          </button>
          <Link to="/" className="btn">
            Open dashboard
          </Link>
        </div>
      </div>,
    );
  }

  if (phase === "revoked") {
    return wrapper(
      <div className="card p-5">
        <h1 className="font-display text-xl font-semibold text-white">Sharing is off for this browser</h1>
        <p className="mt-2 text-sm muted">
          Tracking was revoked on this device. To start sharing again, enroll this browser as a new device. The old device record keeps its history.
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" className="btn btn-primary" onClick={() => void reEnroll()}>
            Enroll this browser again
          </button>
          <Link to="/" className="btn">
            Open dashboard
          </Link>
        </div>
      </div>,
    );
  }

  if (phase === "consent" && device) {
    return wrapper(
      <div className="space-y-4">
        <div>
          <p className="pill pill-blue mb-2">Consent required</p>
          <h1 className="font-display text-2xl font-semibold text-white">Share this device with your account?</h1>
          <p className="mt-1 text-sm muted">
            {device.name} · {device.publicId}
          </p>
        </div>

        {error ? <p className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-200">{error}</p> : null}

        <div className="card space-y-3 p-4 text-sm">
          <p className="font-semibold text-slate-100">While sharing is on, this browser sends:</p>
          <ul className="space-y-2 text-slate-300">
            <li className="flex gap-2">
              <Check size={16} className="mt-0.5 shrink-0 text-cyan-300" /> Location: latitude, longitude and accuracy every 8 seconds. The browser uses high-accuracy GPS when it is available.
            </li>
            <li className="flex gap-2">
              <Check size={16} className="mt-0.5 shrink-0 text-cyan-300" /> Battery level, network type (2G, 3G, 4G, 5G or Wi-Fi) and estimated speed.
            </li>
            <li className="flex gap-2">
              <Check size={16} className="mt-0.5 shrink-0 text-cyan-300" /> Nothing else. You can pause or stop at any time.
            </li>
          </ul>
        </div>

        <div className="card space-y-4 p-4">
          <label className="flex items-start gap-3 text-sm">
            <input
              type="checkbox"
              className="mt-1 h-4 w-4 accent-cyan-400"
              checked={allowControls}
              onChange={(e) => setAllowControls(e.target.checked)}
            />
            <span>
              <span className="block font-semibold text-slate-100">Allow device controls</span>
              <span className="block text-xs muted">The account owner may sound an alarm, turn on the torch, vibrate, or lock this screen.</span>
            </span>
          </label>
          <div>
            <label className="label" htmlFor="connect-lock-code">
              Lock-screen code (optional, 4–12 characters)
            </label>
            <input
              id="connect-lock-code"
              className="input"
              type="password"
              inputMode="numeric"
              autoComplete="off"
              maxLength={12}
              placeholder="Used to unlock the screen"
              value={lockCode}
              onChange={(e) => setLockCode(e.target.value)}
              disabled={busy}
            />
            <p className="mt-1 text-[11px] muted">Needed before the owner can use the Lock screen command. You can also set it later on the dashboard.</p>
          </div>
        </div>

        <button type="button" className="btn btn-primary w-full py-3 text-base" onClick={() => void handleAllow()} disabled={busy}>
          <ShieldCheck size={18} /> {busy ? "Waiting for location permission…" : "Allow and start sharing"}
        </button>
        <div className="flex items-center justify-between text-xs muted">
          <Link to="/" className="hover:text-slate-200">
            Not now — go to dashboard
          </Link>
          <span>You can revoke this device later.</span>
        </div>
      </div>,
    );
  }

  // Tracking screen.
  if (!device) return wrapper(<FullScreenLoader label="Loading device…" />);

  const st = statusInfo(device);
  const elapsed = fmtDuration((Date.now() - startedAt) > 0 ? Date.now() - startedAt : 0);
  void nowTick;

  return wrapper(
    <div className="space-y-4">
      <div className="card p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className={`live-dot ${device.status === "active" ? "" : "off"}`} />
            <span className="font-display text-lg font-semibold text-white">
              {device.status === "active" ? "Location sharing is active" : device.status === "paused" ? "Sharing is paused" : "Sharing is not active"}
            </span>
          </div>
          <span className={st.cls}>{st.label}</span>
        </div>
        <p className="mt-1 text-xs muted">
          {device.name} · {device.publicId}
        </p>
        <div className="mt-3 grid grid-cols-2 gap-3 text-sm">
          <div className="rounded-xl border border-white/8 bg-white/[0.02] px-3 py-2">
            <p className="text-[11px] muted">Sharing for</p>
            <p className="font-mono text-base text-slate-100">{elapsed}</p>
          </div>
          <div className="rounded-xl border border-white/8 bg-white/[0.02] px-3 py-2">
            <p className="text-[11px] muted">Last position</p>
            <p className="text-xs text-slate-100">{fmtCoord(lastFix?.lat ?? device.lat, lastFix?.lng ?? device.lng)}</p>
            <p className="text-[10px] muted">
              {lastFix
                ? `${fmtTime(lastFix.at)} · ±${Math.round(lastFix.accuracy ?? 0)} m · ${accuracyQuality(lastFix.accuracy).label}`
                : "Waiting for GPS…"}
            </p>
          </div>
        </div>
        {lastFix && lastFix.accuracy !== null && lastFix.accuracy > 30 ? (
          <p className="mt-2 text-[11px] text-amber-200/80">
            Accuracy is still low. For a closer fix, keep GPS on, go outdoors or near a window, and wait a few seconds.
          </p>
        ) : null}
        <p className="mt-2 text-[11px] muted">
          Last report: {device.lastSeenAt ? timeAgo(device.lastSeenAt) : "not yet"}
          {device.battery !== null && device.battery !== undefined ? ` · Battery ${device.battery}%` : ""}
        </p>
        <p className="mt-1 text-[11px] muted">
          Network: <span className="font-medium text-slate-200">{network.label}{networkName ? ` · ${networkName}` : ""}</span>
          {network.downlinkMbps !== null ? ` · ${network.downlinkMbps} Mbps` : ""}
          {network.rttMs !== null ? ` · ${Math.round(network.rttMs)} ms` : ""}
          {network.saveData ? " · Data saver on" : ""}
        </p>
      </div>

      {geoError ? <div className="rounded-xl border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-sm text-amber-200">{geoError}</div> : null}
      {telemetryError ? <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-200">{telemetryError}</div> : null}
      {error ? <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-200">{error}</div> : null}
      {info ? <div className="rounded-xl border border-cyan-400/25 bg-cyan-400/10 px-3 py-2 text-sm text-cyan-100">{info}</div> : null}

      {/* Local controls on this phone */}
      <div className="card p-4">
        <p className="card-title mb-3">Quick actions on this phone</p>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" className="btn py-2.5" onClick={() => void localAction("alarm")}>
            <Volume2 size={16} /> Sound alarm
          </button>
          <button type="button" className="btn py-2.5" onClick={() => stopAlarm()} disabled={!alarmOn}>
            <X size={16} /> Stop sound
          </button>
          <button type="button" className="btn py-2.5" onClick={() => void localAction("torch")} disabled={torchOn}>
            <Lightbulb size={16} /> Torch on
          </button>
          <button type="button" className="btn py-2.5" onClick={() => void localAction("torch_off")} disabled={!torchOn}>
            <Lightbulb size={16} /> Torch off
          </button>
          <button type="button" className="btn py-2.5" onClick={() => void localAction("vibrate")}>
            <Vibrate size={16} /> Vibrate
          </button>
          <button
            type="button"
            className="btn py-2.5"
            disabled={!device.hasLockCode}
            title={!device.hasLockCode ? "Set a lock-screen code on the dashboard first" : undefined}
            onClick={() => {
              setUnlockCode("");
              setUnlockError(null);
              setLocked(true);
              try {
                localStorage.setItem("ts_locked", device.id);
              } catch {
                // ignore
              }
            }}
          >
            <Lock size={16} /> Lock screen
          </button>
        </div>
        <p className="mt-2 text-[11px] muted">The torch needs a phone browser with camera torch support (mostly Android Chrome).</p>
      </div>

      {/* Remote / background */}
      <div className="card p-4">
        <p className="card-title mb-3">Owner controls and alerts</p>
        <label className="flex items-start gap-3 text-sm">
          <input
            type="checkbox"
            className="mt-1 h-4 w-4 accent-cyan-400"
            checked={allowControls}
            disabled={busy || device.status !== "active"}
            onChange={(e) => void updateControls(e.target.checked)}
          />
          <span>
            <span className="block font-semibold text-slate-100">Allow device controls</span>
            <span className="block text-xs muted">Alarm, torch, vibration and lock screen from the dashboard while this page is open.</span>
          </span>
        </label>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button type="button" className="btn btn-sm" onClick={() => void enableAlerts()} disabled={pushState === "busy" || pushState === "on"}>
            <Bell size={14} /> {pushState === "busy" ? "Turning on…" : pushState === "on" ? "Background alerts on" : "Turn on background alerts"}
          </button>
          {pushState === "on" ? <span className="pill pill-green">Alerts on</span> : null}
        </div>
        <p className="mt-2 text-[11px] muted">
          Background alerts wake the phone when a command is queued. On iPhone, add this page to the Home Screen first.
        </p>
      </div>

      {/* Sharing lifecycle */}
      <div className="card p-4">
        <p className="card-title mb-3">Sharing</p>
        <div className="flex flex-wrap gap-2">
          {device.status === "active" ? (
            <button type="button" className="btn" onClick={() => void setTracking("pause")} disabled={busy}>
              <Pause size={15} /> Pause sharing
            </button>
          ) : device.status === "paused" ? (
            <button type="button" className="btn btn-primary" onClick={() => void setTracking("resume")} disabled={busy}>
              <Play size={15} /> Resume sharing
            </button>
          ) : null}
          <button type="button" className="btn btn-danger" onClick={() => void revokeSharing()} disabled={busy}>
            Stop and revoke
          </button>
        </div>
        <p className="mt-2 text-[11px] muted">
          Pausing keeps the device connected. Revoking removes its push subscription and requires a new enrollment to share again.
        </p>
      </div>
    </div>,
  );
}
