// History: filters, three summary numbers and the table of reported fixes.
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Activity, ChevronDown, Clock, Download, MapPin } from "lucide-react";
import { Card, DeviceSelect, EmptyState, ErrorNote, PageHeader, Spinner, Stat } from "../components/ui";
import { api, ApiError, type Device, type HistoryPoint } from "../lib/api";
import { csvFromHistory, downloadBlob, fmtCoord, fmtDateTime, trailDistanceKm } from "../lib/util";
import { useLive } from "../state/Auth";

const WINDOWS = [
  { hours: 1, label: "Last 1h" },
  { hours: 6, label: "Last 6h" },
  { hours: 24, label: "Last 24h" },
  { hours: 168, label: "Last 7d" },
];

function fmtKm(km: number): string {
  if (!Number.isFinite(km)) return "0 km";
  if (km < 10) return `${km.toFixed(1).replace(/\.0$/, "")} km`;
  return `${Math.round(km)} km`;
}

export default function HistoryPage() {
  const { tick } = useLive();
  const [devices, setDevices] = useState<Device[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hours, setHours] = useState(6);
  const [points, setPoints] = useState<HistoryPoint[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingPoints, setLoadingPoints] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
  const distanceKm = useMemo(() => trailDistanceKm(points), [points]);
  const rows = useMemo(() => [...points].reverse(), [points]);
  const windowLabel = hours === 168 ? "7d" : `${hours}h`;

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
        title="Location history"
        subtitle="Every fix a device reported while tracking was live. Export it or narrow it to the last few hours."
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
          <div className="card mb-4 flex flex-wrap items-center justify-between gap-3 p-3.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <DeviceSelect devices={devices} value={selectedId} onChange={setSelectedId} />
              <div className="relative inline-flex items-center">
                <Clock size={15} className="pointer-events-none absolute left-3.5 text-slate-400" />
                <select
                  aria-label="Time window"
                  value={hours}
                  onChange={(e) => setHours(Number(e.target.value))}
                  className="h-[42px] cursor-pointer appearance-none rounded-xl border border-white/10 bg-[#081120]/90 pl-10 pr-9 text-sm font-medium text-slate-100 outline-none transition focus:border-cyan-400/50"
                >
                  {WINDOWS.map((w) => (
                    <option key={w.hours} value={w.hours}>
                      {w.label}
                    </option>
                  ))}
                </select>
                <ChevronDown size={15} className="pointer-events-none absolute right-3 text-slate-400" />
              </div>
            </div>
            <button type="button" className="btn" onClick={exportCsv} disabled={points.length === 0}>
              <Download size={14} /> Export CSV
            </button>
          </div>

          <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Stat label="Points" value={points.length} icon={<Activity size={15} />} />
            <Stat label="Distance" value={fmtKm(distanceKm)} icon={<MapPin size={15} />} />
            <Stat label="Window" value={windowLabel} icon={<Clock size={15} />} />
          </div>

          <Card title="Reported fixes" bodyClass="p-0">
            <div className="ts-scroll overflow-x-auto">
              <table className="w-full min-w-[560px] text-left text-sm">
                <thead>
                  <tr className="border-b border-white/[0.06] text-[10.5px] uppercase tracking-[0.14em] text-slate-500">
                    <th className="px-5 py-3 font-semibold">Time</th>
                    <th className="px-5 py-3 font-semibold">Position</th>
                    <th className="px-5 py-3 font-semibold">Accuracy</th>
                    <th className="px-5 py-3 font-semibold">Battery</th>
                  </tr>
                </thead>
                <tbody>
                  {loadingPoints && points.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-5 py-12 text-center">
                        <div className="flex justify-center">
                          <Spinner label="Loading positions…" />
                        </div>
                      </td>
                    </tr>
                  ) : rows.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-5 py-14 text-center text-sm text-slate-400">
                        No fixes recorded in this window.
                      </td>
                    </tr>
                  ) : (
                    rows.map((p, i) => (
                      <tr key={`${p.createdAt}-${i}`} className="border-b border-white/[0.04] last:border-0">
                        <td className="whitespace-nowrap px-5 py-3.5 text-slate-300">{fmtDateTime(p.createdAt)}</td>
                        <td className="whitespace-nowrap px-5 py-3.5 font-mono text-xs text-slate-100">
                          {fmtCoord(p.lat, p.lng)}
                        </td>
                        <td className="whitespace-nowrap px-5 py-3.5 text-slate-300">
                          {p.accuracy !== null && p.accuracy !== undefined ? `±${Math.round(p.accuracy)} m` : "—"}
                        </td>
                        <td className="whitespace-nowrap px-5 py-3.5 text-slate-300">
                          {p.battery !== null && p.battery !== undefined ? `${p.battery}%` : "—"}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}
    </>
  );
}
