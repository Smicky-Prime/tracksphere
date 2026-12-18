// Overview: live map, key numbers, selected-device summary and recent activity.
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Activity, Battery, ChevronRight, Clock, MapPin, RefreshCw, Smartphone, Wifi } from "lucide-react";
import MapView, { type TrailPoint } from "../components/MapView";
import { Card, DeviceTabs, EmptyState, ErrorNote, PageHeader, Stat, Spinner } from "../components/ui";
import { api, ApiError, type ActivityItem, type Device, type HistoryPoint } from "../lib/api";
import { fmtCoord, fmtSpeed, fmtTime, signalLabel, statusInfo, timeAgo } from "../lib/util";
import { loadBasemap } from "../lib/basemaps";
import { useLive } from "../state/Auth";

export default function Overview() {
  const { tick, live } = useLive();
  const [devices, setDevices] = useState<Device[]>([]);
  const [activity, setActivity] = useState<ActivityItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [trail, setTrail] = useState<TrailPoint[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const basemap = loadBasemap();

  const load = useCallback(async () => {
    try {
      const [devData, actData] = await Promise.all([
        api<{ devices: Device[] }>("/devices"),
        api<{ activity: ActivityItem[] }>("/activity?limit=8"),
      ]);
      setDevices(devData.devices);
      setActivity(actData.activity);
      setError(null);
      setSelectedId((current) => {
        if (current && devData.devices.some((d) => d.id === current)) return current;
        const preferred = devData.devices.find((d) => d.status === "active" && d.lat !== null) || devData.devices.find((d) => d.lat !== null) || devData.devices[0];
        return preferred ? preferred.id : null;
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load the dashboard.");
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

  const selected = useMemo(() => devices.find((d) => d.id === selectedId) || null, [devices, selectedId]);
  const activeCount = devices.filter((d) => d.status === "active").length;
  const pendingCount = devices.filter((d) => d.status === "pending").length;
  const signal = signalLabel(selected?.wifiDbm);
  const fitKey = devices.map((d) => d.id).join(",");

  if (loading) {
    return (
      <div className="py-20">
        <Spinner label="Loading your devices…" />
      </div>
    );
  }

  return (
    <>
      <PageHeader
        title="Overview"
        subtitle="Live view of every phone enrolled in your account."
        actions={
          <>
            <span className={`pill ${live ? "pill-green" : "pill-gray"}`}>
              <span className={`live-dot ${live ? "" : "off"}`} /> {live ? "Live" : "Offline"}
            </span>
            <Link to="/connect" className="btn btn-primary btn-sm">
              <Smartphone size={14} /> Connect a phone
            </Link>
          </>
        }
      />

      {error ? (
        <div className="mb-4">
          <ErrorNote message={error} onRetry={() => void load()} />
        </div>
      ) : null}

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          label="Devices"
          value={`${activeCount}/${devices.length}`}
          hint={pendingCount ? `${pendingCount} awaiting consent` : "Sharing location now"}
          icon={<Smartphone size={18} />}
        />
        <Stat
          label="Battery"
          value={selected?.battery !== null && selected?.battery !== undefined ? `${selected.battery}%` : "—"}
          hint={selected?.charging ? "Charging" : selected ? "On battery" : "No device selected"}
          icon={<Battery size={18} />}
        />
        <Stat
          label="Wi-Fi signal"
          value={selected?.wifiDbm !== null && selected?.wifiDbm !== undefined ? `${selected.wifiDbm} dBm` : "—"}
          hint={selected?.wifiSsid ? `${selected.wifiSsid} · ${signal.label}` : "Not reported by the device"}
          icon={<Wifi size={18} />}
        />
        <Stat
          label="Last fix"
          value={selected?.locationAt ? timeAgo(selected.locationAt) : "—"}
          hint={selected?.accuracy ? `±${Math.round(selected.accuracy)} m accuracy` : "Accuracy not reported"}
          icon={<Clock size={18} />}
        />
      </div>

      {devices.length === 0 ? (
        <Card title="No devices yet">
          <EmptyState title="Connect your first phone">
            Open <Link to="/connect" className="text-cyan-300 hover:underline">the connector page</Link> on your phone, sign in with the same account, and approve sharing.
          </EmptyState>
        </Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-3">
          <div className="space-y-3 lg:col-span-2">
            <Card
              title="Live map"
              action={
                <Link to="/live" className="btn btn-sm btn-ghost">
                  Open live map <ChevronRight size={14} />
                </Link>
              }
              bodyClass="p-3 sm:p-3"
            >
              <DeviceTabs devices={devices} value={selectedId} onChange={setSelectedId} className="mb-3 px-1" />
              <MapView
                devices={devices}
                selectedId={selectedId}
                trail={trail}
                basemap={basemap}
                onSelect={setSelectedId}
                fitKey={fitKey}
                heightClass="h-[380px] sm:h-[460px]"
              />
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 px-1 text-xs muted">
                <span>
                  {devices.filter((d) => d.lat !== null).length} of {devices.length} devices have a location.
                </span>
                {selected ? (
                  <span>
                    Selected: <span className="text-slate-200">{selected.name}</span> · {fmtCoord(selected.lat, selected.lng)}
                  </span>
                ) : null}
              </div>
            </Card>
          </div>

          <div className="space-y-4">
            <Card title="Selected device" action={selected ? <span className={statusInfo(selected).cls}>{statusInfo(selected).label}</span> : null}>
              {selected ? (
                <div className="space-y-3">
                  <div>
                    <p className="font-display text-lg font-semibold text-white">{selected.name}</p>
                    <p className="text-xs muted">
                      {selected.publicId}
                      {selected.model ? ` · ${selected.model}` : ""}
                      {selected.os ? ` · ${selected.os}` : ""}
                    </p>
                  </div>
                  <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
                    <div>
                      <dt className="text-[11px] muted">Coordinates</dt>
                      <dd className="font-medium text-slate-100">{fmtCoord(selected.lat, selected.lng)}</dd>
                    </div>
                    <div>
                      <dt className="text-[11px] muted">Accuracy</dt>
                      <dd className="font-medium text-slate-100">{selected.accuracy ? `±${Math.round(selected.accuracy)} m` : "—"}</dd>
                    </div>
                    <div>
                      <dt className="text-[11px] muted">Last fix</dt>
                      <dd className="font-medium text-slate-100">
                        {selected.locationAt ? `${fmtTime(selected.locationAt)} (${timeAgo(selected.locationAt)})` : "No fix yet"}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[11px] muted">Speed</dt>
                      <dd className="font-medium text-slate-100">{fmtSpeed(selected.speedKmh)}</dd>
                    </div>
                    <div>
                      <dt className="text-[11px] muted">Connection</dt>
                      <dd className="font-medium capitalize text-slate-100">{selected.connectionType || "unknown"}</dd>
                    </div>
                    <div>
                      <dt className="text-[11px] muted">Controls</dt>
                      <dd className="font-medium text-slate-100">{selected.controlsApprovedAt ? "Allowed" : "Not allowed"}</dd>
                    </div>
                  </dl>
                  <div className="flex flex-wrap gap-2 pt-1">
                    <Link to="/live" className="btn btn-sm">
                      <MapPin size={14} /> Live location
                    </Link>
                    <Link to="/history" className="btn btn-sm">
                      <Clock size={14} /> History
                    </Link>
                    <Link to="/devices" className="btn btn-sm btn-ghost">
                      Manage <ChevronRight size={14} />
                    </Link>
                  </div>
                </div>
              ) : (
                <p className="text-sm muted">Select a device to see its details.</p>
              )}
            </Card>

            <Card
              title="Recent activity"
              action={
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => void load()} title="Refresh">
                  <RefreshCw size={13} />
                </button>
              }
            >
              {activity.length === 0 ? (
                <p className="text-sm muted">No activity yet. Events show here when devices connect, move or receive commands.</p>
              ) : (
                <ul className="space-y-2.5">
                  {activity.map((a) => (
                    <li key={a.id} className="flex items-start gap-2.5 text-sm">
                      <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-cyan-300/80" />
                      <div className="min-w-0">
                        <p className="leading-snug text-slate-200">{a.message}</p>
                        <p className="text-[11px] muted">{timeAgo(a.createdAt)}</p>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              <p className="mt-3 flex items-center gap-1.5 text-[11px] muted">
                <Activity size={12} /> Updates arrive live when the stream is connected.
              </p>
            </Card>
          </div>
        </div>
      )}
    </>
  );
}
