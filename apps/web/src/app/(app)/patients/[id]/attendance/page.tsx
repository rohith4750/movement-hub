"use client";

import Link from "next/link";
import { use, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { AlertCircle, CalendarCheck2, Phone } from "lucide-react";
import { Empty, ErrorText, PageHeader, Spinner, Stat, StatusBadge, Tabs } from "@/components/ui";
import { api } from "@/lib/api";
import { qk } from "@/lib/query-keys";
import { date as fmtDate, fullName, label, time, today } from "@/lib/format";

type AttendanceMark = "PRESENT" | "ABSENT" | "CANCELLED" | "NOT_MARKED" | "UPCOMING";

interface VisitRow {
  id: string;
  date: string;
  startAt: string;
  type: string;
  status: string;
  mark: AttendanceMark;
  sessionNumber: number | null;
  therapist: string;
  inActivePlan: boolean;
}

interface Summary {
  present: number;
  absent: number;
  cancelled: number;
  notMarked: number;
  upcoming: number;
  rate: number | null;
}

interface PatientAttendanceRes {
  overall: Summary;
  plan: (Summary & { id: string; title: string; prescribedSessions: number }) | null;
  absentInARow: number;
  lastPresent: string | null;
  visits: VisitRow[];
}

interface PatientLite {
  id: string;
  patientCode: string;
  firstName: string;
  lastName: string | null;
  phone: string;
}

const MARK_LABEL: Record<AttendanceMark, string> = {
  PRESENT: "Present",
  ABSENT: "Absent",
  CANCELLED: "Cancelled",
  NOT_MARKED: "Not marked",
  UPCOMING: "Booked",
};

export default function PatientAttendancePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [scope, setScope] = useState<"plan" | "all">("plan");

  const patient = useQuery({ queryKey: qk.patient(id), queryFn: () => api.get<PatientLite>(`/patients/${id}`) });
  const q = useQuery({
    queryKey: qk.patientAttendance(id),
    queryFn: () => api.get<PatientAttendanceRes>(`/patients/${id}/attendance`),
  });

  if (q.isLoading) return <Spinner />;
  if (!q.data) return <ErrorText error={q.error} />;

  const d = q.data;
  const usePlan = scope === "plan" && !!d.plan;
  const totals = usePlan && d.plan ? d.plan : d.overall;
  const visits = usePlan ? d.visits.filter((v) => v.inActivePlan) : d.visits;
  const rateTone = totals.rate === null ? "navy" : totals.rate >= 80 ? "success" : totals.rate >= 60 ? "warning" : "danger";

  return (
    <div className="space-y-5 animate-fade-in">
      <PageHeader
        backHref={`/patients/${id}`}
        backLabel="Back to patient"
        title={`Attendance · ${patient.data ? fullName(patient.data) : "Patient"}`}
        subtitle={patient.data ? `${patient.data.patientCode} · ${patient.data.phone}` : undefined}
      />

      {d.absentInARow >= 2 && (
        <div className="flex flex-col gap-3 rounded-2xl border border-rose-200 bg-rose-50 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <AlertCircle className="mt-0.5 shrink-0 text-rose-600" size={22} />
            <div>
              <div className="text-sm font-bold text-rose-700">Missed the last {d.absentInARow} sessions</div>
              <div className="text-xs text-rose-700/80">
                {d.lastPresent ? `Last attended ${fmtDate(`${d.lastPresent}T12:00:00Z`)}` : "Has not attended a session yet"}
              </div>
            </div>
          </div>
          {patient.data?.phone && (
            <a href={`tel:${patient.data.phone}`} className="btn-danger btn-sm self-start sm:self-center">
              <Phone size={14} /> Call patient
            </a>
          )}
        </div>
      )}

      {d.plan && (
        <Tabs
          value={scope}
          onChange={setScope}
          options={[
            { value: "plan", label: `Current plan (${d.plan.title})` },
            { value: "all", label: "All sessions" },
          ]}
        />
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <Stat
          label="Attendance rate"
          value={totals.rate === null ? "—" : `${totals.rate}%`}
          tone={rateTone}
          icon={CalendarCheck2}
          hint={totals.present + totals.absent ? `Came ${totals.present} of ${totals.present + totals.absent}` : "No marked visits"}
        />
        <Stat label="Present" value={totals.present} tone="success" />
        <Stat label="Absent" value={totals.absent} tone="danger" />
        <Stat label="Cancelled" value={totals.cancelled} />
        <Stat label="Booked / upcoming" value={totals.upcoming} tone="navy" hint={totals.notMarked ? `${totals.notMarked} unmarked past` : undefined} />
      </div>

      {totals.notMarked > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs font-medium text-amber-800">
          {totals.notMarked} past session{totals.notMarked === 1 ? " is" : "s are"} not marked. Open an appointment below to mark present or absent.
        </div>
      )}

      <div className="card overflow-hidden p-0 sm:p-0">
        {!visits.length ? (
          <Empty icon={CalendarCheck2}>No therapy sessions or home visits recorded yet.</Empty>
        ) : (
          <div className="divide-y divide-[#edf0f5]">
            {visits.map((v) => {
              const isToday = v.date === today();
              const dayNum = Number(v.date.slice(8));
              const monthShort = new Date(`${v.date}T12:00:00Z`).toLocaleDateString("en-IN", { month: "short", timeZone: "UTC" });
              return (
                <Link
                  key={v.id}
                  href={`/appointments/${v.id}`}
                  className={clsx(
                    "flex items-center gap-3.5 px-4 py-3 transition hover:bg-navy-50/50",
                    v.mark === "CANCELLED" && "opacity-60",
                  )}
                >
                  <div
                    className={clsx(
                      "flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-xl",
                      isToday ? "bg-navy-800 text-white" : "bg-navy-50 text-navy-900",
                    )}
                  >
                    <span className="text-base font-bold leading-none">{dayNum}</span>
                    <span className={clsx("mt-0.5 text-[10px] font-semibold uppercase", isToday ? "text-gold-300" : "text-muted")}>
                      {monthShort}
                    </span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-semibold text-navy-900">
                      {v.type === "HOME_VISIT" ? "Home visit" : "Therapy session"}
                      {v.sessionNumber ? ` #${v.sessionNumber}` : ""} · {time(v.startAt)}
                    </div>
                    <div className="truncate text-xs text-muted">
                      {v.therapist}
                      {(v.status === "CHECKED_IN" || v.status === "IN_PROGRESS") ? ` · ${label(v.status)}` : ""}
                    </div>
                  </div>
                  <StatusBadge status={v.mark} text={MARK_LABEL[v.mark]} />
                </Link>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
