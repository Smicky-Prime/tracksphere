// Wi-Fi Monitor: current radio summary, 24-hour signal chart and nearby networks.
import { useCallback, useEffect, useMemo, useState } from "react";
import { Lock, Wifi } from "lucide-react";
import { Link } from "react-router-dom";
import { Card, DeviceTabs, EmptyState, ErrorNote, PageHeader, SignalBars, Spinner, Stat } from "../components/ui";
import { api, ApiError, type Device, type NearbyNetwork, type WifiPoint } from "../lib/api";
import { fmtSpeed, fmtTime, signalLabel, timeAgo } from "../lib/util";
import { useLive } from "../state/Auth";

function SignalChart({ points }: { points: WifiPoint[] }) {
  const usable = points.filter((p) => typeof p.dbm === "number") as { dbm: number; quality: number | null; createdAt: number }[];
  if (usable.length < 2) {
    return (
      <div className="grid h-44 place-items-center rounded-xl border border-dashed border-white/10 text-sm muted">
        Not enough signal readings yet.
      </div>
    );
  }
  const W = 640;
  const H = 190;
  const padL = 38;
  const padR = 12;
  const padT = 12;
  const padB = 24;
  const minDbm = -95;
  const maxDbm = -25;
  const x = (i: number) => padL + (i / (usable.length - 1)) * (W - padL - padR);
  const y = (dbm: number) => padT + ((maxDbm - Math.max(minDbm, Math.min(maxDbm, dbm))) / (maxDbm - minDbm)) * (H - padT - padB);
  const line = usable.map((p, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(p.dbm).toFixed(1)}`).join(" ");
  const area = `${line} L${x(usable.length - 1).toFixed(1)},${H - padB} L${x(0).toFixed(1)},${H - padB} Z`;
  const grid = [-30, -50, -70, -90];

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-48 w-full" role="img" aria-label="Wi-Fi signal history in dBm">
      <defs>
        <linearGradient id="dbmFill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#22d3ee" stopOpacity="0.32" />
          <stop offset="100%" stopColor="#22d3ee" stopOpacity="0.02" />
        </linearGradient>
      </defs>
      {grid.map((g) => (
        <g key={g}>
          <line x1={padL} x2={W - padR} y1={y(g)} y2={y(g)} stroke="rgba(148,163,184,0.16)" strokeDasharray="3 5" />
          <text x={padL - 6} y={y(g) + 3} textAnchor="end" fontSize="10" fill="#8b9bb4">
            {g}
          </text>
        </g>
      ))}
      <path d={area} fill="url(#dbmFill)" />
      <path d={line} fill="none" stroke="#22d3ee" strokeWidth="2.4" strokeLinejoin="round" strokeLinecap="round" />
      {usable.length <= 40
        ? usable.map((p, i) => <circle key={i} cx={x(i)} cy={y(p.dbm)} r="2.4" fill="#a5f3fc" />)
        : null}
      <text x={padL} y={H - 7} fontSize="10" fill="#8b9bb4">
        {fmtTime(usable[0].createdAt)}
      </text>
      <text x={W - padR} y={H - 7} fontSize="10" fill="#8b9bb4" textAnchor="end">
        {fmtTime(usable[usable.length - 1].createdAt)}
      </text>
    </svg>
  );
}

export default function WifiPage() {
  const { tick } = useLive();
  const [devices, setDevices] = useState<Device[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [points, setPoints] = useState<WifiPoint[]>([]);
  const [nearby, setNearby] = useState<NearbyNetwork[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDevices = useCallback(async () => {
    try {
      const data = await api<{ devices: Device[] }>("/devices");
      setDevices(data.devices);
      setError(null);
      setSelectedId((current) => {
        if (current && data.devices.some((d) => d.id === current)) return current;
        const preferred = data.devices.find((d) => d.wifiDbm !== null) || data.devices[0];
        return preferred ? preferred.id : null;
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load devices.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDevices();
  }, [loadDevices, tick]);

  useEffect(() => {
    if (!selectedId) {
      setPoints([]);
      setNearby([]);
      return;
    }
    let cancelled = false;
    api<{ points: WifiPoint[]; nearby: NearbyNetwork[] }>(`/devices/${encodeURIComponent(selectedId)}/wifi?hours=24`)
      .then((data) => {
        if (cancelled) return;
        setPoints(data.points);
        setNearby(data.nearby);
      })
      .catch(() => {
        if (!cancelled) {
          setPoints([]);
          setNearby([]);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [selectedId, tick]);

  const selected = useMemo(() => devices.find((d) => d.id === selectedId) || null, [devices, selectedId]);
  const signal = signalLabel(selected?.wifiDbm);

  if (loading) {
    return (
      <div className="py-20">
        <Spinner label="Loading Wi-Fi data…" />
      </div>
    );
  }

  return (
    <>
      <PageHeader title="Wi-Fi Monitor" subtitle="Signal strength, link quality and nearby networks reported by the selected device." />
      {error ? (
        <div className="mb-4">
          <ErrorNote message={error} onRetry={() => void loadDevices()} />
        </div>
      ) : null}

      {devices.length === 0 ? (
        <Card>
          <EmptyState title="No devices yet">
            Connect a phone from <Link to="/connect" className="text-cyan-300 hover:underline">/connect</Link>.
          </EmptyState>
        </Card>
      ) : (
        <>
          <DeviceTabs devices={devices} value={selectedId} onChange={setSelectedId} className="mb-4" />

          {selected ? (
            <>
              <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
                <Stat
                  label="Connected network"
                  value={<span className="break-words text-lg sm:text-xl">{selected.wifiSsid || "Not reported"}</span>}
                  hint={selected.wifiSsid ? "SSID from the device" : "Browsers rarely expose the SSID"}
                  icon={<Wifi size={18} />}
                />
                <Stat
                  label="Signal"
                  value={selected.wifiDbm !== null && selected.wifiDbm !== undefined ? `${selected.wifiDbm} dBm` : "—"}
                  hint={
                    <span className="inline-flex items-center gap-2">
                      <SignalBars bars={signal.bars} /> {signal.label}
                    </span>
                  }
                />
                <Stat
                  label="Quality"
                  value={selected.wifiQuality !== null && selected.wifiQuality !== undefined ? `${Math.round(selected.wifiQuality)}%` : "—"}
                  hint={selected.wifiBand ? `Band: ${selected.wifiBand}` : "Band not reported"}
                />
                <Stat
                  label="Link speed"
                  value={selected.wifiLink !== null && selected.wifiLink !== undefined ? `${Math.round(selected.wifiLink)} Mbps` : "—"}
                  hint={`Downlink estimate: ${selected.networkDownlink !== null && selected.networkDownlink !== undefined ? `${selected.networkDownlink} Mbps` : "—"}`}
                />
              </div>

              <div className="grid gap-4 lg:grid-cols-3">
                <Card
                  title="Signal history (24 hours)"
                  className="lg:col-span-2"
                  action={<span className="text-xs muted">{points.length} samples</span>}
                >
                  <SignalChart points={points} />
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs muted">
                    <span>Values closer to the top are stronger. −30 dBm is best, −90 dBm is weak.</span>
                    <span>
                      Connection: <span className="capitalize text-slate-200">{selected.connectionType || "unknown"}</span> ·{" "}
                      {fmtSpeed(selected.networkDownlink)} downlink
                    </span>
                  </div>
                </Card>

                <Card title="Nearby networks" action={<span className="text-xs muted">{nearby.length}</span>}>
                  {nearby.length === 0 ? (
                    <p className="text-sm muted">
                      This device has not reported nearby networks. Mobile web browsers do not allow network scans; a native wrapper can send them.
                    </p>
                  ) : (
                    <ul className="ts-scroll max-h-[300px] space-y-2 overflow-auto pr-1">
                      {nearby.map((n, i) => {
                        const s = signalLabel(n.dbm);
                        return (
                          <li key={`${n.ssid}-${i}`} className="flex items-center justify-between gap-3 rounded-xl border border-white/8 bg-white/[0.02] px-3 py-2">
                            <div className="min-w-0">
                              <p className="flex items-center gap-1.5 truncate text-sm font-medium text-slate-100">
                                {n.secured ? <Lock size={12} className="text-slate-400" /> : null}
                                {n.ssid}
                              </p>
                              <p className="text-[11px] muted">
                                {n.band || "Band unknown"} · {n.dbm !== null && n.dbm !== undefined ? `${n.dbm} dBm · ${s.label}` : "signal unknown"}
                              </p>
                            </div>
                            <SignalBars bars={s.bars} />
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </Card>
              </div>

              <div className="card mt-4 p-4 text-xs leading-relaxed muted">
                <span className="font-semibold text-slate-300">What a web page can measure:</span> browsers do not expose the Wi-Fi name, dBm or nearby
                scans to normal web pages. The phone connector sends connection type and an estimated downlink; the values above appear when a device sends
                them (for example a native wrapper or a test device). Accuracy and last report:{" "}
                {selected.lastSeenAt ? `${timeAgo(selected.lastSeenAt)}` : "never"}.
                {selected.status !== "active" ? ` Tracking is ${selected.status}.` : ""}
              </div>
            </>
          ) : (
            <Card>
              <EmptyState title="Select a device above" />
            </Card>
          )}
        </>
      )}
    </>
  );
}
