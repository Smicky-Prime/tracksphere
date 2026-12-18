// History: movement trail on a map, day-grouped position list, summary numbers and CSV export.
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Download } from "lucide-react";
import MapView from "../components/MapView";
import { Card, DeviceTabs, EmptyState, ErrorNote, PageHeader, Stat, Spinner } from "../components/ui";
import { api, ApiError, type Device, type HistoryPoint } from "../lib/api";
import { fmtCoord, fmtDistance, fmtTime, trailDistanceKm, csvFromHistory, downloadBlob, timeAgo } from "../lib/util";
import { loadBasemap } from "../lib/basemaps";
import { useLive } from "../state/Auth";

const WINDOWS = [
  { hours: 1, label: "1 hour" },
  { hours: 6, label: "6 hours" },
  { hours: 24, label: "24 hours" },
  { hours: 168, label: "7 days" },
];

export default function HistoryPage() {
  const { tick } = useLive();
  const [devices, setDevices] = useState<Device[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hours, setHours] = useState(24);
  const [points, setPoints] = useState<HistoryPoint[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingPoints, setLoadingPoints] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fitCount, setFitCount] = useState(0);
  const basemap = loadBasemap();

  const loadDevices = useCallback(async () => {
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
    void loadDevices();
  }, [loadDevices]);

  const loadHistory = useCallback(async () => {
    if (!selectedId) {
      setPoints([]);
      return;
    }
    setLoadingPoints(true);
    try {
      const data = await api<{ points: HistoryPoint[] }>(`/devices/${encodeURIComponent(selectedId)}/history?hours=${hours}`);
      setPoints(data.points);
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load history.");
      setPoints([]);
    } finally {
      setLoadingPoints(false);
    }
  }, [selectedId, hours]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory, tick]);

  const selected = useMemo(() => devices.find((d) => d.id === selectedId) || null, [devices, selectedId]);

  const summary = useMemo(() => {
    if (points.length === 0) return { distance: 0, avgAccuracy: null as number | null, first: null as number | null, last: null as number | null, maxSpeed: 0 };
    const distance = trailDistanceKm(points);
    const acc = points.map((p) => p.accuracy).filter((a): a is number => typeof a === "number" && Number.isFinite(a));
    const avgAccuracy = acc.length ? acc.reduce((s, a) => s + a, 0) / acc.length : null;
    let maxSpeed = 0;
    for (let i = 1; i < points.length; i++) {
      const dt = (points[i].createdAt - points[i - 1].createdAt) / 3600_000;
      if (dt > 0 && dt < 0.05) {
        const seg = trailDistanceKm([points[i - 1], points[i]]);
        maxSpeed = Math.max(maxSpeed, seg / dt);
      }
    }
    return { distance, avgAccuracy, first: points[0].createdAt, last: points[points.length - 1].createdAt, maxSpeed };
  }, [points]);

  const days = useMemo(() => {
    const map = new Map<string, HistoryPoint[]>();
    for (const p of points) {
      const key = new Date(p.createdAt).toDateString();
      const list = map.get(key);
      if (list) list.push(p);
      else map.set(key, [p]);
    }
    return Array.from(map.entries()).map(([key, list]) => ({
      key,
      label: new Date(list[0].createdAt).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric", year: "numeric" }),
      points: [...list].reverse(),
    }));
  }, [points]);

  const markerDevices = useMemo<Device[]>(() => {
    if (!selected || points.length === 0) return [];
    const last = points[points.length - 1];
    return [
      {
        ...selected,
        lat: last.lat,
        lng: last.lng,
        accuracy: last.accuracy,
        battery: last.battery,
        locationAt: last.createdAt,
        status: selected.status === "active" ? "active" : selected.status,
      },
    ];
  }, [selected, points]);

  const exportCsv = () => {
    if (!selected || points.length === 0) return;
    const safe = selected.name.replace(/[^a-z0-9-_]+/gi, "-").toLowerCase();
    const filename = `tracksphere-history-${safe}-${hours}h.csv`;
    downloadBlob(filename, csvFromHistory(points, selected.name), "text/csv;charset=utf-8");
  };

  if (loading) {
    return (
      <div className="py-20">
        <Spinner label="Loading history…" />
      </div>
    );
  }

  return (
    <>
      <PageHeader
        title="Location History"
        subtitle="Past positions are kept for up to 7 days. Pick a device and a time window."
        actions={
          selected ? (
            <span className="pill pill-cyan">
              <span className="live-dot" /> Updated {timeAgo(summary.last)}
            </span>
          ) : null
        }
      />

      {error ? (
        <div className="mb-4">
          <ErrorNote message={error} onRetry={() => void loadHistory()} />
        </div>
      ) : null}

      {devices.length === 0 ? (
        <Card>
          <EmptyState title="No devices yet">
            Connect a phone from <Link to="/connect" className="text-cyan-300 hover:underline">/connect</Link> to start a history.
          </EmptyState>
        </Card>
      ) : (
        <>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <DeviceTabs devices={devices} value={selectedId} onChange={setSelectedId} />
            <div className="flex flex-wrap items-center gap-1.5">
              {WINDOWS.map((w) => (
                <button
                  key={w.hours}
                  type="button"
                  className={`btn btn-chip btn-sm ${hours === w.hours ? "border-cyan-400/50 bg-cyan-400/15 text-cyan-100" : "btn-ghost"}`}
                  onClick={() => setHours(w.hours)}
                >
                  {w.label}
                </button>
              ))}
              <button type="button" className="btn btn-sm" onClick={exportCsv} disabled={points.length === 0}>
                <Download size={14} /> Export CSV
              </button>
            </div>
          </div>

          {selected ? (
            <>
              <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
                <Stat label="Positions" value={points.length} hint={`Last ${WINDOWS.find((w) => w.hours === hours)?.label || `${hours} h`}`} />
                <Stat label="Distance covered" value={fmtDistance(summary.distance)} hint="Straight lines between fixes" />
                <Stat
                  label="Average accuracy"
                  value={summary.avgAccuracy !== null ? `±${Math.round(summary.avgAccuracy)} m` : "—"}
                  hint="From the device GPS report"
                />
                <Stat
                  label="Time range"
                  value={summary.first ? fmtTime(summary.first) : "—"}
                  hint={summary.last ? `to ${fmtTime(summary.last)}` : "No data in this window"}
                />
              </div>

              <div className="grid gap-4 lg:grid-cols-5">
                <Card
                  title={`Trail — ${selected.name}`}
                  className="lg:col-span-3"
                  bodyClass="p-3 sm:p-3"
                  action={
                    <button type="button" className="btn btn-sm btn-ghost" onClick={() => setFitCount((c) => c + 1)}>
                      Fit trail
                    </button>
                  }
                >
                  {loadingPoints && points.length === 0 ? (
                    <div className="grid h-[380px] place-items-center">
                      <Spinner label="Loading trail…" />
                    </div>
                  ) : points.length === 0 ? (
                    <div className="grid h-[380px] place-items-center">
                      <EmptyState title="No positions in this window">
                        Try a longer window, or check that tracking is active on the phone.
                      </EmptyState>
                    </div>
                  ) : (
                    <MapView
                      devices={markerDevices}
                      selectedId={selected.id}
                      trail={points.map((p) => ({ lat: p.lat, lng: p.lng }))}
                      basemap={basemap}
                      fitKey={`${selected.id}:${hours}:${fitCount}`}
                      heightClass="h-[380px]"
                    />
                  )}
                  <p className="mt-2 px-1 text-[11px] muted">
                    Movement paths are approximate. A phone can report noisy positions when indoor accuracy is poor.
                  </p>
                </Card>

                <Card
                  title="Positions"
                  className="lg:col-span-2"
                  bodyClass="p-0"
                  action={<span className="text-xs muted">{points.length} rows</span>}
                >
                  {days.length === 0 ? (
                    <div className="p-4">
                      <EmptyState title="Nothing recorded yet" />
                    </div>
                  ) : (
                    <div className="ts-scroll max-h-[460px] overflow-auto">
                      {days.map((day) => (
                        <div key={day.key}>
                          <div className="sticky top-0 z-10 border-y border-white/5 bg-[#080e1b]/95 px-4 py-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400 backdrop-blur">
                            {day.label}
                            <span className="ml-2 font-normal normal-case text-slate-500">{day.points.length} fixes</span>
                          </div>
                          <ul className="divide-y divide-white/5">
                            {day.points.map((p) => (
                              <li key={p.createdAt} className="flex items-center justify-between gap-3 px-4 py-2 text-sm">
                                <div className="min-w-0">
                                  <p className="font-mono text-xs text-slate-100">{fmtCoord(p.lat, p.lng)}</p>
                                  <p className="text-[11px] muted">
                                    {p.accuracy !== null && p.accuracy !== undefined ? `±${Math.round(p.accuracy)} m` : "accuracy n/a"}
                                    {p.battery !== null && p.battery !== undefined ? ` · ${p.battery}%` : ""}
                                  </p>
                                </div>
                                <span className="shrink-0 text-xs muted">{fmtTime(p.createdAt)}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      ))}
                    </div>
                  )}
                </Card>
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
