// Live Location: large map with follow mode, map layers and a fullscreen button.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Crosshair, Layers, Maximize, MapPin } from "lucide-react";
import { Link } from "react-router-dom";
import MapView, { type TrailPoint } from "../components/MapView";
import { DeviceTabs, EmptyState, ErrorNote, PageHeader, Spinner } from "../components/ui";
import { api, ApiError, type Device, type HistoryPoint } from "../lib/api";
import { BASEMAPS, loadBasemap, saveBasemap, type BasemapId } from "../lib/basemaps";
import { fmtCoord, fmtSpeed, fmtTime, isFresh, statusInfo, timeAgo } from "../lib/util";
import { useLive } from "../state/Auth";

export default function Live() {
  const { tick } = useLive();
  const [devices, setDevices] = useState<Device[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [trail, setTrail] = useState<TrailPoint[]>([]);
  const [basemap, setBasemap] = useState<BasemapId>(loadBasemap());
  const [follow, setFollow] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [fitKey, setFitKey] = useState(0);
  const [fullscreen, setFullscreen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await api<{ devices: Device[] }>("/devices");
      setDevices(data.devices);
      setError(null);
      setSelectedId((current) => {
        if (current && data.devices.some((d) => d.id === current)) return current;
        const preferred = data.devices.find((d) => d.status === "active" && d.lat !== null) || data.devices.find((d) => d.lat !== null) || data.devices[0];
        return preferred ? preferred.id : null;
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

  useEffect(() => {
    if (!selectedId) {
      setTrail([]);
      return;
    }
    let cancelled = false;
    api<{ points: HistoryPoint[] }>(`/devices/${encodeURIComponent(selectedId)}/history?hours=6`)
      .then((data) => {
        if (!cancelled) setTrail(data.points.map((p) => ({ lat: p.lat, lng: p.lng })));
      })
      .catch(() => {
        if (!cancelled) setTrail([]);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedId, tick]);

  useEffect(() => {
    const onChange = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  const selected = useMemo(() => devices.find((d) => d.id === selectedId) || null, [devices, selectedId]);

  const pickBasemap = (id: BasemapId) => {
    setBasemap(id);
    saveBasemap(id);
  };

  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await wrapperRef.current?.requestFullscreen?.();
    } catch {
      // Fullscreen may be blocked by the browser.
    }
  };

  if (loading) {
    return (
      <div className="py-20">
        <Spinner label="Loading map…" />
      </div>
    );
  }

  return (
    <>
      <PageHeader
        title="Live Location"
        subtitle="Follow the selected device in real time. The trail shows the last 6 hours."
        actions={
          selected ? (
            <span className={statusInfo(selected).cls}>{statusInfo(selected).label}</span>
          ) : null
        }
      />

      {error ? (
        <div className="mb-4">
          <ErrorNote message={error} onRetry={() => void load()} />
        </div>
      ) : null}

      {devices.length === 0 ? (
        <div className="card p-6">
          <EmptyState title="No devices to show">
            Connect a phone first: open <Link to="/connect" className="text-cyan-300 hover:underline">/connect</Link> on it and approve sharing.
          </EmptyState>
        </div>
      ) : (
        <>
          <DeviceTabs devices={devices} value={selectedId} onChange={setSelectedId} className="mb-3" />
          <div ref={wrapperRef} className={`${fullscreen ? "h-screen w-screen bg-[#04060c] p-3" : ""}`}>
            <MapView
              devices={devices}
              selectedId={selectedId}
              trail={trail}
              basemap={basemap}
              onSelect={setSelectedId}
              follow={follow}
              fitKey={fitKey}
              heightClass={fullscreen ? "h-[calc(100vh-24px)]" : "h-[62vh] min-h-[430px]"}
            >
              <div className="pointer-events-none absolute inset-0 flex flex-col justify-between p-3">
                {/* Top-left info card */}
                {selected ? (
                  <div className="pointer-events-auto card max-w-[290px] p-3.5 sm:max-w-xs">
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-display truncate text-base font-semibold text-white">{selected.name}</p>
                      <span className={`pill ${isFresh(selected) ? "pill-cyan" : "pill-gray"}`}>{isFresh(selected) ? "Live" : "Stale"}</span>
                    </div>
                    <p className="mt-0.5 text-[11px] muted">{selected.publicId}</p>
                    <p className="mt-2 flex items-center gap-1.5 text-sm text-slate-200">
                      <MapPin size={14} className="text-cyan-300" /> {fmtCoord(selected.lat, selected.lng)}
                    </p>
                    <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
                      <span className="muted">Accuracy</span>
                      <span className="text-right text-slate-200">{selected.accuracy ? `±${Math.round(selected.accuracy)} m` : "—"}</span>
                      <span className="muted">Last fix</span>
                      <span className="text-right text-slate-200">
                        {selected.locationAt ? `${fmtTime(selected.locationAt)} · ${timeAgo(selected.locationAt)}` : "No fix"}
                      </span>
                      <span className="muted">Speed</span>
                      <span className="text-right text-slate-200">{fmtSpeed(selected.speedKmh)}</span>
                      <span className="muted">Battery</span>
                      <span className="text-right text-slate-200">
                        {selected.battery !== null && selected.battery !== undefined ? `${selected.battery}%${selected.charging ? " · charging" : ""}` : "—"}
                      </span>
                    </div>
                    {selected.status !== "active" ? (
                      <p className="mt-2 rounded-lg border border-amber-400/25 bg-amber-400/10 px-2.5 py-1.5 text-[11px] text-amber-200">
                        {selected.status === "paused"
                          ? "Tracking is paused. The last known position stays on the map."
                          : selected.status === "revoked"
                            ? "Tracking was revoked for this device."
                            : "This device has not approved sharing yet."}
                      </p>
                    ) : null}
                  </div>
                ) : (
                  <div />
                )}

                {/* Bottom toolbar */}
                <div className="flex flex-wrap items-end justify-between gap-2">
                  <div className="pointer-events-auto card flex flex-wrap items-center gap-1.5 p-2">
                    <span className="flex items-center gap-1 px-1 text-[11px] font-semibold uppercase tracking-wider muted">
                      <Layers size={13} /> Map
                    </span>
                    {BASEMAPS.map((b) => (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() => pickBasemap(b.id)}
                        className={`btn btn-chip btn-sm ${basemap === b.id ? "border-cyan-400/50 bg-cyan-400/15 text-cyan-100" : "btn-ghost"}`}
                      >
                        {b.label}
                      </button>
                    ))}
                    <span className="mx-1 h-5 w-px bg-white/10" />
                    <button
                      type="button"
                      className={`btn btn-sm ${follow ? "border-cyan-400/50 bg-cyan-400/15 text-cyan-100" : "btn-ghost"}`}
                      onClick={() => setFollow((v) => !v)}
                      title="Keep the map centred on the selected device"
                    >
                      <Crosshair size={14} /> Follow {follow ? "on" : "off"}
                    </button>
                    <button type="button" className="btn btn-sm btn-ghost" onClick={() => setFitKey((k) => k + 1)} title="Fit all devices">
                      Fit all
                    </button>
                    <button type="button" className="btn btn-sm btn-ghost" onClick={() => void toggleFullscreen()} title="Full screen">
                      <Maximize size={14} /> {fullscreen ? "Exit" : "Full screen"}
                    </button>
                  </div>
                  <span className="hidden rounded-full bg-black/45 px-2 py-1 text-[10px] text-slate-300 sm:inline">
                    Trail: {Math.max(0, trail.length)} points
                  </span>
                </div>
              </div>
            </MapView>
          </div>
        </>
      )}
    </>
  );
}
