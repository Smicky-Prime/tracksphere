// Overview: live device map, key numbers, selected-device summary and recent activity.
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Activity, Battery, ChevronRight, Clock, MapPin, Plus, RefreshCw, Smartphone } from "lucide-react";
import MapView, { type TrailPoint } from "../components/MapView";
import { Card, EmptyState, ErrorNote, PageHeader, Stat, Spinner } from "../components/ui";
import { api, ApiError, type ActivityItem, type Device, type HistoryPoint } from "../lib/api";
import { networkDetail, normalizeNetworkLabel } from "../lib/network";
import { fmtCoord, fmtSpeed, fmtTime, signalLabel, statusInfo, timeAgo } from "../lib/util";
import { loadBasemap, saveBasemap, type BasemapId } from "../lib/basemaps";
import { useLive } from "../state/Auth";

export default function Overview() {
  const { tick } = useLive();
  const [devices, setDevices] = useState<Device[]>([]);
  const [activity, setActivity] = useState<ActivityItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [trail, setTrail] = useState<TrailPoint[]>([]);
  const [basemap, setBasemap] = useState<BasemapId>(() => loadBasemap());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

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
        const preferred =
          devData.devices.find((d) => d.status === "active" && d.lat !== null) ||
          devData.devices.find((d) => d.lat !== null) ||
          devData.devices[0];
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

  const pickBasemap = (id: BasemapId) => {
    setBasemap(id);
    saveBasemap(id);
  };

  const selected = useMemo(() => devices.find((d) => d.id === selectedId) || null, [devices, selectedId]);
  const activeCount = devices.filter((d) => d.status === "active").length;
  const locatedCount = devices.filter((d) => typeof d.lat === "number" && typeof d.lng === "number").length;
  const signal = signalLabel(selected?.wifiDbm);
  const netLabel = normalizeNetworkLabel(selected?.connectionType);
  const netDetail = selected ? networkDetail(selected) : "";
  const fitKey = devices.map((d) => d.id).join(",");

  const batteryValues = devices.map((d) => d.battery).filter((b): b is number => typeof b === "number");
  const avgBattery = batteryValues.length ? Math.round(batteryValues.reduce((s, b) => s + b, 0) / batteryValues.length) : null;
  const latestFix = devices.reduce((latest, d) => Math.max(latest, d.locationAt || 0), 0) || null;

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
        subtitle="Live map, battery, Wi-Fi and location health for the devices you own."
        actions={
          <Link to="/connect" className="btn btn-primary btn-lg">
            <Plus size={16} /> Connect a device
          </Link>
        }
      />

      {error ? (
        <div className="mb-4">
          <ErrorNote message={error} onRetry={() => void load()} />
        </div>
      ) : null}

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Devices" value={devices.length} hint="signed in" icon={<Smartphone size={15} />} />
        <Stat label="Active" value={activeCount} hint="sharing now" icon={<Activity size={15} />} />
        <Stat label="With location" value={locatedCount} hint="position reported" icon={<MapPin size={15} />} />
        <Stat
          label="Avg battery"
          value={avgBattery !== null ? `${avgBattery}%` : "—"}
          hint={latestFix ? `last fix ${timeAgo(latestFix)}` : "no fix yet"}
          icon={<Battery size={15} />}
        />
      </div>

      <Card
        className="mb-4 overflow-hidden"
        title={
          <span className="flex items-center gap-2 font-display text-[15px] font-semibold text-white">
            <MapPin size={16} className="text-cyan-300" /> Live device map
          </span>
        }
        action={
          <span className="text-xs text-slate-500">
            {locatedCount} pinned{latestFix ? ` · updated ${timeAgo(latestFix)}` : ""}
          </span>
        }
        bodyClass="p-0 overflow-hidden"
      >
        {devices.length === 0 ? (
          <div className="p-4">
            <EmptyState title="Connect your first phone">
              Open <Link to="/connect" className="text-cyan-300 hover:underline">the connector page</Link> on your phone, sign in
              with the same account, and approve sharing.
            </EmptyState>
          </div>
        ) : (
          <MapView
            devices={devices}
            selectedId={selectedId}
            trail={trail}
            basemap={basemap}
            onBasemapChange={pickBasemap}
            showStyleSwitch
            onSelect={setSelectedId}
            fitKey={fitKey}
            heightClass="h-[430px] sm:h-[520px]"
            roundedClass="rounded-b-[1.05rem]"
          />
        )}
      </Card>

      {devices.length > 0 ? (
        <div className="grid gap-4 lg:grid-cols-3">
          <Card
            className="lg:col-span-2"
            title="Selected device"
            action={selected ? <span className={statusInfo(selected).cls}>{statusInfo(selected).label}</span> : null}
          >
            {selected ? (
              <div className="space-y-4">
                <div>
                  <p className="font-display text-lg font-semibold text-white">{selected.name}</p>
                  <p className="text-xs text-slate-400">
                    {selected.publicId}
                    {selected.model ? ` · ${selected.model}` : ""}
                    {selected.os ? ` · ${selected.os}` : ""}
                  </p>
                </div>
                <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-sm sm:grid-cols-3">
                  <div>
                    <dt className="text-[11px] text-slate-500">Coordinates</dt>
                    <dd className="font-medium text-slate-100">{fmtCoord(selected.lat, selected.lng)}</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-slate-500">Accuracy</dt>
                    <dd className="font-medium text-slate-100">{selected.accuracy ? `±${Math.round(selected.accuracy)} m` : "—"}</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-slate-500">Last fix</dt>
                    <dd className="font-medium text-slate-100">
                      {selected.locationAt ? `${fmtTime(selected.locationAt)} (${timeAgo(selected.locationAt)})` : "No fix yet"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-slate-500">Speed</dt>
                    <dd className="font-medium text-slate-100">{fmtSpeed(selected.speedKmh)}</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-slate-500">Network</dt>
                    <dd className="font-medium text-slate-100">
                      <span className="inline-flex items-center gap-1.5">
                        <Activity size={13} className="text-cyan-300" />
                        {netLabel}
                      </span>
                      {netDetail ? <span className="block text-[11px] font-normal text-slate-500">{netDetail}</span> : null}
                      {selected.networkName ? <span className="block text-[11px] font-normal text-slate-500">{selected.networkName}</span> : null}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-slate-500">Wi-Fi signal</dt>
                    <dd className="font-medium text-slate-100">
                      {selected.wifiDbm !== null && selected.wifiDbm !== undefined
                        ? `${selected.wifiDbm} dBm · ${signal.label}`
                        : "Not reported"}
                    </dd>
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
              <p className="text-sm text-slate-400">Select a device on the map to see its details.</p>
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
              <p className="text-sm text-slate-400">
                No activity yet. Events show here when devices connect, move or receive commands.
              </p>
            ) : (
              <ul className="space-y-2.5">
                {activity.map((a) => (
                  <li key={a.id} className="flex items-start gap-2.5 text-sm">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-cyan-300/80" />
                    <div className="min-w-0">
                      <p className="leading-snug text-slate-200">{a.message}</p>
                      <p className="text-[11px] text-slate-500">{timeAgo(a.createdAt)}</p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      ) : null}
    </>
  );
}
