// App shell: sidebar on desktop, top bar with breadcrumb, bottom tab bar on mobile.
import { useEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import {
  ChevronRight,
  Globe,
  History as HistoryIcon,
  LayoutGrid,
  LogOut,
  MapPin,
  Plus,
  Settings as SettingsIcon,
  Shield,
  ShieldCheck,
  Smartphone,
  Wifi,
} from "lucide-react";
import { useAuth, useLive } from "../state/Auth";
import { api, type Device } from "../lib/api";
import { initials } from "../lib/util";

type Item = { to: string; label: string; icon: typeof MapPin; end?: boolean };

const MAIN_ITEMS: Item[] = [
  { to: "/", label: "Overview", icon: LayoutGrid, end: true },
  { to: "/live", label: "Live Location", icon: MapPin },
  { to: "/devices", label: "Device Manager", icon: Smartphone },
  { to: "/wifi", label: "Wi-Fi Monitor", icon: Wifi },
  { to: "/history", label: "Location History", icon: HistoryIcon },
  { to: "/settings", label: "Settings", icon: SettingsIcon },
];

const LABELS: Record<string, string> = {
  "/": "Overview",
  "/live": "Live Location",
  "/devices": "Device Manager",
  "/wifi": "Wi-Fi Monitor",
  "/history": "Location History",
  "/settings": "Settings",
  "/admin": "Administration",
};

export default function Shell() {
  const { user, logout } = useAuth();
  const { live, tick } = useLive();
  const navigate = useNavigate();
  const location = useLocation();
  const [devices, setDevices] = useState<Device[]>([]);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    api<{ devices: Device[] }>("/devices")
      .then((data) => {
        if (!cancelled) setDevices(data.devices);
      })
      .catch(() => {
        // Keep the previous count if the request fails.
      });
    return () => {
      cancelled = true;
    };
  }, [user?.id, tick]);

  if (!user) return null;

  const items: Item[] = [...MAIN_ITEMS];
  if (user.isAdmin) items.push({ to: "/admin", label: "Administration", icon: Shield });

  const activeCount = devices.filter((d) => d.status === "active").length;
  const pageLabel = LABELS[location.pathname] || "Overview";

  const handleLogout = async () => {
    await logout();
    navigate("/", { replace: true });
  };

  const avatar = user.avatarUrl ? (
    <img
      src={user.avatarUrl}
      alt=""
      referrerPolicy="no-referrer"
      className="h-9 w-9 shrink-0 rounded-full border border-white/15 object-cover"
    />
  ) : (
    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-gradient-to-br from-blue-400 to-blue-600 text-[11px] font-bold text-white shadow-lg shadow-blue-500/20">
      {initials(user.name)}
    </span>
  );

  return (
    <div className="min-h-screen">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[252px] flex-col border-r border-white/[0.06] bg-[#050a13]/95 px-4 py-5 backdrop-blur-xl lg:flex">
        <Link to="/" className="mb-6 flex items-center gap-3 px-1.5 py-0.5">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-cyan-400/30 bg-cyan-500/10 text-cyan-300 shadow-[0_0_24px_rgba(34,211,238,0.18)]">
            <Globe size={20} />
          </span>
          <span className="min-w-0">
            <span className="font-display block text-[18px] font-bold leading-none tracking-tight text-white">TrackSphere</span>
            <span className="mt-1.5 block text-[8.5px] font-semibold uppercase tracking-[0.2em] text-cyan-400/80">
              Network Intelligence
            </span>
          </span>
        </Link>

        <div className="mb-2 flex items-center justify-between px-2">
          <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-500">Control Center</span>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10.5px] font-semibold ${
              activeCount > 0
                ? "border-emerald-400/20 bg-emerald-400/10 text-emerald-300"
                : "border-white/10 bg-white/[0.03] text-slate-400"
            }`}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${activeCount > 0 ? "bg-emerald-400" : "bg-slate-500"}`} />
            {activeCount} live
          </span>
        </div>

        <nav className="ts-scroll flex flex-1 flex-col gap-1 overflow-y-auto">
          {items.map((item) => (
            <NavLink key={item.to} to={item.to} end={item.end} className={({ isActive }) => `nav-link ${isActive ? "active" : ""}`}>
              <item.icon size={17} />
              <span className="truncate">{item.label}</span>
              {item.to === "/devices" ? (
                <span className="ml-auto rounded-md border border-cyan-400/20 bg-cyan-400/10 px-2 py-0.5 text-[10.5px] font-semibold text-cyan-200">
                  {devices.length}
                </span>
              ) : null}
              {item.to === "/admin" ? <ChevronRight size={14} className="ml-auto text-slate-500" /> : null}
            </NavLink>
          ))}
        </nav>

        <div className="mt-4 rounded-2xl border border-cyan-400/10 bg-[#07111f] p-4">
          <p className="flex items-center gap-2 text-[13px] font-semibold text-slate-100">
            <ShieldCheck size={15} className="shrink-0 text-cyan-300" />
            Permission-first tracking
          </p>
          <p className="mt-1.5 text-[11.5px] leading-relaxed text-slate-400">
            Devices only report telemetry after an on-device approval. Pause or revoke at any time.
          </p>
          <Link to="/settings" className="mt-3 inline-flex items-center gap-1 text-[12px] font-semibold text-cyan-300 hover:underline">
            Review privacy controls <ChevronRight size={13} />
          </Link>
        </div>

        <div className="mt-4 flex items-center gap-2.5 border-t border-white/[0.06] pt-4">
          {avatar}
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-slate-100">{user.name}</p>
            <p className="truncate text-[11px] text-slate-500">{user.email}</p>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-white/10 bg-white/[0.03] text-slate-400 transition hover:bg-white/10 hover:text-white"
            title="Sign out"
            aria-label="Sign out"
          >
            <LogOut size={15} />
          </button>
        </div>
      </aside>

      <div className="lg:pl-[252px]">
        {/* Top bar */}
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-white/[0.06] bg-[#040911]/85 px-4 backdrop-blur-xl sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-2.5">
            <Link to="/" className="flex items-center gap-2 lg:hidden">
              <span className="grid h-8 w-8 place-items-center rounded-full border border-cyan-400/30 bg-cyan-500/10 text-cyan-300">
                <Globe size={16} />
              </span>
              <span className="font-display text-sm font-bold text-white sm:hidden">TrackSphere</span>
            </Link>
            <nav className="hidden min-w-0 items-center gap-2 text-sm sm:flex">
              <span className="text-slate-500">Workspace</span>
              <ChevronRight size={14} className="shrink-0 text-slate-600" />
              <span className="truncate font-medium text-slate-100">{pageLabel}</span>
            </nav>
            <span className="truncate text-sm font-medium text-slate-100 sm:hidden">{pageLabel}</span>
          </div>

          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-[11px] font-semibold sm:px-3 ${
                live
                  ? "border-emerald-400/25 bg-emerald-400/10 text-emerald-300"
                  : "border-slate-600/30 bg-slate-500/10 text-slate-400"
              }`}
              title={live ? "Live updates connected" : "Live updates offline"}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${live ? "bg-emerald-400" : "bg-slate-500"}`} />
              {live ? "Realtime" : "Offline"}
            </span>

            <Link to="/connect" className="btn btn-sm hidden sm:inline-flex">
              <Plus size={15} /> Connect device
            </Link>
            <Link to="/connect" className="btn btn-sm px-2.5 sm:hidden" title="Connect device" aria-label="Connect device">
              <Plus size={15} />
            </Link>

            <Link to="/settings" aria-label="Account settings" className="rounded-full">
              {avatar}
            </Link>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1560px] px-4 pb-28 pt-6 sm:px-6 lg:px-9 lg:pb-10">
          <Outlet />
        </main>
      </div>

      {/* Mobile bottom navigation */}
      <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-white/[0.08] bg-[#060b15]/95 backdrop-blur-xl lg:hidden">
        <div className="ts-scroll flex items-stretch gap-0.5 overflow-x-auto px-1.5 py-1.5">
          {items.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                `flex min-w-[62px] flex-1 flex-col items-center gap-1 rounded-xl px-1.5 py-1.5 text-[10px] font-medium ${
                  isActive ? "bg-cyan-400/12 text-cyan-200" : "text-slate-400"
                }`
              }
            >
              <item.icon size={18} />
              <span className="whitespace-nowrap">{item.label.split(" ")[0]}</span>
            </NavLink>
          ))}
          <button
            type="button"
            onClick={handleLogout}
            className="flex min-w-[62px] flex-col items-center gap-1 rounded-xl px-1.5 py-1.5 text-[10px] font-medium text-slate-400"
          >
            <LogOut size={18} />
            <span>Sign out</span>
          </button>
        </div>
      </nav>
    </div>
  );
}
