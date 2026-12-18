// Wi-Fi Monitor: current radio summary, signal history table and nearby networks.
import { useCallback, useEffect, useMemo, useState } from "react";
import { Activity, Gauge, Lock, Radio, Wifi } from "lucide-react";
import { Link } from "react-router-dom";
import { Card, DeviceSelect, EmptyState, ErrorNote, PageHeader, Spinner, Stat } from "../components/ui";
import { api, ApiError, type Device, type NearbyNetwork, type WifiPoint } from "../lib/api";
import { normalizeNetworkLabel } from "../lib/network";
import { fmtTime, signalLabel } from "../lib/util";
import { useLive } from "../state/Auth";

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
  const rows = useMemo(() => [...points].reverse(), [points]);

  if (loading) {
    return (
      <div className="py-20">
        <Spinner label="Loading Wi-Fi data…" />
      </div>
    );
  }

  return (
    <>
      <PageHeader
        title="Wi-Fi monitor"
        subtitle="Signal strength, band and link quality reported by the device's browser — no scans, no wardriving."
        actions={selected ? <DeviceSelect devices={devices} value={selectedId} onChange={setSelectedId} icon={Wifi} /> : null}
      />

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
      ) : selected ? (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat
              label="SSID"
              value={
                <span className="block break-words text-[20px] leading-tight sm:text-[24px]">{selected.wifiSsid || "—"}</span>
              }
              icon={<Wifi size={15} />}
            />
            <Stat
              label="Signal"
              value={
                <span className="text-[22px] sm:text-[26px]">
                  {selected.wifiDbm !== null && selected.wifiDbm !== undefined ? `${selected.wifiDbm} dBm` : "—"}
                </span>
              }
              icon={<Radio size={15} />}
            />
            <Stat
              label="Quality"
              value={
                <span className="text-[22px] sm:text-[26px]">
                  {selected.wifiQuality !== null && selected.wifiQuality !== undefined
                    ? `${Math.round(selected.wifiQuality)}%`
                    : "—"}
                </span>
              }
              icon={<Gauge size={15} />}
            />
            <Stat
              label="Band"
              value={<span className="text-[22px] sm:text-[26px]">{selected.wifiBand || "—"}</span>}
              icon={<Activity size={15} />}
            />
          </div>

          <Card
            className="mb-4"
            title="Current network"
            action={
              <span className="rounded-full border border-cyan-400/25 bg-cyan-500/10 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-cyan-200">
                {normalizeNetworkLabel(selected.connectionType)}
              </span>
            }
          >
            <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3 lg:grid-cols-5">
              <div>
                <p className="text-[11px] muted">Network type</p>
                <p className="mt-0.5 font-display text-xl font-semibold text-white">{normalizeNetworkLabel(selected.connectionType)}</p>
              </div>
              <div>
                <p className="text-[11px] muted">Data speed</p>
                <p className="mt-0.5 font-medium text-slate-100">
                  {selected.networkDownlink !== null && selected.networkDownlink !== undefined ? `${selected.networkDownlink} Mbps` : "—"}
                </p>
              </div>
              <div>
                <p className="text-[11px] muted">Latency</p>
                <p className="mt-0.5 font-medium text-slate-100">
                  {selected.networkRtt !== null && selected.networkRtt !== undefined ? `${Math.round(selected.networkRtt)} ms` : "—"}
                </p>
              </div>
              <div>
                <p className="text-[11px] muted">Data saver</p>
                <p className="mt-0.5 font-medium text-slate-100">
                  {selected.networkSaveData === null || selected.networkSaveData === undefined ? "—" : selected.networkSaveData ? "On" : "Off"}
                </p>
              </div>
              <div>
                <p className="text-[11px] muted">Network name</p>
                <p className="mt-0.5 font-medium text-slate-100">
                  {selected.networkName || "—"}
                </p>
              </div>
            </div>
            <p className="mt-3 text-[11px] muted">
              Type shows the network the phone uses: 5G, 4G, 3G, 2G, Wi-Fi or Ethernet. A browser shows 5G only when the phone reports it. Many 5G phones report 4G.
            </p>
          </Card>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card title="Signal history" bodyClass="p-0">
              <div className="ts-scroll overflow-x-auto">
                <table className="w-full min-w-[320px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-white/[0.06] text-[10.5px] uppercase tracking-[0.14em] text-slate-500">
                      <th className="px-5 py-3 font-semibold">Time</th>
                      <th className="px-5 py-3 font-semibold">dBm</th>
                      <th className="px-5 py-3 font-semibold">Quality</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.length === 0 ? (
                      <tr>
                        <td colSpan={3} className="px-5 py-12 text-center text-sm text-slate-400">
                          Nothing reported yet.
                        </td>
                      </tr>
                    ) : (
                      rows.map((p, i) => (
                        <tr key={`${p.createdAt}-${i}`} className="border-b border-white/[0.04] last:border-0">
                          <td className="whitespace-nowrap px-5 py-3.5 text-slate-300">{fmtTime(p.createdAt)}</td>
                          <td className="whitespace-nowrap px-5 py-3.5 text-slate-100">
                            {p.dbm !== null && p.dbm !== undefined ? `${p.dbm} dBm` : "—"}
                          </td>
                          <td className="whitespace-nowrap px-5 py-3.5 text-slate-300">
                            {p.quality !== null && p.quality !== undefined ? `${Math.round(p.quality)}%` : "—"}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </Card>

            <Card
              title="Nearby networks"
              action={
                <span className="rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  opt-in
                </span>
              }
            >
              {nearby.length === 0 ? (
                <p className="text-sm leading-relaxed text-slate-400">
                  None reported. Mobile browsers don't expose Wi-Fi scans, so nearby networks stay empty.
                </p>
              ) : (
                <ul className="ts-scroll max-h-[320px] space-y-2 overflow-auto pr-1">
                  {nearby.map((n, i) => {
                    const s = signalLabel(n.dbm);
                    return (
                      <li
                        key={`${n.ssid}-${i}`}
                        className="flex items-center justify-between gap-3 rounded-xl border border-white/8 bg-white/[0.02] px-3 py-2"
                      >
                        <div className="min-w-0">
                          <p className="flex items-center gap-1.5 truncate text-sm font-medium text-slate-100">
                            {n.secured ? <Lock size={12} className="text-slate-400" /> : null}
                            {n.ssid}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            {n.band || "Band unknown"} ·{" "}
                            {n.dbm !== null && n.dbm !== undefined ? `${n.dbm} dBm · ${s.label}` : "signal unknown"}
                          </p>
                        </div>
                      </li>
                    );
                  })}
                </ul>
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
  );
}
