// Live Location: large HD map with place search, basemap switching, follow mode and fullscreen.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import MapView, { type TrailPoint } from "../components/MapView";
import { DeviceSelect, EmptyState, ErrorNote, PageHeader, Spinner } from "../components/ui";
import { api, ApiError, type Device, type HistoryPoint } from "../lib/api";
import { loadBasemap, saveBasemap, type BasemapId } from "../lib/basemaps";
import { normalizeNetworkLabel } from "../lib/network";
import { fmtCoord, fmtTime } from "../lib/util";
import { useLive } from "../state/Auth";

function coordPill(device: Device): string | null {
  if (typeof device.lat !== "number" || typeof device.lng !== "number") return null;
  const lat = `${Math.abs(device.lat).toFixed(4)}° ${device.lat >= 0 ? "N" : "S"}`;
  const lng = `${Math.abs(device.lng).toFixed(4)}° ${device.lng >= 0 ? "E" : "W"}`;
  const net = normalizeNetworkLabel(device.connectionType);
  return `${lat}, ${lng}${device.accuracy ? ` · ±${Math.round(device.accuracy)} m` : ""}${net !== "Unknown" ? ` · ${net}` : ""}`;
}

export default function Live() {
  const { tick } = useLive();
  const [devices, setDevices] = useState<Device[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [trail, setTrail] = useState<TrailPoint[]>([]);
  const [basemap, setBasemap] = useState<BasemapId>(() => loadBasemap());
  const [follow, setFollow] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await api<{ devices: Device[] }>("/devices");
      setDevices(data.devices);
      setError(null);
      setSelectedId((current) => {
        if (current && data.devices.some((d) => d.id === current)) return current;
        const preferred =
          data.devices.find((d) => d.status === "active" && d.lat !== null) ||
          data.devices.find((d) => d.lat !== null) ||
          data.devices[0];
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

  const pill = selected ? coordPill(selected) : null;

  return (
    <>
      <PageHeader
        title="Live Location"
        subtitle="Follow the devices that granted consent, with accuracy, speed and heading on the HD map."
        actions={
          selected ? (
            <>
              <DeviceSelect devices={devices} value={selectedId} onChange={setSelectedId} />
              {pill ? (
                <span className="inline-flex items-center whitespace-nowrap rounded-full border border-cyan-400/25 bg-cyan-500/10 px-3.5 py-2 text-xs font-semibold text-cyan-200">
                  {pill}
                </span>
              ) : null}
            </>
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
            Connect a phone first: open <Link to="/connect" className="text-cyan-300 hover:underline">/connect</Link> on it and
            approve sharing.
          </EmptyState>
        </div>
      ) : (
        <div ref={wrapperRef} className={fullscreen ? "fixed inset-0 z-50 bg-[#040911] p-3" : ""}>
          <MapView
            devices={devices}
            selectedId={selectedId}
            trail={trail}
            basemap={basemap}
            onBasemapChange={pickBasemap}
            showStyleSwitch
            searchable
            onSelect={setSelectedId}
            follow={follow}
            onFollowToggle={() => setFollow((v) => !v)}
            fullscreen={fullscreen}
            onFullscreen={() => void toggleFullscreen()}
            heightClass={fullscreen ? "h-[calc(100vh-24px)]" : "h-[calc(100vh-232px)] min-h-[520px]"}
          >
            {selected ? (
              <div className="pointer-events-none absolute bottom-10 left-3 right-3 z-10 sm:bottom-3 sm:right-auto sm:max-w-[calc(100%-300px)]">
                <div className="pointer-events-auto inline-block max-w-full truncate rounded-xl border border-white/10 bg-[#07101d]/90 px-3.5 py-2 text-xs text-slate-300 shadow-lg backdrop-blur-xl">
                  <span className="font-semibold text-white">{selected.name}</span>
                  <span className="mx-1.5 text-slate-600">·</span>
                  {fmtCoord(selected.lat, selected.lng)}
                  {selected.accuracy ? (
                    <>
                      <span className="mx-1.5 text-slate-600">·</span>±{Math.round(selected.accuracy)} m
                    </>
                  ) : null}
                  {selected.connectionType && normalizeNetworkLabel(selected.connectionType) !== "Unknown" ? (
                    <>
                      <span className="mx-1.5 text-slate-600">·</span>
                      <span className="text-cyan-200">{normalizeNetworkLabel(selected.connectionType)}</span>
                    </>
                  ) : null}
                  {selected.networkName ? (
                    <span className="text-slate-400"> · {selected.networkName}</span>
                  ) : null}
                  {selected.locationAt ? (
                    <>
                      <span className="mx-1.5 text-slate-600">·</span>
                      {fmtTime(selected.locationAt)}
                    </>
                  ) : null}
                  {selected.status !== "active" ? (
                    <>
                      <span className="mx-1.5 text-slate-600">·</span>
                      <span className="capitalize text-amber-300">{selected.status}</span>
                    </>
                  ) : null}
                </div>
              </div>
            ) : null}
          </MapView>
        </div>
      )}
    </>
  );
}
