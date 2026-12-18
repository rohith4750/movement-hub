"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  BarChart3,
  CalendarCheck2,
  CalendarClock,
  CalendarOff,
  CalendarPlus,
  ClipboardCheck,
  CreditCard,
  IndianRupee,
  Stethoscope,
  Tv,
  Users,
} from "lucide-react";
import { AttendanceWidget } from "@/components/attendance-widget";
import { Avatar, Empty, ErrorText, ProgressBar, SkeletonCards, Stat, StatusBadge } from "@/components/ui";
import { api } from "@/lib/api";
import { hasRole, useAuth } from "@/lib/auth-store";
import { date as fmtDate, fullName, inr, label, time, today } from "@/lib/format";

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
  const { data, isLoading, error } = useQuery({
    queryKey: ["dashboard"],
    queryFn: () => api.get<Dashboard>("/reports/dashboard"),
    refetchInterval: 5 * 60_000,
  });

  const isStaff = !!user && user.role !== "PATIENT";
  const quickActions = [
    { href: "/appointments/book", label: "Book visit", icon: CalendarPlus, roles: ["ADMIN", "RECEPTIONIST"] as const },
    { href: "/planner", label: "Day planner", icon: ClipboardCheck, roles: ["ADMIN", "RECEPTIONIST"] as const },
    { href: "/patients", label: "Patients", icon: Users, roles: ["ADMIN", "RECEPTIONIST", "PHYSIOTHERAPIST", "ACCOUNTANT"] as const },
    { href: "/attendance", label: "Attendance", icon: CalendarCheck2, roles: ["ADMIN", "RECEPTIONIST", "PHYSIOTHERAPIST", "ACCOUNTANT"] as const },
    { href: "/leave", label: "Leave", icon: CalendarOff, roles: ["ADMIN", "PHYSIOTHERAPIST"] as const },
    { href: "/billing", label: "Billing", icon: CreditCard, roles: ["ADMIN", "ACCOUNTANT", "RECEPTIONIST"] as const },
    { href: "/reports", label: "Analytics", icon: BarChart3, roles: ["ADMIN", "ACCOUNTANT"] as const },
    { href: "/tv", label: "TV board", icon: Tv, roles: ["ADMIN", "RECEPTIONIST", "PHYSIOTHERAPIST"] as const, external: true },
  ].filter((a) => hasRole(user, ...a.roles));

  return (
    <div className="space-y-5 animate-fade-in sm:space-y-6">
      {/* Branded Hero Banner (echoes mobile app's navy + gold header) */}
      <section className="card-hero">
        <div className="pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full bg-gold-500/15 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-14 left-1/3 h-40 w-40 rounded-full bg-navy-500/25 blur-2xl" />
        <div className="relative flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-gold-300/30 bg-white/10 px-3 py-1 text-[11px] font-semibold text-gold-300">
              <span>{fmtDate(`${today()}T12:00:00Z`)}</span>
              <span>·</span>
              <span>{label(user?.role)}</span>
            </div>
            <h1 className="mt-3 text-2xl font-bold tracking-tight text-white sm:text-3xl">
              {greeting()}, {user?.name.split(" ")[0]}
            </h1>
            <p className="mt-1 text-xs text-white/75 sm:text-sm">
              Here is everything happening at Movement Hub today.
            </p>
          </div>
          {hasRole(user, "ADMIN", "RECEPTIONIST") && (
            <div className="flex flex-wrap gap-2">
              <Link href="/planner" className="btn border border-white/25 bg-white/10 text-white hover:bg-white/20">
                <ClipboardCheck size={16} /> Day planner
              </Link>
              <Link href="/appointments/book" className="btn-gold">
                <CalendarPlus size={16} /> Book appointment
              </Link>
            </div>
          )}
        </div>
      </section>

      {/* Staff quick check-in strip */}
      {isStaff && <AttendanceWidget compact />}

      {/* KPI Cards */}
      {isLoading ? (
        <SkeletonCards count={6} />
      ) : error || !data ? (
        <ErrorText error={error} />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 xl:grid-cols-6">
            <Stat
              label="Total patients"
              value={data.totalPatients}
              hint={`+${data.newPatientsMonth} this month`}
              icon={Users}
              tone="navy"
              href="/patients"
            />
            <Stat
              label="Today's visits"
              value={data.todayAppointments}
              icon={CalendarClock}
              href="/appointments"
            />
            <Stat
              label="Pending"
              value={data.pendingAppointments}
              hint="Awaiting confirm"
              icon={CalendarClock}
              tone={data.pendingAppointments > 0 ? "warning" : "default"}
              href="/appointments"
            />
            <Stat
              label="Sessions done"
              value={data.completedSessionsToday}
              hint="Today"
              icon={Activity}
              tone="success"
              href="/therapy-sessions"
            />
            <Stat
              label="Physios free"
              value={data.availableTherapists}
              icon={Stethoscope}
              tone="navy"
              href="/schedule"
            />
            {data.revenueToday !== null && (
              <Stat
                label="Revenue today"
                value={inr(data.revenueToday)}
                hint={`Month: ${inr(data.revenueMonth)}`}
                icon={IndianRupee}
                tone="gold"
                href="/reports"
              />
            )}
          </div>

          {/* Quick Actions Grid (mobile-app inspired cream tiles) */}
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-6 xl:grid-cols-8">
            {quickActions.map(({ href, label: l, icon: Icon, external }) => (
              <Link
                key={href}
                href={href}
                target={external ? "_blank" : undefined}
                className="group flex flex-col items-center justify-center gap-2 rounded-2xl border border-cream-border bg-cream px-3 py-3.5 text-center transition duration-150 hover:-translate-y-0.5 hover:border-gold-300 hover:shadow-md"
              >
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white text-gold-700 shadow-sm ring-1 ring-cream-border transition group-hover:bg-navy-800 group-hover:text-gold-300">
                  <Icon size={18} />
                </span>
                <span className="text-xs font-semibold text-navy-900">{l}</span>
              </Link>
            ))}
          </div>

          {/* Upcoming Visits + Therapist Utilization */}
          <div className="grid gap-5 lg:grid-cols-3">
            <div className="card overflow-hidden lg:col-span-2">
              <div className="mb-3 flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-navy-900">Upcoming appointments</h2>
                  <p className="text-xs text-muted">Next visits scheduled for today</p>
                </div>
                <Link href="/appointments" className="btn-ghost btn-sm text-gold-700 hover:text-navy-900">
                  View all
                </Link>
              </div>
              {data.upcomingAppointments.length === 0 ? (
                <Empty icon={CalendarClock}>No more appointments today.</Empty>
              ) : (
                <>
                  {/* Desktop table */}
                  <div className="hidden overflow-x-auto sm:block">
                    <div className="table-wrap-sm">
                      <table className="table">
                        <thead>
                          <tr>
                            <th>Time</th>
                            <th>Patient</th>
                            <th>Therapist</th>
                            <th>Type</th>
                            <th>Status</th>
                          </tr>
                        </thead>
                        <tbody>
                          {data.upcomingAppointments.map((a) => (
                            <tr key={a.id}>
                              <td className="font-mono text-xs font-bold text-navy-900">{time(a.startAt)}</td>
                              <td>
                                <Link href={`/appointments/${a.id}`} className="font-semibold text-navy-900 hover:text-gold-700 hover:underline">
                                  {fullName(a.patient)}
                                </Link>
                              </td>
                              <td className="text-muted">{a.therapist.user.name}</td>
                              <td><StatusBadge status={a.type} dot={false} /></td>
                              <td><StatusBadge status={a.status} /></td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Mobile cards */}
                  <div className="divide-y divide-[#edf0f5] sm:hidden">
                    {data.upcomingAppointments.map((a) => (
                      <Link key={a.id} href={`/appointments/${a.id}`} className="flex items-center justify-between gap-3 py-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-xs font-bold text-navy-900">{time(a.startAt)}</span>
                            <span className="truncate text-sm font-semibold text-navy-900">{fullName(a.patient)}</span>
                          </div>
                          <div className="truncate text-xs text-muted">{a.therapist.user.name} · {label(a.type)}</div>
                        </div>
                        <StatusBadge status={a.status} />
                      </Link>
                    ))}
                  </div>
                </>
              )}
            </div>

            <div className="card">
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <h2 className="text-base font-bold text-navy-900">Physio utilization</h2>
                  <p className="text-xs text-muted">Today&apos;s booked capacity</p>
                </div>
                <Link href="/schedule" className="text-xs font-semibold text-gold-700 hover:underline">
                  Schedule
                </Link>
              </div>
              <div className="space-y-4">
                {data.therapistUtilization.map((t) => (
                  <div key={t.therapistId} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-sm">
                      <div className="flex min-w-0 items-center gap-2">
                        <Avatar name={t.name} color={t.colorTag} size="sm" />
                        <span className="truncate font-semibold text-navy-900">{t.name}</span>
                      </div>
                      <span className="shrink-0 text-xs font-semibold text-muted">
                        {t.onLeave ? (
                          <span className="text-sky-700">On leave</span>
                        ) : (
                          `${t.booked}/${t.total} · ${t.percent}%`
                        )}
                      </span>
                    </div>
                    <ProgressBar percent={t.onLeave ? 0 : t.percent} color={t.colorTag} />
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
