// Admin: read-only list of every device with ability to queue device controls and view history.
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Lightbulb, Lock, Shield, Vibrate, Volume2 } from "lucide-react";
import MapView from "../components/MapView";
import { Card, EmptyState, ErrorNote, PageHeader, Spinner } from "../components/ui";
import { api, ApiError, type ActivityItem, type Command, type Device, type HistoryPoint } from "../lib/api";
import { loadBasemap } from "../lib/basemaps";
import { fmtCoord, prettyKind, statusInfo, timeAgo } from "../lib/util";
import { useAuth, useLive } from "../state/Auth";

const ADMIN_COMMANDS: { kind: string; label: string; icon: typeof Lightbulb }[] = [
  { kind: "alarm", label: "Sound alarm", icon: Volume2 },
  { kind: "torch", label: "Torch on", icon: Lightbulb },
  { kind: "torch_off", label: "Torch off", icon: Lightbulb },
  { kind: "vibrate", label: "Vibrate", icon: Vibrate },
  { kind: "lock", label: "Lock screen", icon: Lock },
];

type AdminDevice = Device & { owner?: { id: string; name: string; email: string } };
type AdminDetail = { device: AdminDevice; commands: Command[]; activity: { kind: string; message: string; createdAt: number }[] };

export default function AdminPage() {
  const { user } = useAuth();
  const { tick } = useLive();
  const [devices, setDevices] = useState<AdminDevice[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<AdminDetail | null>(null);
  const [trail, setTrail] = useState<HistoryPoint[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const basemap = loadBasemap();

  const loadDevices = useCallback(async () => {
    if (!user?.isAdmin) return;
    try {
      const data = await api<{ devices: AdminDevice[] }>("/admin/devices");
      setDevices(data.devices);
      setError(null);
      setSelectedId((current) => {
        if (current && data.devices.some((d) => d.id === current)) return current;
        return data.devices[0]?.id ?? null;
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load devices.");
    } finally {
      setLoading(false);
    }
  }, [user?.isAdmin]);

  useEffect(() => {
    void loadDevices();
  }, [loadDevices, tick]);

  useEffect(() => {
    if (!selectedId || !user?.isAdmin) {
      setDetail(null);
      setTrail([]);
      return;
    }
    let cancelled = false;
    Promise.all([
      api<AdminDetail>(`/admin/devices/${encodeURIComponent(selectedId)}`),
      api<{ points: HistoryPoint[] }>(`/admin/devices/${encodeURIComponent(selectedId)}/history?hours=24`),
    ])
      .then(([d, h]) => {
        if (cancelled) return;
        setDetail(d);
        setTrail(h.points);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof ApiError ? err.message : "Could not load device details.");
      });
    return () => {
      cancelled = true;
    };
  }, [selectedId, tick, user?.isAdmin]);

  const selected = useMemo(() => devices.find((d) => d.id === selectedId) || null, [devices, selectedId]);

  if (!user?.isAdmin) {
    return (
      <>
        <PageHeader title="Administration" />
        <Card>
          <EmptyState title="Administrator access is required">
            Ask the owner of this TrackSphere server to add your email to <code className="text-slate-300">TS_ADMIN_EMAILS</code>.
          </EmptyState>
        </Card>
      </>
    );
  }

  const sendCommand = async (kind: string) => {
    if (!selected) return;
    setBusy(kind);
    setError(null);
    setMessage(null);
    try {
      await api(`/devices/${selected.id}/command`, { method: "POST", json: { kind } });
      setMessage(`${prettyKind(kind)} queued for ${selected.name}.`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not queue the command.");
    } finally {
      setBusy(null);
    }
  };

  if (loading) {
    return (
      <div className="py-20">
        <Spinner label="Loading admin data…" />
      </div>
    );
  }

  return (
    <>
      <PageHeader
        title="Administration"
        subtitle="All devices on this server, including their owners. You can view history and queue controls."
        actions={<span className="pill pill-cyan"><Shield size={12} /> Administrator</span>}
      />

      {error ? (
        <div className="mb-4">
          <ErrorNote message={error} onRetry={() => void loadDevices()} />
        </div>
      ) : null}
      {message ? <div className="mb-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">{message}</div> : null}

      {devices.length === 0 ? (
        <Card>
          <EmptyState title="No devices on this server yet" />
        </Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-5">
          <div className="ts-scroll max-h-[70vh] space-y-2.5 overflow-auto pr-1 lg:col-span-2">
            {devices.map((d) => {
              const st = statusInfo(d);
              const active = d.id === selectedId;
              return (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => setSelectedId(d.id)}
                  className={`card w-full p-4 text-left transition ${active ? "border-cyan-400/45 shadow-lg shadow-cyan-500/10" : "hover:border-white/20"}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-slate-100">{d.name}</p>
                      <p className="mt-0.5 text-xs muted">{d.publicId}</p>
                    </div>
                    <span className={st.cls}>{st.label}</span>
                  </div>
                  <p className="mt-2 truncate text-xs text-slate-300">
                    Owner: {d.owner?.name || "—"} <span className="muted">({d.owner?.email || "—"})</span>
                  </p>
                  <p className="mt-1 text-[11px] muted">Last seen {timeAgo(d.lastSeenAt)}</p>
                </button>
              );
            })}
          </div>

          <div className="space-y-4 lg:col-span-3">
            {selected ? (
              <>
                <Card
                  title="Device"
                  action={<span className={statusInfo(selected).cls}>{statusInfo(selected).label}</span>}
                >
                  <div className="mb-3 grid gap-2 text-sm sm:grid-cols-2">
                    <div>
                      <p className="font-display text-lg font-semibold text-white">{selected.name}</p>
                      <p className="text-xs muted">
                        {selected.publicId}
                        {selected.model ? ` · ${selected.model}` : ""}
                        {selected.os ? ` · ${selected.os}` : ""}
                      </p>
                    </div>
                    <div className="text-xs sm:text-right">
                      <p className="text-slate-200">Owner: {selected.owner?.name || "—"}</p>
                      <p className="muted">{selected.owner?.email || "—"}</p>
                      <p className="muted">Last seen {timeAgo(selected.lastSeenAt)}</p>
                    </div>
                  </div>
                  <MapView
                    devices={trail.length ? [{ ...selected, lat: trail[trail.length - 1].lat, lng: trail[trail.length - 1].lng }] : [selected]}
                    selectedId={selected.id}
                    trail={trail.map((p) => ({ lat: p.lat, lng: p.lng }))}
                    basemap={basemap}
                    fitKey={selected.id}
                    heightClass="h-[300px]"
                  />
                  <p className="mt-2 text-xs muted">
                    {fmtCoord(selected.lat, selected.lng)} · {trail.length} positions in the last 24 hours.
                  </p>
                </Card>

                <Card title="Queue a device command">
                  {!selected.controlsApprovedAt ? (
                    <p className="text-sm muted">The device owner has not allowed controls on this device.</p>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {ADMIN_COMMANDS.map((c) => (
                        <button
                          key={c.kind}
                          type="button"
                          className="btn btn-sm"
                          disabled={busy !== null || (c.kind === "lock" && !selected.hasLockCode)}
                          onClick={() => void sendCommand(c.kind)}
                        >
                          <c.icon size={14} /> {busy === c.kind ? "Queueing…" : c.label}
                        </button>
                      ))}
                    </div>
                  )}
                </Card>

                <Card title="Recent commands">
                  {!detail ? (
                    <Spinner label="Loading…" />
                  ) : detail.commands.length === 0 ? (
                    <p className="text-sm muted">No commands sent to this device yet.</p>
                  ) : (
                    <ul className="divide-y divide-white/5 text-sm">
                      {detail.commands.map((c) => (
                        <li key={c.id} className="flex items-center justify-between gap-3 py-2">
                          <span className="text-slate-200">
                            {prettyKind(c.kind)} <span className="text-xs muted">by {c.requestedBy}</span>
                          </span>
                          <span className="flex items-center gap-2 text-xs">
                            <span className={`pill ${c.status === "pending" ? "pill-amber" : c.status === "completed" ? "pill-green" : "pill-gray"}`}>{c.status}</span>
                            <span className="muted">{timeAgo(c.createdAt)}</span>
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>

                <Card title="Device activity">
                  {!detail ? null : detail.activity.length === 0 ? (
                    <p className="text-sm muted">No activity recorded for this device.</p>
                  ) : (
                    <ul className="space-y-2 text-sm">
                      {detail.activity.map((a, i) => (
                        <li key={i} className="flex items-start justify-between gap-3">
                          <span className="text-slate-200">{a.message}</span>
                          <span className="shrink-0 text-[11px] muted">{timeAgo(a.createdAt)}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  <p className="mt-3 text-xs muted">
                    Need the owner view? <Link to="/devices" className="text-cyan-300 hover:underline">Open Device Manager</Link>.
                  </p>
                </Card>
              </>
            ) : (
              <Card>
                <EmptyState title="Select a device on the left" />
              </Card>
            )}
          </div>
        </div>
      )}
    </>
  );
}
