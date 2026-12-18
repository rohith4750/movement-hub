"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  ArrowRight,
  BarChart3,
  CalendarCheck2,
  CalendarClock,
  CalendarOff,
  CalendarPlus,
  ClipboardCheck,
  ClipboardList,
  Clock,
  CreditCard,
  IndianRupee,
  Stethoscope,
  Tv,
  Users,
} from "lucide-react";
import { AttendanceWidget } from "@/components/attendance-widget";
import { Avatar, Empty, ErrorText, ProgressBar, SkeletonCards, Stat, StatusBadge } from "@/components/ui";
import { api } from "@/lib/api";
import { qk } from "@/lib/query-keys";
import { useAuth } from "@/lib/auth-store";
import { date as fmtDate, fullName, inr, label, time, today } from "@/lib/format";
import { can, type Permission } from "@/lib/permissions";

interface Dashboard {
  totalPatients: number;
  newPatientsMonth: number;
  todayAppointments: number;
  pendingAppointments: number;
  completedSessionsToday: number;
  availableTherapists: number;
  revenueToday: number | null;
  revenueMonth: number | null;
  therapistUtilization: {
    therapistId: string;
    name: string;
    colorTag: string | null;
    onLeave: boolean;
    booked: number;
    total: number;
    percent: number;
  }[];
  upcomingAppointments: {
    id: string;
    appointmentNo: string;
    startAt: string;
    type: string;
    status: string;
    patient: { firstName: string; lastName: string | null };
    therapist: { user: { name: string } };
  }[];
}

function greeting() {
  const h = new Date().getHours();
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  return "Good evening";
}

