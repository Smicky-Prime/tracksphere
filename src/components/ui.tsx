// Small shared UI building blocks.
import type { ComponentType, ReactNode } from "react";
import { ChevronDown, MapPin } from "lucide-react";
import type { Device } from "../lib/api";

export function Spinner({ label }: { label?: string }) {
  return (
    <div className="flex items-center gap-3 text-sm muted">
      <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-cyan-300/70 border-t-transparent" />
      {label ? <span>{label}</span> : null}
    </div>
  );
}

export function FullScreenLoader({ label = "Loading…" }: { label?: string }) {
  return (
    <div className="grid min-h-screen place-items-center">
      <Spinner label={label} />
    </div>
  );
}

export function ErrorNote({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
      <span>{message}</span>
      {onRetry ? (
        <button type="button" className="btn btn-sm" onClick={onRetry}>
          Try again
        </button>
      ) : null}
    </div>
  );
}

export function Card({
  title,
  action,
  children,
  className = "",
  bodyClass = "",
}: {
  title?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClass?: string;
}) {
  const hasHeader = Boolean(title || action);
  return (
    <section className={`card ${className}`}>
      {hasHeader ? (
        <div className="flex items-center justify-between gap-3 border-b border-white/[0.06] px-5 py-3.5">
          {typeof title === "string" ? <h2 className="font-display text-[15px] font-semibold text-white">{title}</h2> : title}
          {action}
        </div>
      ) : null}
      <div className={`p-4 sm:p-5 ${bodyClass}`}>{children}</div>
    </section>
  );
}

export function PageHeader({
  title,
  subtitle,
  actions,
  eyebrow = "YOUR ACCOUNT",
}: {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  eyebrow?: string | null;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {eyebrow ? (
          <p className="mb-2 text-[10.5px] font-semibold uppercase tracking-[0.18em] text-slate-400/80">{eyebrow}</p>
        ) : null}
        <h1 className="font-display text-[30px] font-semibold leading-tight tracking-tight text-white sm:text-[34px]">{title}</h1>
        {subtitle ? <p className="mt-2 max-w-3xl text-sm leading-relaxed text-slate-400">{subtitle}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2.5">{actions}</div> : null}
    </div>
  );
}

export function Stat({ label, value, hint, icon }: { label: string; value: ReactNode; hint?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="card p-4 sm:p-[18px]">
      <div className="flex items-center gap-2">
        {icon ? <span className="text-cyan-300/90">{icon}</span> : null}
        <span className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-slate-400">{label}</span>
      </div>
      <div className="mt-3 font-display text-[27px] font-bold leading-none text-white sm:text-[30px]">{value}</div>
      {hint ? <div className="mt-2 text-xs text-slate-500">{hint}</div> : null}
    </div>
  );
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed border-white/10 px-4 py-8 text-center">
      <p className="font-medium text-slate-200">{title}</p>
      {children ? <div className="mt-1 text-sm muted">{children}</div> : null}
    </div>
  );
}

export function DeviceSelect({
  devices,
  value,
  onChange,
  className = "",
  icon: Icon = MapPin,
}: {
  devices: Device[];
  value: string | null;
  onChange: (id: string) => void;
  className?: string;
  icon?: ComponentType<{ size?: number | string; className?: string }>;
}) {
  if (!devices.length) return null;
  return (
    <div className={`relative inline-flex min-w-0 items-center ${className}`}>
      <Icon size={15} className="pointer-events-none absolute left-3.5 text-slate-400" />
      <select
        aria-label="Select device"
        value={value ?? devices[0]?.id ?? ""}
        onChange={(e) => onChange(e.target.value)}
        className="h-[42px] w-full max-w-[280px] cursor-pointer appearance-none truncate rounded-xl border border-white/10 bg-[#081120]/90 pl-10 pr-9 text-sm font-medium text-slate-100 outline-none transition focus:border-cyan-400/50"
      >
        {devices.map((d) => (
          <option key={d.id} value={d.id}>
            {d.name}
          </option>
        ))}
      </select>
      <ChevronDown size={15} className="pointer-events-none absolute right-3 text-slate-400" />
    </div>
  );
}

export function DeviceTabs({
  devices,
  value,
  onChange,
  className = "",
}: {
  devices: Device[];
  value: string | null;
  onChange: (id: string) => void;
  className?: string;
}) {
  if (!devices.length) return null;
  return (
    <div className={`ts-scroll flex gap-2 overflow-x-auto pb-1 ${className}`}>
      {devices.map((d) => {
        const active = d.id === value;
        return (
          <button
            key={d.id}
            type="button"
            onClick={() => onChange(d.id)}
            className={`btn btn-chip shrink-0 ${active ? "border-cyan-400/50 bg-cyan-400/15 text-cyan-100" : ""}`}
          >
            <span className={`inline-block h-2 w-2 rounded-full ${d.status === "active" ? "bg-emerald-400" : d.status === "paused" ? "bg-amber-400" : "bg-slate-500"}`} />
            {d.name}
          </button>
        );
      })}
    </div>
  );
}

export function SignalBars({ bars }: { bars: number }) {
  return (
    <span className="inline-flex items-end gap-0.5" aria-hidden="true">
      {[1, 2, 3, 4].map((n) => (
        <span
          key={n}
          className={`w-1 rounded-sm ${n <= bars ? "bg-cyan-300" : "bg-slate-600/60"}`}
          style={{ height: `${4 + n * 3}px` }}
        />
      ))}
    </span>
  );
}
