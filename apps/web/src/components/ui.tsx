"use client";

import clsx from "clsx";
import Link from "next/link";
import Dialog from "@mui/material/Dialog";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import IconButton from "@mui/material/IconButton";
import { ArrowLeft, ArrowUpRight, Loader2, X, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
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
    <div className="mb-3.5 flex flex-col gap-2 sm:mb-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {backHref && (
          <Link
            href={backHref}
            className="mb-1 inline-flex items-center gap-1 text-xs font-semibold text-navy-500 transition hover:text-navy-900"
          >
            <ArrowLeft size={13} /> {backLabel}
          </Link>
        )}
        <h1 className="truncate text-lg font-bold tracking-tight text-navy-900 sm:text-xl">{title}</h1>
        {subtitle && <p className="mt-0.5 text-xs text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-1.5">{actions}</div>}
    </div>
  );
}

export type StatTone = "default" | "navy" | "gold" | "success" | "warning" | "danger";

const STAT_ICON_STYLE: Record<StatTone, string> = {
  default: "bg-navy-50 text-navy-700 ring-navy-100/80",
  navy: "bg-navy-800 text-gold-300 ring-navy-700/20",
  gold: "bg-gold-100 text-gold-700 ring-gold-300/70",
  success: "bg-emerald-50 text-emerald-700 ring-emerald-200/80",
  warning: "bg-amber-50 text-amber-700 ring-amber-200/80",
  danger: "bg-rose-50 text-rose-700 ring-rose-200/80",
};

const STAT_ACCENT_BAR: Record<StatTone, string> = {
  default: "bg-navy-500/40",
  navy: "bg-navy-700",
  gold: "bg-gold-500",
  success: "bg-emerald-500",
  warning: "bg-amber-500",
  danger: "bg-rose-500",
};

const STAT_VALUE_STYLE: Record<StatTone, string> = {
  default: "text-navy-900",
  navy: "text-navy-900",
  gold: "text-navy-900",
  success: "text-emerald-800",
  warning: "text-amber-800",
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
        "group relative flex h-full flex-col justify-between overflow-hidden rounded-[10px] border px-4 py-3.5 shadow-[0_1px_2px_rgba(12,35,68,0.04),0_4px_14px_rgba(12,35,68,0.03)] transition-all duration-150",
        tone === "gold"
          ? "border-cream-border bg-gradient-to-br from-[#fffdf7] to-cream"
          : "border-[#e3e8f0] bg-white",
        href &&
          "hover:-translate-y-0.5 hover:border-navy-100 hover:shadow-[0_10px_24px_rgba(12,35,68,0.08)]",
      )}
    >
      <span
        aria-hidden
        className={clsx("absolute inset-y-0 left-0 w-[3px]", STAT_ACCENT_BAR[tone])}
      />
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-1 text-[11px] font-bold uppercase tracking-[0.06em] text-muted">
            <span className="truncate">{l}</span>
            {href && (
              <ArrowUpRight
                size={13}
                className="shrink-0 text-navy-500/0 transition-all duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-gold-600"
              />
            )}
          </div>
          <div
            className={clsx(
              "mt-1.5 text-2xl font-bold leading-none tracking-tight tabular-nums sm:text-[26px]",
              STAT_VALUE_STYLE[tone],
            )}
          >
            {value}
          </div>
        </div>
        {Icon && (
          <div
            className={clsx(
              "flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] ring-1 ring-inset transition-transform duration-150 group-hover:scale-105",
              STAT_ICON_STYLE[tone],
            )}
          >
            <Icon size={17} strokeWidth={2} />
          </div>
        )}
      </div>
      {hint && (
        <div className="mt-2.5 flex items-center gap-1.5 border-t border-[#edf0f5]/80 pt-2 text-[11.5px] font-medium text-muted">
          <span className="truncate">{hint}</span>
        </div>
      )}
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

export function SkeletonCards({ count = 6 }: { count?: number }) {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="rounded-[10px] border border-[#e3e8f0] bg-white px-4 py-3.5 shadow-[0_1px_2px_rgba(12,35,68,0.04)]">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-2">
              <div className="skeleton h-3 w-24" />
              <div className="skeleton h-7 w-16" />
            </div>
            <div className="skeleton h-9 w-9 rounded-[8px]" />
          </div>
          <div className="mt-3 border-t border-[#edf0f5] pt-2">
            <div className="skeleton h-3 w-32" />
          </div>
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
    <label className="block min-w-0 max-w-full">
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
  return (
    <Dialog
      open={open}
      onClose={onClose}
      fullWidth
      maxWidth={wide ? "md" : "sm"}
      scroll="paper"
      slotProps={{
        paper: {
          sx: {
            borderRadius: { xs: "20px", sm: "20px" },
            m: { xs: 1.5, sm: 3 },
            width: { xs: "calc(100% - 24px)", sm: "100%" },
          },
        },
      }}
    >
      <DialogTitle
        sx={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 2,
          fontWeight: 700,
          fontSize: "1.1rem",
          color: "#0c2344",
          borderBottom: "1px solid #edf0f5",
          py: 2,
          px: 3,
        }}
      >
        <span className="truncate">{title}</span>
        <IconButton size="small" onClick={onClose} aria-label="Close">
          <X size={18} />
        </IconButton>
      </DialogTitle>
      <DialogContent sx={{ p: { xs: 2, sm: 3 }, pt: { xs: "16px !important", sm: "20px !important" } }}>
        {children}
      </DialogContent>
    </Dialog>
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