export default function DashboardPage() {
  const user = useAuth((s) => s.user);
  const router = useRouter();
  const isPatient = user?.role === "PATIENT";
  const isPhysio = user?.role === "PHYSIOTHERAPIST";

  useEffect(() => {
    if (isPatient) router.replace("/appointments");
  }, [isPatient, router]);

  const { data, isLoading, error } = useQuery({
    queryKey: qk.dashboard(),
    queryFn: () => api.get<Dashboard>("/reports/dashboard"),
    enabled: !!user && !isPatient,
    refetchInterval: 5 * 60_000,
  });

  if (isPatient) return null;

  const isStaff = !!user && user.role !== "PATIENT";
  const rawActions: { href: string; label: string; icon: typeof Users; perm: Permission; external?: boolean }[] = isPhysio
    ? [
        { href: "/therapy-sessions", label: "Sessions", icon: Activity, perm: "sessions.view" },
        { href: "/treatment-plans", label: "Plans", icon: ClipboardList, perm: "plans.view" },
        { href: "/leave", label: "My leave", icon: CalendarOff, perm: "leave.me" },
        { href: "/appointments/book", label: "Book visit", icon: CalendarPlus, perm: "appointments.book" },
        { href: "/planner", label: "Day planner", icon: ClipboardCheck, perm: "planner.use" },
        { href: "/patients", label: "Patients", icon: Users, perm: "patients.view" },
        { href: "/billing", label: "Billing", icon: CreditCard, perm: "billing.view" },
        { href: "/tv", label: "TV board", icon: Tv, perm: "tv.view", external: true },
      ]
    : [
        { href: "/appointments/book", label: "Book visit", icon: CalendarPlus, perm: "appointments.book" },
        { href: "/planner", label: "Day planner", icon: ClipboardCheck, perm: "planner.use" },
        { href: "/patients", label: "Patients", icon: Users, perm: "patients.view" },
        { href: "/attendance", label: "Attendance", icon: CalendarCheck2, perm: "attendance.me" },
        { href: "/leave", label: "Leave", icon: CalendarOff, perm: "leave.manage" },
        { href: "/billing", label: "Billing", icon: CreditCard, perm: "billing.view" },
        { href: "/reports", label: "Analytics", icon: BarChart3, perm: "reports.view" },
        { href: "/tv", label: "TV board", icon: Tv, perm: "tv.view", external: true },
      ];
  const quickActions = rawActions.filter((a) => can(user, a.perm));

  const nextAppt = data?.upcomingAppointments[0] ?? null;

  return (
    <div className="space-y-4 animate-fade-in">
      {/* Compact Branded Hero Banner */}
      <section className="relative overflow-hidden rounded-[12px] bg-gradient-to-br from-navy-950 via-navy-800 to-navy-700 px-4 py-4 text-white shadow-[0_8px_24px_rgba(7,26,51,0.16)] sm:px-5 sm:py-4">
        <div className="pointer-events-none absolute -right-14 -top-14 h-48 w-48 rounded-full bg-gold-500/15 blur-3xl" />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-gradient-to-r from-transparent via-gold-300/40 to-transparent" />
        <div className="relative flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <div className="inline-flex items-center gap-1.5 rounded-[6px] border border-gold-300/25 bg-white/10 px-2.5 py-0.5 text-[10.5px] font-semibold text-gold-300">
              <span>{fmtDate(`${today()}T12:00:00Z`)}</span>
              <span className="opacity-50">·</span>
              <span>{label(user?.role)}</span>
            </div>
            <h1 className="mt-2 text-xl font-bold tracking-tight text-white sm:text-2xl">
              {greeting()}, {user?.name.split(" ")[0]}
            </h1>
            <p className="mt-0.5 text-xs text-white/70">
              Live snapshot of today&apos;s clinic schedule, team, and activity.
            </p>
          </div>
          {can(user, "appointments.book") && (
            <div className="flex flex-wrap gap-2">
              <Link href="/planner" className="btn border border-white/20 bg-white/10 text-white hover:bg-white/20">
                <ClipboardCheck size={15} /> Day planner
              </Link>
              <Link href="/appointments/book" className="btn-gold">
                <CalendarPlus size={15} /> Book appointment
              </Link>
            </div>
          )}
        </div>
      </section>

      {/* Staff quick check-in strip */}
      {isStaff && <AttendanceWidget compact />}

      {/* KPI Cards — balanced 2×3 grid so every card breathes cleanly */}
      {isLoading ? (
        <SkeletonCards count={6} />
      ) : error || !data ? (
        <ErrorText error={error} />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-3 xs:grid-cols-2 lg:grid-cols-3">
            <Stat
              label="Total patients"
              value={data.totalPatients.toLocaleString("en-IN")}
              hint={`+${data.newPatientsMonth} new this month`}
              icon={Users}
              tone="navy"
              href="/patients"
            />
            <Stat
              label="Today's visits"
              value={data.todayAppointments}
              hint={`${data.upcomingAppointments.length} remaining on schedule`}
              icon={CalendarClock}
              tone="default"
              href="/appointments"
            />
            <Stat
              label="Pending confirmation"
              value={data.pendingAppointments}
              hint={data.pendingAppointments > 0 ? "Needs follow-up" : "All caught up"}
              icon={ClipboardCheck}
              tone={data.pendingAppointments > 0 ? "warning" : "success"}
              href="/appointments"
            />
            <Stat
              label="Sessions completed"
              value={data.completedSessionsToday}
              hint="Completed today"
              icon={Activity}
              tone="success"
              href="/therapy-sessions"
            />
            <Stat
              label="Physios available"
              value={data.availableTherapists}
              hint={`${data.therapistUtilization.filter((t) => !t.onLeave).length} on duty today`}
              icon={Stethoscope}
              tone="navy"
              href="/schedule"
            />
            {data.revenueToday !== null ? (
              <Stat
                label="Revenue today"
                value={inr(data.revenueToday)}
                hint={`This month: ${inr(data.revenueMonth)}`}
                icon={IndianRupee}
                tone="gold"
                href="/reports"
              />
            ) : (
              <Stat
                label="Next appointment"
                value={nextAppt ? time(nextAppt.startAt) : "—"}
                hint={nextAppt ? `${fullName(nextAppt.patient)} · ${label(nextAppt.type)}` : "No upcoming visits today"}
                icon={Clock}
                tone="gold"
                href={nextAppt ? `/appointments/${nextAppt.id}` : "/appointments"}
              />
            )}
          </div>

          {/* Quick Actions Strip — compact, sleek, crisp white cards */}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-8">
            {quickActions.map(({ href, label: l, icon: Icon, external }) => (
              <Link
                key={href}
                href={href}
                target={external ? "_blank" : undefined}
                className="group flex items-center gap-2.5 rounded-[8px] border border-[#e3e8f0] bg-white px-3 py-2.5 shadow-[0_1px_2px_rgba(12,35,68,0.03)] transition-all duration-150 hover:-translate-y-0.5 hover:border-gold-300 hover:bg-[#fffdf7] hover:shadow-[0_6px_16px_rgba(12,35,68,0.06)]"
              >
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] bg-navy-50 text-navy-700 transition-colors group-hover:bg-navy-800 group-hover:text-gold-300">
                  <Icon size={14} />
                </span>
                <span className="truncate text-xs font-semibold text-navy-900">{l}</span>
              </Link>
            ))}
          </div>

          {/* Upcoming Visits + Therapist Utilization */}
          <div className="grid gap-4 lg:grid-cols-3">
            <div className="card overflow-hidden p-0 lg:col-span-2">
              <div className="flex items-center justify-between gap-2 border-b border-[#edf0f5] px-4 py-3">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-8 w-8 items-center justify-center rounded-[8px] bg-navy-50 text-navy-700">
                    <CalendarClock size={16} />
                  </div>
                  <div>
                    <h2 className="text-sm font-bold text-navy-900">Upcoming appointments</h2>
                    <p className="text-[11.5px] text-muted">Next visits scheduled for today</p>
                  </div>
                </div>
                <Link
                  href="/appointments"
                  className="inline-flex items-center gap-1 rounded-[6px] border border-[#e3e8f0] bg-white px-2.5 py-1 text-xs font-semibold text-navy-700 transition hover:border-gold-300 hover:bg-cream hover:text-navy-900"
                >
                  View all <ArrowRight size={13} />
                </Link>
              </div>
              {data.upcomingAppointments.length === 0 ? (
                <Empty icon={CalendarClock}>No more appointments today.</Empty>
              ) : (
                <>
                  {/* Desktop table */}
                  <div className="hidden overflow-x-auto sm:block">
                    <div className="max-h-80 overflow-auto">
                      <table className="table">
                        <thead>
                          <tr>
                            <th className="pl-4">Time</th>
                            <th>Patient</th>
                            <th>Therapist</th>
                            <th>Type</th>
                            <th className="pr-4">Status</th>
                          </tr>
                        </thead>
                        <tbody>
                          {data.upcomingAppointments.map((a) => (
                            <tr key={a.id}>
                              <td className="pl-4">
                                <span className="inline-block rounded-[5px] bg-navy-50 px-2 py-0.5 font-mono text-[11.5px] font-bold text-navy-800">
                                  {time(a.startAt)}
                                </span>
                              </td>
                              <td>
                                <Link
                                  href={`/appointments/${a.id}`}
                                  className="flex items-center gap-2 font-semibold text-navy-900 hover:text-gold-700"
                                >
                                  <Avatar name={fullName(a.patient)} color="#173b69" size="sm" />
                                  <span className="truncate">{fullName(a.patient)}</span>
                                </Link>
                              </td>
                              <td className="text-muted">{a.therapist.user.name}</td>
                              <td><StatusBadge status={a.type} dot={false} /></td>
                              <td className="pr-4"><StatusBadge status={a.status} /></td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Mobile cards */}
                  <div className="divide-y divide-[#edf0f5] px-4 sm:hidden">
                    {data.upcomingAppointments.map((a) => (
                      <Link key={a.id} href={`/appointments/${a.id}`} className="flex items-center justify-between gap-3 py-3">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span className="shrink-0 rounded-[5px] bg-navy-50 px-2 py-1 font-mono text-[11px] font-bold text-navy-800">
                            {time(a.startAt)}
                          </span>
                          <div className="min-w-0">
                            <div className="truncate text-sm font-semibold text-navy-900">{fullName(a.patient)}</div>
                            <div className="truncate text-xs text-muted">{a.therapist.user.name} · {label(a.type)}</div>
                          </div>
                        </div>
                        <StatusBadge status={a.status} />
                      </Link>
                    ))}
                  </div>
                </>
              )}
            </div>

            <div className="card flex flex-col p-0">
              <div className="flex items-center justify-between border-b border-[#edf0f5] px-4 py-3">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-8 w-8 items-center justify-center rounded-[8px] bg-gold-100 text-gold-700">
                    <Stethoscope size={16} />
                  </div>
                  <div>
                    <h2 className="text-sm font-bold text-navy-900">Physio utilization</h2>
                    <p className="text-[11.5px] text-muted">Today&apos;s booked capacity</p>
                  </div>
                </div>
                <Link href="/schedule" className="text-xs font-semibold text-gold-700 hover:text-navy-900 hover:underline">
                  Schedule
                </Link>
              </div>
              <div className="space-y-2.5 p-3.5">
                {data.therapistUtilization.map((t) => (
                  <div
                    key={t.therapistId}
                    className="space-y-2 rounded-[8px] border border-[#edf0f5] bg-[#fafbfe] px-3 py-2.5 transition hover:border-navy-100 hover:bg-white"
                  >
                    <div className="flex items-center justify-between gap-2 text-sm">
                      <div className="flex min-w-0 items-center gap-2">
                        <Avatar name={t.name} color={t.colorTag} size="sm" />
                        <div className="min-w-0">
                          <div className="truncate text-xs font-bold text-navy-900">{t.name}</div>
                          <div className="text-[11px] text-muted">
                            {t.onLeave ? "Not taking visits" : `${t.booked} of ${t.total} slots booked`}
                          </div>
                        </div>
                      </div>
                      {t.onLeave ? (
                        <span className="shrink-0 rounded-[5px] bg-sky-50 px-2 py-0.5 text-[11px] font-bold text-sky-700 ring-1 ring-inset ring-sky-200/80">
                          On leave
                        </span>
                      ) : (
                        <span
                          className="shrink-0 rounded-[5px] px-2 py-0.5 text-[11px] font-bold tabular-nums ring-1 ring-inset"
                          style={{
                            background: t.percent >= 80 ? "#fef3c7" : "#eef2f8",
                            color: t.percent >= 80 ? "#92400e" : "#173b69",
                            borderColor: "transparent",
                          }}
                        >
                          {t.percent}%
                        </span>
                      )}
                    </div>
                    <ProgressBar percent={t.onLeave ? 0 : t.percent} color={t.onLeave ? "#cbd5e1" : t.colorTag} />
                  </div>
                ))}
                {data.therapistUtilization.length === 0 && <Empty icon={Stethoscope}>No active therapists.</Empty>}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
