// App shell: sidebar on desktop, bottom tab bar on mobile.
import { NavLink, Outlet, useNavigate } from "react-router-dom";
import {
  Clock,
  LayoutDashboard,
  LogOut,
  Map as MapIcon,
  MapPin,
  Settings as SettingsIcon,
  Shield,
  Smartphone,
  Wifi,
} from "lucide-react";
import { useAuth, useLive } from "../state/Auth";
import { initials } from "../lib/util";

type Item = { to: string; label: string; icon: typeof MapIcon; end?: boolean };

const MAIN_ITEMS: Item[] = [
  { to: "/", label: "Overview", icon: LayoutDashboard, end: true },
  { to: "/live", label: "Live Location", icon: MapIcon },
  { to: "/devices", label: "Devices", icon: Smartphone },
  { to: "/wifi", label: "Wi-Fi Monitor", icon: Wifi },
  { to: "/history", label: "History", icon: Clock },
  { to: "/settings", label: "Settings", icon: SettingsIcon },
];

export default function Shell() {
  const { user, logout } = useAuth();
  const { live } = useLive();
  const navigate = useNavigate();
  if (!user) return null;

  const items: Item[] = [...MAIN_ITEMS];
  if (user.isAdmin) items.push({ to: "/admin", label: "Admin", icon: Shield });

  const handleLogout = async () => {
    await logout();
    navigate("/", { replace: true });
  };

  const avatar = user.avatarUrl ? (
    <img
      src={user.avatarUrl}
      alt=""
      referrerPolicy="no-referrer"
      className="h-9 w-9 rounded-full border border-white/15 object-cover"
    />
  ) : (
    <span className="grid h-9 w-9 place-items-center rounded-full bg-gradient-to-br from-cyan-400 to-blue-600 text-xs font-bold text-slate-950">
      {initials(user.name)}
    </span>
  );

  return (
    <div className="min-h-screen">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-white/5 bg-[#060b15]/85 p-4 backdrop-blur-xl lg:flex">
        <NavLink to="/" className="mb-6 flex items-center gap-2.5 px-2 py-1">
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-cyan-400 to-blue-600 text-slate-950 shadow-lg shadow-cyan-500/20">
            <MapPin size={18} />
          </span>
          <span>
            <span className="font-display block text-lg font-semibold leading-none text-white">TrackSphere</span>
            <span className="mt-1 block text-[11px] font-medium uppercase tracking-widest text-slate-500">Device locator</span>
          </span>
        </NavLink>

        <nav className="flex flex-1 flex-col gap-1">
          {items.map((item) => (
            <NavLink key={item.to} to={item.to} end={item.end} className={({ isActive }) => `nav-link ${isActive ? "active" : ""}`}>
              <item.icon size={18} />
              {item.label}
              {item.to === "/" ? (
                <span className={`ml-auto h-2 w-2 rounded-full ${live ? "bg-emerald-400" : "bg-slate-600"}`} title={live ? "Live updates connected" : "Live updates offline"} />
              ) : null}
            </NavLink>
          ))}
        </nav>

        <div className="mt-4 rounded-2xl border border-white/8 bg-white/[0.03] p-3">
          <div className="flex items-center gap-2.5">
            {avatar}
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-slate-100">{user.name}</p>
              <p className="truncate text-xs muted">{user.email}</p>
            </div>
          </div>
          <div className="mt-3 flex items-center gap-2">
            <span className={`live-dot ${live ? "" : "off"}`} />
            <span className="text-[11px] muted">{live ? "Live updates on" : "Connecting…"}</span>
            <button type="button" onClick={handleLogout} className="btn btn-sm btn-ghost ml-auto" title="Sign out">
              <LogOut size={14} /> Sign out
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile top bar */}
      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-white/5 bg-[#04060c]/85 px-4 py-3 backdrop-blur-xl lg:hidden">
        <NavLink to="/" className="flex items-center gap-2">
          <span className="grid h-8 w-8 place-items-center rounded-lg bg-gradient-to-br from-cyan-400 to-blue-600 text-slate-950">
            <MapPin size={16} />
          </span>
          <span className="font-display text-base font-semibold text-white">TrackSphere</span>
        </NavLink>
        <div className="flex items-center gap-2">
          <span className={`live-dot ${live ? "" : "off"}`} />
          {avatar}
        </div>
      </header>

      <div className="lg:pl-64">
        <main className="mx-auto max-w-[1500px] px-4 pb-28 pt-5 sm:px-6 lg:px-8 lg:pb-10 lg:pt-7">
          <Outlet />
        </main>
      </div>

      {/* Mobile bottom navigation */}
      <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-white/8 bg-[#060b15]/95 backdrop-blur-xl lg:hidden">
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
