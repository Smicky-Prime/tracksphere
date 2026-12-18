// Devices: enroll, rename, pause, resume, revoke, delete and send device controls.
import { useCallback, useEffect, useMemo, useState } from "react";
import { Battery, Copy, Lightbulb, Lock, Pause, Play, Smartphone, Trash2, Vibrate, Volume2 } from "lucide-react";
import { Link } from "react-router-dom";
import { Card, EmptyState, ErrorNote, PageHeader, Spinner } from "../components/ui";
import { api, ApiError, type Device } from "../lib/api";
import { normalizeNetworkLabel } from "../lib/network";
import { batteryTone, fmtCoord, fmtDateTime, fmtTime, statusInfo, timeAgo } from "../lib/util";
import { useLive } from "../state/Auth";

const COMMANDS: { kind: string; label: string; icon: typeof Lightbulb }[] = [
  { kind: "alarm", label: "Sound alarm", icon: Volume2 },
  { kind: "torch", label: "Torch on", icon: Lightbulb },
  { kind: "torch_off", label: "Torch off", icon: Lightbulb },
  { kind: "vibrate", label: "Vibrate", icon: Vibrate },
  { kind: "lock", label: "Lock screen", icon: Lock },
];

export default function Devices() {
  const { tick } = useLive();
  const [devices, setDevices] = useState<Device[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [nameDraft, setNameDraft] = useState("");
  const [codeDraft, setCodeDraft] = useState("");
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await api<{ devices: Device[] }>("/devices");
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
  }, []);

  useEffect(() => {
    void load();
  }, [load, tick]);

  const selected = useMemo(() => devices.find((d) => d.id === selectedId) || null, [devices, selectedId]);

  useEffect(() => {
    if (selected) setNameDraft(selected.name);
    setCodeDraft("");
    setMessage(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId]);

  const run = async (key: string, fn: () => Promise<unknown>, okMessage: string) => {
    setBusy(key);
    setError(null);
    setMessage(null);
    try {
      await fn();
      setMessage(okMessage);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "The action failed. Try again.");
    } finally {
      setBusy(null);
    }
  };

  if (loading) {
    return (
      <div className="py-20">
        <Spinner label="Loading devices…" />
      </div>
    );
  }

  const connectorUrl = `${window.location.origin}/connect`;

  const copyConnector = async () => {
    try {
      await navigator.clipboard.writeText(connectorUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setError("Could not copy. Select the link and copy it manually.");
    }
  };

  return (
    <>
      <PageHeader
        title="Device Manager"
        subtitle="Every browser signed in to your account is a device. Rename it, pause tracking, or set what it may do."
        actions={
          <>
            <Link to="/connect" className="btn btn-primary btn-sm" target="_blank" rel="noreferrer">
              <Smartphone size={14} /> Open connector
            </Link>
          </>
        }
      />

      {error ? (
        <div className="mb-4">
          <ErrorNote message={error} onRetry={() => void load()} />
        </div>
      ) : null}
      {message ? (
        <div className="mb-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">{message}</div>
      ) : null}

      {devices.length === 0 ? (
        <Card title="No devices yet">
          <EmptyState title="Connect your first phone">
            Open <Link to="/connect" className="text-cyan-300 hover:underline">the connector page</Link> on the phone and sign in with this same account.
          </EmptyState>
        </Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-5">
          {/* Device list */}
          <div className="space-y-2.5 lg:col-span-2">
            {devices.map((d) => {
              const st = statusInfo(d);
              const active = d.id === selectedId;
              return (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => setSelectedId(d.id)}
                  className={`card w-full p-4 text-left transition ${
                    active ? "border-cyan-400/45 shadow-lg shadow-cyan-500/10" : "hover:border-white/20"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-slate-100">{d.name}</p>
                      <p className="mt-0.5 text-xs muted">{d.publicId}</p>
                    </div>
                    <span className={st.cls}>{st.label}</span>
                  </div>
                  <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs muted">
                    <span className="inline-flex items-center gap-1">
                      <Battery size={13} className={batteryTone(d.battery)} />
                      <span className={batteryTone(d.battery)}>{d.battery !== null && d.battery !== undefined ? `${d.battery}%` : "—"}</span>
                    </span>
                    <span>{normalizeNetworkLabel(d.connectionType)}</span>
                    <span>Last seen {timeAgo(d.lastSeenAt)}</span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Selected device */}
          <div className="space-y-4 lg:col-span-3">
            {selected ? (
              <>
                <Card
                  title={
                    <div className="flex items-center gap-2">
                      <h2 className="card-title">Device details</h2>
                    </div>
                  }
                  action={<span className={statusInfo(selected).cls}>{statusInfo(selected).label}</span>}
                >
                  <div className="flex flex-wrap items-end gap-2">
                    <div className="min-w-[200px] flex-1">
                      <label className="label" htmlFor="device-name">
                        Device name
                      </label>
                      <input id="device-name" className="input" value={nameDraft} maxLength={80} onChange={(e) => setNameDraft(e.target.value)} />
                    </div>
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={busy !== null || !nameDraft.trim() || nameDraft.trim() === selected.name}
                      onClick={() =>
                        void run("rename", async () => {
                          await api(`/devices/${selected.id}`, { method: "PATCH", json: { name: nameDraft.trim() } });
                        }, "Device renamed.")
                      }
                    >
                      {busy === "rename" ? "Saving…" : "Save name"}
                    </button>
                  </div>

                  <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2.5 text-sm sm:grid-cols-3">
                    <div>
                      <dt className="text-[11px] muted">Public ID</dt>
                      <dd className="font-mono text-slate-100">{selected.publicId}</dd>
                    </div>
                    <div>
                      <dt className="text-[11px] muted">Model</dt>
                      <dd className="text-slate-100">{selected.model || "—"}</dd>
                    </div>
                    <div>
                      <dt className="text-[11px] muted">System</dt>
                      <dd className="text-slate-100">{selected.os || "—"}</dd>
                    </div>
                    <div>
                      <dt className="text-[11px] muted">Coordinates</dt>
                      <dd className="text-slate-100">{fmtCoord(selected.lat, selected.lng)}</dd>
                    </div>
                    <div>
                      <dt className="text-[11px] muted">Last fix</dt>
                      <dd className="text-slate-100">
                        {selected.locationAt ? `${fmtTime(selected.locationAt)} · ${timeAgo(selected.locationAt)}` : "No fix"}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[11px] muted">GPS accuracy</dt>
                      <dd className="text-slate-100">{selected.accuracy ? `±${Math.round(selected.accuracy)} m` : "—"}</dd>
                    </div>
                    <div>
                      <dt className="text-[11px] muted">Network</dt>
                      <dd className="text-slate-100">{normalizeNetworkLabel(selected.connectionType)}</dd>
                    </div>
                    <div>
                      <dt className="text-[11px] muted">Network name</dt>
                      <dd className="text-slate-100">{selected.networkName || "—"}</dd>
                    </div>
                    <div>
                      <dt className="text-[11px] muted">Enrolled</dt>
                      <dd className="text-slate-100">{fmtDateTime(selected.createdAt)}</dd>
                    </div>
                  </dl>

                  <div className="mt-4 rounded-xl border border-white/10 bg-black/20 p-3">
                    <p className="label mb-1.5">Phone connector address</p>
                    <div className="flex flex-wrap items-center gap-2">
                      <code className="min-w-0 flex-1 truncate rounded-lg bg-black/35 px-2.5 py-1.5 text-xs text-cyan-200">{connectorUrl}</code>
                      <button type="button" className="btn btn-sm" onClick={() => void copyConnector()}>
                        <Copy size={13} /> {copied ? "Copied" : "Copy link"}
                      </button>
                      <Link to="/connect" target="_blank" rel="noreferrer" className="btn btn-sm btn-ghost">
                        Open
                      </Link>
                    </div>
                    <p className="mt-1.5 text-[11px] muted">Open this link on the phone and sign in with the same account.</p>
                  </div>

                  <div className="mt-4 flex flex-wrap gap-2">
                    {selected.status === "active" ? (
                      <button
                        type="button"
                        className="btn"
                        disabled={busy !== null}
                        onClick={() =>
                          void run("pause", async () => {
                            await api(`/devices/${selected.id}/tracking`, { method: "POST", json: { action: "pause" } });
                          }, "Tracking paused. The phone stops sending new positions.")
                        }
                      >
                        <Pause size={14} /> Pause tracking
                      </button>
                    ) : selected.status !== "revoked" ? (
                      <button
                        type="button"
                        className="btn"
                        disabled={busy !== null}
                        onClick={() =>
                          void run("resume", async () => {
                            await api(`/devices/${selected.id}/tracking`, { method: "POST", json: { action: "resume" } });
                          }, "Tracking resumed.")
                        }
                      >
                        <Play size={14} /> Resume tracking
                      </button>
                    ) : null}
                    {selected.status !== "revoked" ? (
                      <button
                        type="button"
                        className="btn btn-danger"
                        disabled={busy !== null}
                        onClick={() => {
                          if (!window.confirm(`Revoke tracking for ${selected.name}? The phone must enroll again to share.`)) return;
                          void run("revoke", async () => {
                            await api(`/devices/${selected.id}/tracking`, { method: "POST", json: { action: "revoke" } });
                          }, "Tracking revoked. The phone must open the connector again to enroll.");
                        }}
                      >
                        Revoke
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="btn btn-danger ml-auto"
                      disabled={busy !== null}
                      onClick={() => {
                        if (!window.confirm(`Delete ${selected.name}? This removes its history and cannot be undone.`)) return;
                        void run("delete", async () => {
                          await api(`/devices/${selected.id}`, { method: "DELETE" });
                          setSelectedId(null);
                        }, "Device deleted.");
                      }}
                    >
                      <Trash2 size={14} /> Delete device
                    </button>
                  </div>
                </Card>

                <Card title="Device controls">
                  {!selected.controlsApprovedAt ? (
                    <p className="text-sm muted">
                      The person holding {selected.name} has not allowed device controls. Ask them to open{" "}
                      <Link to="/connect" className="text-cyan-300 hover:underline">/connect</Link> and switch on <span className="text-slate-200">Allow device controls</span>.
                    </p>
                  ) : (
                    <>
                      <p className="mb-3 text-sm muted">
                        Commands are queued for the device. It runs them on its next check (about every 4 seconds). The page must stay open for the torch and sound.
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {COMMANDS.map((c) => (
                          <button
                            key={c.kind}
                            type="button"
                            className="btn btn-sm"
                            disabled={busy !== null || (c.kind === "lock" && !selected.hasLockCode)}
                            title={c.kind === "lock" && !selected.hasLockCode ? "Set a lock-screen code first" : undefined}
                            onClick={() =>
                              void run(`cmd-${c.kind}`, async () => {
                                await api(`/devices/${selected.id}/command`, { method: "POST", json: { kind: c.kind } });
                              }, `${c.label} queued for ${selected.name}.`)
                            }
                          >
                            <c.icon size={14} /> {c.label}
                          </button>
                        ))}
                      </div>
                    </>
                  )}

                  <div className="mt-4 border-t border-white/5 pt-4">
                    <p className="label">Lock-screen code</p>
                    <p className="mb-2 text-xs muted">
                      {selected.hasLockCode
                        ? "A 4–12 character code is set. The lock screen on the phone needs it to close."
                        : "No code is set. Set one before you use the Lock screen command."}
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        className="input max-w-[200px]"
                        placeholder="4 to 12 characters"
                        value={codeDraft}
                        maxLength={12}
                        onChange={(e) => setCodeDraft(e.target.value)}
                      />
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={busy !== null || codeDraft.length < 4}
                        onClick={() =>
                          void run("lock-code", async () => {
                            await api(`/devices/${selected.id}/lock-code`, { method: "POST", json: { code: codeDraft } });
                            setCodeDraft("");
                          }, "Lock-screen code saved on the device.")
                        }
                      >
                        Set code
                      </button>
                      {selected.hasLockCode ? (
                        <button
                          type="button"
                          className="btn btn-sm btn-danger"
                          disabled={busy !== null}
                          onClick={() =>
                            void run("lock-clear", async () => {
                              await api(`/devices/${selected.id}/lock-code`, { method: "POST", json: { code: null } });
                            }, "Lock-screen code removed.")
                          }
                        >
                          Remove code
                        </button>
                      ) : null}
                    </div>
                  </div>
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
