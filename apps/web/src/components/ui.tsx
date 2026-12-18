"use client";

import clsx from "clsx";
import Link from "next/link";
import { ArrowLeft, Loader2, X, type LucideIcon } from "lucide-react";
import { useEffect, type ReactNode } from "react";
import { label } from "@/lib/format";

const STATUS_COLORS: Record<string, { badge: string; dot: string }> = {
  SCHEDULED: { badge: "bg-navy-50 text-navy-700 ring-navy-100/80", dot: "bg-navy-500" },
  CONFIRMED: { badge: "bg-blue-50 text-blue-700 ring-blue-200/80", dot: "bg-blue-500" },
  CHECKED_IN: { badge: "bg-amber-50 text-amber-700 ring-amber-200/80", dot: "bg-amber-500" },
  IN_PROGRESS: { badge: "bg-gold-100 text-gold-700 ring-gold-300/70", dot: "bg-gold-500" },
  COMPLETED: { badge: "bg-emerald-50 text-emerald-700 ring-emerald-200/80", dot: "bg-emerald-500" },
  CANCELLED: { badge: "bg-rose-50 text-rose-700 ring-rose-200/80", dot: "bg-rose-500" },
  NO_SHOW: { badge: "bg-rose-50 text-rose-700 ring-rose-200/80", dot: "bg-rose-500" },
  RESCHEDULED: { badge: "bg-slate-100 text-slate-600 ring-slate-200/80", dot: "bg-slate-400" },
  ACTIVE: { badge: "bg-emerald-50 text-emerald-700 ring-emerald-200/80", dot: "bg-emerald-500" },
  DRAFT: { badge: "bg-slate-100 text-slate-600 ring-slate-200/80", dot: "bg-slate-400" },
  EXHAUSTED: { badge: "bg-slate-100 text-slate-600 ring-slate-200/80", dot: "bg-slate-400" },
  EXPIRED: { badge: "bg-rose-50 text-rose-700 ring-rose-200/80", dot: "bg-rose-500" },
  ISSUED: { badge: "bg-amber-50 text-amber-700 ring-amber-200/80", dot: "bg-amber-500" },
  PARTIALLY_PAID: { badge: "bg-gold-100 text-gold-700 ring-gold-300/70", dot: "bg-gold-500" },
  PAID: { badge: "bg-emerald-50 text-emerald-700 ring-emerald-200/80", dot: "bg-emerald-500" },
  REFUNDED: { badge: "bg-slate-100 text-slate-600 ring-slate-200/80", dot: "bg-slate-400" },
  AVAILABLE: { badge: "bg-emerald-50 text-emerald-700 ring-emerald-200/80", dot: "bg-emerald-500" },
  BOOKED: { badge: "bg-navy-50 text-navy-700 ring-navy-100/80", dot: "bg-navy-500" },
  BLOCKED: { badge: "bg-slate-100 text-slate-500 ring-slate-200/80", dot: "bg-slate-400" },
  MISSED: { badge: "bg-rose-50 text-rose-700 ring-rose-200/80", dot: "bg-rose-500" },
  SUCCESS: { badge: "bg-emerald-50 text-emerald-700 ring-emerald-200/80", dot: "bg-emerald-500" },
  PENDING: { badge: "bg-amber-50 text-amber-700 ring-amber-200/80", dot: "bg-amber-500" },
  FAILED: { badge: "bg-rose-50 text-rose-700 ring-rose-200/80", dot: "bg-rose-500" },
  // Attendance & leave
  PRESENT: { badge: "bg-emerald-50 text-emerald-700 ring-emerald-200/80", dot: "bg-emerald-500" },
  LATE: { badge: "bg-amber-50 text-amber-700 ring-amber-200/80", dot: "bg-amber-500" },
  ABSENT: { badge: "bg-rose-50 text-rose-700 ring-rose-200/80", dot: "bg-rose-500" },
  ON_LEAVE: { badge: "bg-sky-50 text-sky-700 ring-sky-200/80", dot: "bg-sky-500" },
  OFF: { badge: "bg-slate-100 text-slate-600 ring-slate-200/80", dot: "bg-slate-400" },
  NOT_YET: { badge: "bg-navy-50 text-navy-600 ring-navy-100/80", dot: "bg-navy-400" },
  NOT_MARKED: { badge: "bg-amber-50 text-amber-700 ring-amber-200/80", dot: "bg-amber-500" },
  UPCOMING: { badge: "bg-navy-50 text-navy-600 ring-navy-100/80", dot: "bg-navy-500" },
  APPROVED: { badge: "bg-emerald-50 text-emerald-700 ring-emerald-200/80", dot: "bg-emerald-500" },
  REJECTED: { badge: "bg-rose-50 text-rose-700 ring-rose-200/80", dot: "bg-rose-500" },
  // Patient types & categories
  NEW: { badge: "bg-emerald-50 text-emerald-700 ring-emerald-200/80", dot: "bg-emerald-500" },
  REGULAR: { badge: "bg-navy-50 text-navy-700 ring-navy-100/80", dot: "bg-navy-600" },
  OCCASIONAL: { badge: "bg-gold-100 text-gold-700 ring-gold-300/70", dot: "bg-gold-500" },
  WALK_IN: { badge: "bg-orange-50 text-orange-700 ring-orange-200/80", dot: "bg-orange-500" },
  INITIAL_CONSULTATION: { badge: "bg-blue-50 text-blue-700 ring-blue-200/80", dot: "bg-blue-500" },
  FOLLOW_UP_CONSULTATION: { badge: "bg-indigo-50 text-indigo-700 ring-indigo-200/80", dot: "bg-indigo-500" },
  THERAPY_SESSION: { badge: "bg-gold-100 text-gold-700 ring-gold-300/70", dot: "bg-gold-500" },
  HOME_VISIT: { badge: "bg-emerald-50 text-emerald-700 ring-emerald-200/80", dot: "bg-emerald-500" },
};

