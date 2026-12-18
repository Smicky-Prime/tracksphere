// Small shared UI building blocks.
import type { ReactNode } from "react";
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
  return (
    <section className={`card ${className}`}>
      {title || action ? (
        <div className="flex items-center justify-between gap-3 border-b border-white/5 px-4 py-3 sm:px-5">
          {typeof title === "string" ? <h2 className="card-title">{title}</h2> : title}
          {action}
        </div>
      ) : null}
      <div className={`p-4 sm:p-5 ${bodyClass}`}>{children}</div>
    </section>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="font-display text-2xl font-semibold text-white sm:text-3xl">{title}</h1>
        {subtitle ? <p className="mt-1 max-w-2xl text-sm muted">{subtitle}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function Stat({ label, value, hint, icon }: { label: string; value: ReactNode; hint?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="card p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="card-title">{label}</span>
        {icon ? <span className="text-cyan-300/80">{icon}</span> : null}
      </div>
      <div className="mt-2 font-display text-2xl font-semibold text-white">{value}</div>
      {hint ? <div className="mt-1 text-xs muted">{hint}</div> : null}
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
