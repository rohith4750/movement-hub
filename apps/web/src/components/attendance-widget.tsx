"use client";

import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Clock, LogIn, LogOut, CalendarOff, ArrowRight } from "lucide-react";
import { api } from "@/lib/api";
import { refresh } from "@/lib/invalidate";
import { ErrorText, StatusBadge } from "./ui";

export interface AttendanceRecord {
  checkInAt: string;
  checkOutAt: string | null;
  checkIn: string;
  checkOut: string | null;
  markedByAdmin: boolean;
}

export interface MyAttendance {
  date: string;
  expectedStart: string | null;
  onLeave: boolean;
  off: boolean;
  status: "PRESENT" | "LATE" | "ABSENT" | "ON_LEAVE" | "OFF" | "NOT_YET";
  lateBy: number;
  record: AttendanceRecord | null;
}

export function AttendanceWidget({ compact = false }: { compact?: boolean }) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["attendance-me"],
    queryFn: () => api.get<MyAttendance>("/attendance/me"),
    refetchInterval: 60_000,
  });

  const checkIn = useMutation({
    mutationFn: () => api.post("/attendance/check-in"),
    onSuccess: () => refresh(qc, "attendance"),
  });

  const checkOut = useMutation({
    mutationFn: () => api.post("/attendance/check-out"),
    onSuccess: () => refresh(qc, "attendance"),
  });

  const d = q.data;
  const err = checkIn.error ?? checkOut.error ?? q.error;
  const busy = checkIn.isPending || checkOut.isPending;

  if (q.isLoading) {
    return <div className="skeleton h-28 w-full rounded-2xl" />;
  }
  if (!d) return err ? <ErrorText error={err} /> : null;

  const checkedIn = !!d.record;
  const checkedOut = !!d.record?.checkOut;

  return (
    <div
      className={
        compact
          ? "card-cream flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
          : "card-hero flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between"
      }
    >
      {!compact && (
        <div className="pointer-events-none absolute -right-12 -top-12 h-40 w-40 rounded-full bg-gold-500/15 blur-2xl" />
      )}
      <div className="relative flex min-w-0 items-start gap-3.5 sm:items-center">
        <div
          className={
            compact
              ? "flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gold-100 text-gold-700"
              : "flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white/12 text-gold-300"
          }
        >
          {d.onLeave ? (
            <CalendarOff size={22} />
          ) : checkedIn ? (
            <CheckCircle2 size={22} />
          ) : (
            <Clock size={22} />
          )}
        </div>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className={compact ? "text-sm font-bold text-navy-900" : "text-base font-bold text-white"}>
              {d.onLeave
                ? "You're on approved leave today"
                : d.off
                ? "Day off today"
                : checkedOut
                ? `Checked out at ${d.record!.checkOut}`
                : checkedIn
                ? `Checked in at ${d.record!.checkIn}`
                : "Not checked in yet"}
            </h3>
            <StatusBadge status={d.status} />
          </div>
          <p className={compact ? "mt-0.5 text-xs text-muted" : "mt-1 text-xs text-white/75"}>
            {d.onLeave
              ? "Enjoy your time off. Contact admin if plans change."
              : d.expectedStart
              ? checkedIn
                ? d.status === "LATE"
                  ? `Expected ${d.expectedStart} · ${d.lateBy} min late${checkedOut ? "" : " · Remember to check out when leaving"}`
                  : `Expected ${d.expectedStart} · On time${checkedOut ? ` · In ${d.record!.checkIn} → Out ${d.record!.checkOut}` : ""}`
                : `Expected start: ${d.expectedStart}`
              : checkedIn
              ? `In at ${d.record!.checkIn}${checkedOut ? ` · Out at ${d.record!.checkOut}` : ""}`
              : "No shift scheduled today"}
          </p>
          {err && <div className="mt-2"><ErrorText error={err} /></div>}
        </div>
      </div>

      <div className="relative flex flex-wrap items-center gap-2 sm:shrink-0">
        {!d.onLeave && !checkedIn && (
          <button
            type="button"
            disabled={busy}
            onClick={() => checkIn.mutate()}
            className="btn-gold w-full sm:w-auto"
          >
            <LogIn size={16} /> {checkIn.isPending ? "Checking in…" : "Check in now"}
          </button>
        )}
        {checkedIn && !checkedOut && (
          <button
            type="button"
            disabled={busy}
            onClick={() => checkOut.mutate()}
            className={compact ? "btn-primary w-full sm:w-auto" : "btn-gold w-full sm:w-auto"}
          >
            <LogOut size={16} /> {checkOut.isPending ? "Checking out…" : "Check out"}
          </button>
        )}
        {checkedOut && (
          <button
            type="button"
            disabled={busy}
            onClick={() => checkOut.mutate()}
            className={compact ? "btn-ghost btn-sm" : "btn border border-white/25 bg-white/10 text-white hover:bg-white/20"}
          >
            <LogOut size={15} /> Update check-out
          </button>
        )}
        {compact && (
          <Link href="/attendance" className="inline-flex items-center gap-1 text-xs font-semibold text-navy-700 hover:text-gold-700">
            History <ArrowRight size={13} />
          </Link>
        )}
      </div>
    </div>
  );
}