export function StatusBadge({ status, text, dot = true }: { status: string; text?: string; dot?: boolean }) {
  const c = STATUS_COLORS[status] ?? { badge: "bg-slate-100 text-slate-600 ring-slate-200/80", dot: "bg-slate-400" };
  return (
    <span className={clsx("badge ring-1 ring-inset", c.badge)}>
      {dot && <span className={clsx("h-1.5 w-1.5 shrink-0 rounded-full", c.dot)} />}
      {text ?? label(status)}
    </span>
  );
}

export function PageHeader({
  title,
  subtitle,
  actions,
  backHref,
  backLabel = "Back",
}: {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  backHref?: string;
  backLabel?: string;
}) {
  return (
    <div className="mb-5 flex flex-col gap-3 sm:mb-6 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {backHref && (
          <Link
            href={backHref}
            className="mb-1.5 inline-flex items-center gap-1 text-xs font-semibold text-navy-500 transition hover:text-navy-900"
          >
            <ArrowLeft size={13} /> {backLabel}
          </Link>
        )}
        <h1 className="truncate text-xl font-bold tracking-tight text-navy-900 sm:text-2xl">{title}</h1>
        {subtitle && <p className="mt-0.5 text-xs text-muted sm:text-sm">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export type StatTone = "default" | "navy" | "gold" | "success" | "warning" | "danger";

const STAT_ICON_STYLE: Record<StatTone, string> = {
  default: "bg-navy-50 text-navy-700",
  navy: "bg-navy-700 text-gold-300",
  gold: "bg-gold-100 text-gold-700",
  success: "bg-emerald-50 text-emerald-700",
  warning: "bg-amber-50 text-amber-700",
  danger: "bg-rose-50 text-rose-700",
};

const STAT_VALUE_STYLE: Record<StatTone, string> = {
  default: "text-navy-900",
  navy: "text-navy-800",
  gold: "text-gold-700",
  success: "text-emerald-700",
  warning: "text-amber-700",
  danger: "text-rose-700",
};

export function Stat({
  label: l,
  value,
  hint,
  icon: Icon,
  tone = "default",
  href,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  icon?: LucideIcon;
  tone?: StatTone;
  href?: string;
}) {
  const inner = (
    <div
      className={clsx(
        "card flex h-full flex-col justify-between transition duration-150",
        tone === "gold" && "border-cream-border bg-cream",
        href && "hover:-translate-y-0.5 hover:border-gold-300 hover:shadow-[0_8px_24px_rgba(12,35,68,0.08)]",
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="text-[11px] font-bold uppercase tracking-wider text-muted">{l}</div>
        {Icon && (
          <div className={clsx("flex h-8 w-8 shrink-0 items-center justify-center rounded-xl", STAT_ICON_STYLE[tone])}>
            <Icon size={16} />
          </div>
        )}
      </div>
      <div className={clsx("mt-2 text-2xl font-bold tracking-tight sm:text-[26px]", STAT_VALUE_STYLE[tone])}>{value}</div>
      {hint && <div className="mt-1 text-xs text-muted">{hint}</div>}
    </div>
  );
  return href ? (
    <Link href={href} className="block h-full focus:outline-none">
      {inner}
    </Link>
  ) : (
    inner
  );
}

export function Tabs<T extends string>({
  value,
  onChange,
  options,
  className,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string; count?: number; icon?: LucideIcon }[];
  className?: string;
}) {
  return (
    <div
      role="tablist"
      className={clsx(
        "flex items-center gap-1 overflow-x-auto rounded-2xl border border-[#e3e8f0] bg-white p-1 shadow-[0_2px_10px_rgba(12,35,68,0.04)]",
        className,
      )}
    >
      {options.map((opt) => {
        const active = value === opt.value;
        const Icon = opt.icon;
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(opt.value)}
            className={clsx(
              "inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold whitespace-nowrap transition sm:text-sm",
              active ? "bg-navy-800 text-white shadow-sm" : "text-navy-700 hover:bg-navy-50",
            )}
          >
            {Icon && <Icon size={15} className={active ? "text-gold-300" : "text-navy-500"} />}
            <span>{opt.label}</span>
            {opt.count !== undefined && opt.count > 0 && (
              <span
                className={clsx(
                  "rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none",
                  active ? "bg-gold-500 text-navy-950" : "bg-amber-100 text-amber-800",
                )}
              >
                {opt.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export function Avatar({ name, color, size = "md" }: { name: string; color?: string | null; size?: "sm" | "md" | "lg" }) {
  const clean = name.replace(/^(Dr\.?|Dr\s+)/i, "").trim();
  const initials = clean
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
  const sz = size === "sm" ? "h-8 w-8 text-xs" : size === "lg" ? "h-12 w-12 text-base" : "h-10 w-10 text-sm";
  return (
    <div
      className={clsx("flex shrink-0 items-center justify-center rounded-full font-bold text-white shadow-sm", sz)}
      style={{ background: color ?? "var(--color-navy-700)" }}
      aria-hidden
    >
      {initials || "MH"}
    </div>
  );
}

export function ProgressBar({ percent, color }: { percent: number; color?: string | null }) {
  const clamped = Math.max(0, Math.min(100, percent));
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-navy-50">
      <div
        className="h-full rounded-full transition-all duration-300"
        style={{ width: `${clamped}%`, background: color ?? "var(--color-gold-500)" }}
      />
    </div>
  );
}

export function Bars({ rows }: { rows: { label: string; value: number; display?: string; color?: string | null }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (!rows.length) return <Empty>No data for this period.</Empty>;
  return (
    <div className="space-y-3">
      {rows.map((r) => (
        <div key={r.label}>
          <div className="mb-1 flex items-center justify-between gap-2 text-xs">
            <span className="truncate font-medium text-navy-900">{r.label}</span>
            <span className="shrink-0 font-bold text-navy-700">{r.display ?? r.value}</span>
          </div>
          <div className="h-2.5 overflow-hidden rounded-full bg-navy-50">
            <div
              className="h-full rounded-full transition-all duration-300"
              style={{ width: `${(r.value / max) * 100}%`, background: r.color ?? "var(--color-navy-700)" }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}

export function Spinner({ text }: { text?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 p-10 text-navy-500">
      <Loader2 className="animate-spin text-gold-500" size={24} />
      {text && <span className="text-xs font-medium">{text}</span>}
    </div>
  );
}

export function SkeletonCards({ count = 4 }: { count?: number }) {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="card space-y-3">
          <div className="skeleton h-3 w-24" />
          <div className="skeleton h-7 w-16" />
          <div className="skeleton h-3 w-32" />
        </div>
      ))}
    </div>
  );
}

export function ErrorText({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <p className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm font-medium text-rose-700">
      {error instanceof Error ? error.message : String(error)}
    </p>
  );
}

export function Empty({ children, icon: Icon, action }: { children: ReactNode; icon?: LucideIcon; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-4 py-10 text-center">
      {Icon && (
        <div className="mb-1 flex h-12 w-12 items-center justify-center rounded-2xl bg-navy-50 text-navy-500">
          <Icon size={22} />
        </div>
      )}
      <p className="max-w-sm text-sm text-muted">{children}</p>
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export function Field({ label: l, children, error, hint }: { label: string; children: ReactNode; error?: string | null; hint?: string }) {
  return (
    <label className="block">
      <span className="label">{l}</span>
      {children}
      {error ? (
        <span className="mt-1 block text-xs font-medium text-rose-600">{error}</span>
      ) : hint ? (
        <span className="mt-1 block text-xs text-muted">{hint}</span>
      ) : null}
    </label>
  );
}

export function Modal({
  open,
  onClose,
  title,
  children,
  wide,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center overflow-y-auto bg-navy-950/50 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className={clsx(
          "animate-fade-in w-full rounded-t-3xl border border-[#e3e8f0] bg-white p-5 shadow-2xl sm:my-8 sm:rounded-2xl sm:p-6",
          wide ? "sm:max-w-3xl" : "sm:max-w-lg",
        )}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between gap-3 border-b border-[#edf0f5] pb-3">
          <h2 className="text-lg font-bold text-navy-900">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-muted transition hover:bg-navy-50 hover:text-navy-900"
            aria-label="Close"
          >
            <X size={18} />
          </button>
        </div>
        <div className="max-h-[75vh] overflow-y-auto pr-0.5">{children}</div>
      </div>
    </div>
  );
}

/** "Are you sure?" dialog for destructive actions. */
export function ConfirmDelete({
  open,
  title,
  message,
  onCancel,
  onConfirm,
  busy,
  error,
}: {
  open: boolean;
  title: string;
  message: ReactNode;
  onCancel: () => void;
  onConfirm: () => void;
  busy?: boolean;
  error?: unknown;
}) {
  return (
    <Modal open={open} onClose={onCancel} title={title}>
      <div className="space-y-4 text-sm">
        <div className="text-navy-700">{message}</div>
        <ErrorText error={error} />
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button className="btn-ghost" onClick={onCancel}>Cancel</button>
          <button className="btn-danger" disabled={busy} onClick={onConfirm}>{busy ? "Deleting…" : "Delete"}</button>
        </div>
      </div>
    </Modal>
  );
}

export function Pager({ page, totalPages, onChange }: { page: number; totalPages: number; onChange: (p: number) => void }) {
  if (totalPages <= 1) return null;
  return (
    <div className="mt-4 flex items-center justify-between gap-2 border-t border-[#edf0f5] pt-3 text-xs sm:justify-end sm:text-sm">
      <button className="btn-ghost btn-sm" disabled={page <= 1} onClick={() => onChange(page - 1)}>Previous</button>
      <span className="font-medium text-muted">Page {page} of {totalPages}</span>
      <button className="btn-ghost btn-sm" disabled={page >= totalPages} onClick={() => onChange(page + 1)}>Next</button>
    </div>
  );
}
