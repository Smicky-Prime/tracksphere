// Small formatting and geo helpers used across the pages.
import type { Device, HistoryPoint } from "./api";

export function timeAgo(ts: number | null | undefined): string {
  if (!ts) return "never";
  const diff = Math.max(0, Date.now() - ts);
  const s = Math.floor(diff / 1000);
  if (s < 10) return "just now";
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.floor(h / 24);
  return `${d} d ago`;
}

export function fmtTime(ts: number | null | undefined): string {
  if (!ts) return "—";
  return new Date(ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

export function fmtDateTime(ts: number | null | undefined): string {
  if (!ts) return "—";
  return new Date(ts).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

export function fmtCoord(lat: number | null | undefined, lng: number | null | undefined): string {
  if (typeof lat !== "number" || typeof lng !== "number") return "No location yet";
  return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
}

export function fmtDuration(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, "0")}m`;
  if (m > 0) return `${m}m ${String(s).padStart(2, "0")}s`;
  return `${s}s`;
}

const R = 6371; // km
export function haversineKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const toRad = (x: number) => (x * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function trailDistanceKm(points: { lat: number; lng: number }[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) total += haversineKm(points[i - 1], points[i]);
  return total;
}

export function fmtDistance(km: number): string {
  if (!Number.isFinite(km)) return "—";
  if (km < 1) return `${Math.round(km * 1000)} m`;
  return `${km.toFixed(km < 10 ? 2 : 1)} km`;
}

export function fmtSpeed(kmh: number | null | undefined): string {
  if (kmh === null || kmh === undefined || !Number.isFinite(kmh)) return "—";
  return `${kmh.toFixed(1)} km/h`;
}

export function signalLabel(dbm: number | null | undefined): { label: string; bars: number } {
  if (dbm === null || dbm === undefined) return { label: "Unknown", bars: 0 };
  if (dbm >= -50) return { label: "Excellent", bars: 4 };
  if (dbm >= -60) return { label: "Good", bars: 3 };
  if (dbm >= -70) return { label: "Fair", bars: 2 };
  return { label: "Weak", bars: 1 };
}

export function statusInfo(device: Pick<Device, "status">): { label: string; cls: string } {
  switch (device.status) {
    case "active":
      return { label: "Active", cls: "pill pill-green" };
    case "paused":
      return { label: "Paused", cls: "pill pill-amber" };
    case "pending":
      return { label: "Awaiting consent", cls: "pill pill-blue" };
    case "revoked":
      return { label: "Revoked", cls: "pill pill-red" };
    default:
      return { label: device.status || "Unknown", cls: "pill pill-gray" };
  }
}

export function initials(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() || "")
      .join("") || "?"
  );
}

export function isFresh(device: Pick<Device, "locationAt">, windowMs = 10 * 60_000): boolean {
  return !!device.locationAt && Date.now() - device.locationAt < windowMs;
}

export function csvFromHistory(points: HistoryPoint[], deviceName: string): string {
  const rows = [["time_iso", "time_ms", "latitude", "longitude", "accuracy_m", "battery_pct"]];
  for (const p of points) {
    rows.push([new Date(p.createdAt).toISOString(), String(p.createdAt), String(p.lat), String(p.lng), String(p.accuracy ?? ""), String(p.battery ?? "")]);
  }
  const safeName = deviceName.replace(/[^a-z0-9-_]+/gi, "-").toLowerCase();
  void safeName;
  return rows.map((r) => r.map((c) => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(",")).join("\n");
}

export function downloadBlob(filename: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function batteryTone(battery: number | null | undefined): string {
  if (battery === null || battery === undefined) return "text-slate-400";
  if (battery <= 20) return "text-rose-400";
  if (battery <= 40) return "text-amber-300";
  return "text-emerald-300";
}

export function prettyKind(kind: string): string {
  const map: Record<string, string> = {
    alarm: "Sound alarm",
    torch: "Torch on",
    torch_off: "Torch off",
    vibrate: "Vibrate",
    lock: "Lock screen",
  };
  return map[kind] || kind;
}
