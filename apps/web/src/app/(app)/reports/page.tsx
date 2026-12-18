"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  BarChart3,
  CalendarPlus,
  Clock,
  Download,
  IndianRupee,
  Phone,
  Printer,
  Sparkles,
  TrendingUp,
  Users,
} from "lucide-react";
import {
  CategoryBarChart,
  ComparisonBarChart,
  DonutChart,
  InsightCard,
  TrendAreaChart,
} from "@/components/analytics-charts";
import { MuiDatePicker } from "@/components/mui-controls";
import { RoleGuard } from "@/components/role-guard";
import { Bars, Empty, ErrorText, PageHeader, ProgressBar, Spinner, Stat, Tabs } from "@/components/ui";
import { api, downloadFile } from "@/lib/api";
import { useAuth } from "@/lib/auth-store";
import { addDays, fullName, inr, label, today } from "@/lib/format";
import { can } from "@/lib/permissions";

type TabKey = "overview" | "patients" | "outcomes" | "operations" | "finance";

interface Revenue {
  netRevenue: number;
  series: { period: string; method: string; total: number }[];
  byServiceType: { type: string; total: number }[];
}
interface Appts {
  total: number;
  noShowRate: number;
  cancellationRate: number;
  byStatus: { status: string; count: number }[];
  completedByTherapist: { name?: string; count: number }[];
}
interface Util {
  therapists: { therapistId: string; name: string; colorTag: string | null; booked: number; available: number; percent: number }[];
}
interface Pkgs {
  sales: { name?: string; count: number; revenue: number; sessionsSold: number; sessionsUsed: number }[];
}
interface Outstanding {
  totalDue: number;
  count: number;
  invoices: { id: string; invoiceNo: string; dueAmount: string; patient: { firstName: string; lastName: string | null; phone: string } }[];
}

interface PatientAnalytics {
  totalPatients: number;
  newPatients: number;
  activePatients: number;
  returningPatients: number;
  returningRate: number;
  dropOffDays: number;
  dropOffCount: number;
  dropOffCapped: boolean;
  dropOffs: { id: string; patientCode: string; firstName: string; lastName: string | null; phone: string; visits: number; daysAgo: number }[];
  referralSources: { name: string; count: number }[];
  gender: { gender: string; count: number }[];
  ageGroups: { bucket: string; count: number }[];
  patientTypes: { type: string; count: number }[];
}

interface OutcomeAnalytics {
  avgPainReduction: number | null;
  avgPainBefore: number | null;
  avgPainAfter: number | null;
  reliefRate: number;
  sessionsMeasured: number;
  completedPlans: number;
  goalsMetRate: number;
  avgProgressRating: number | null;
  sessionsCompleted: number;
  activePlans: number;
  avgPrescribedSessions: number | null;
  avgSessionsDone: number | null;
  avgFinalPain: number | null;
  outcomes: { goalsMet: number; partiallyMet: number; notMet: number; discontinued: number; notRecorded: number };
  daily?: { entries: number; improved: number; same: number; worse: number; improvingRate: number; avgPain: number | null };
  byTherapist: { therapistId: string; name: string; sessions: number; reliefRate: number; avgReduction: number | null; avgRating: number | null }[];
}

interface OperationsAnalytics {
  totalVisits: number;
  busiestDay: string | null;
  busiestHour: number | null;
  slotFillRate: number;
  slotsBooked: number;
  slotsUnused: number;
  homeVisitShare: number;
  avgSessionMinutes: number | null;
  sessionsTimed: number;
  heatmap: { hours: number[]; days: string[]; cells: { day: string; hour: number; count: number }[] };
  perDay: { day: string; count: number }[];
  byType: { type: string; count: number }[];
  perTherapist: { therapistId: string; name: string; visits: number; completed: number; noShowRate: number; cancelRate: number }[];
}

interface FinanceAnalytics {
  netRevenue: number;
  changePct: number | null;
  previousRange: { from: string; to: string };
  collectionRate: number;
  collected: number;
  billed: number;
  stillDue: number;
  invoicesIssued: number;
  revenuePerVisit: number | null;
  completedVisits: number;
  revenuePerPatient: number | null;
  payingPatients: number;
  paymentMethods: { method: string; count: number; total: number; share: number }[];
  packagesSold: number;
  packageRevenue: number;
  packageSessionsRedeemed: number | null;
}

const hourLabel = (h: number) => `${h % 12 === 0 ? 12 : h % 12}${h < 12 ? "a" : "p"}`;
const hourLong = (h: number) => `${h % 12 === 0 ? 12 : h % 12} ${h < 12 ? "AM" : "PM"}`;
const shortDay = (iso: string) => {
  const dt = new Date(`${iso}T12:00:00Z`);
  return dt.toLocaleDateString("en-IN", { day: "2-digit", month: "short", timeZone: "UTC" });
};

function lastMonthRange() {
  const t = today();
  const firstThis = `${t.slice(0, 7)}-01`;
  const lastPrev = addDays(firstThis, -1);
  return { from: `${lastPrev.slice(0, 7)}-01`, to: lastPrev };
}

export default function ReportsPage() {
  const user = useAuth((s) => s.user);
  const isAdmin = can(user, "reports.admin");
  const [tab, setTab] = useState<TabKey>("overview");
  const [from, setFrom] = useState(`${today().slice(0, 7)}-01`);
  const [to, setTo] = useState(today());
  const [activePreset, setActivePreset] = useState("This month");
  const range = { from, to };

  const revenue = useQuery({ queryKey: ["r-revenue", range], queryFn: () => api.get<Revenue>("/reports/revenue", range), enabled: tab === "overview" });
  const appts = useQuery({ queryKey: ["r-appts", range], queryFn: () => api.get<Appts>("/reports/appointments", range), enabled: isAdmin && tab === "overview" });
  const util = useQuery({ queryKey: ["r-util", range], queryFn: () => api.get<Util>("/reports/therapist-utilization", range), enabled: isAdmin && tab === "overview" });
  const pkgs = useQuery({ queryKey: ["r-pkgs", range], queryFn: () => api.get<Pkgs>("/reports/packages", range), enabled: tab === "overview" });
  const due = useQuery({ queryKey: ["r-due"], queryFn: () => api.get<Outstanding>("/reports/outstanding"), enabled: tab === "overview" });

  const patients = useQuery({ queryKey: ["r-patients", range], queryFn: () => api.get<PatientAnalytics>("/reports/patients", range), enabled: isAdmin && tab === "patients" });
  const outcomes = useQuery({ queryKey: ["r-outcomes", range], queryFn: () => api.get<OutcomeAnalytics>("/reports/outcomes", range), enabled: isAdmin && tab === "outcomes" });
  const ops = useQuery({ queryKey: ["r-ops", range], queryFn: () => api.get<OperationsAnalytics>("/reports/operations", range), enabled: isAdmin && tab === "operations" });
  const finance = useQuery({ queryKey: ["r-finance", range], queryFn: () => api.get<FinanceAnalytics>("/reports/finance", range), enabled: tab === "finance" });

  const dailySeries = useMemo(() => {
    const grouped = (revenue.data?.series ?? []).reduce<Record<string, number>>((acc, s) => {
      const k = s.period.slice(0, 10);
      acc[k] = (acc[k] ?? 0) + s.total;
      return acc;
    }, {});
    return Object.entries(grouped)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([d, v]) => ({ date: d, label: shortDay(d), value: v }));
  }, [revenue.data]);

  const topService = useMemo(() => {
    const list = revenue.data?.byServiceType ?? [];
    if (!list.length) return null;
    return [...list].sort((a, b) => b.total - a.total)[0];
  }, [revenue.data]);

  const presets = [
    { label: "7D", run: () => { setFrom(addDays(today(), -6)); setTo(today()); setActivePreset("7D"); } },
    { label: "30D", run: () => { setFrom(addDays(today(), -29)); setTo(today()); setActivePreset("30D"); } },
    { label: "90D", run: () => { setFrom(addDays(today(), -89)); setTo(today()); setActivePreset("90D"); } },
    { label: "This month", run: () => { setFrom(`${today().slice(0, 7)}-01`); setTo(today()); setActivePreset("This month"); } },
    { label: "Last month", run: () => { const r = lastMonthRange(); setFrom(r.from); setTo(r.to); setActivePreset("Last month"); } },
    { label: "This year", run: () => { setFrom(`${today().slice(0, 4)}-01-01`); setTo(today()); setActivePreset("This year"); } },
  ];

  const tabOptions: { value: TabKey; label: string; icon: typeof BarChart3 }[] = [
    { value: "overview", label: "Overview", icon: BarChart3 },
    ...(isAdmin
      ? [
          { value: "patients" as const, label: "Patients & retention", icon: Users },
          { value: "outcomes" as const, label: "Clinical outcomes", icon: Activity },
          { value: "operations" as const, label: "Busy times & ops", icon: Clock },
        ]
      : []),
    { value: "finance", label: "Finance deep-dive", icon: IndianRupee },
  ];

  return (
    <RoleGuard permission="reports.view">
      <div className="space-y-4 animate-fade-in">
        <PageHeader
          title="Reports & analytics"
          subtitle="Interactive clinic insights across revenue, patients, outcomes, operations and packages."
          actions={
            <div className="flex flex-wrap items-center gap-1.5">
              <button className="btn-ghost btn-sm print:hidden" onClick={() => window.print()}>
                <Printer size={13} /> Print
              </button>
              {(["payments", "invoices", "appointments"] as const).map((t) => (
                <button
                  key={t}
                  className="btn-ghost btn-sm print:hidden"
                  onClick={() => downloadFile(`/reports/export?type=${t}&from=${from}&to=${to}`, `${t}-${from}-${to}.csv`)}
                >
                  <Download size={13} /> {label(t)} CSV
                </button>
              ))}
            </div>
          }
        />

        {/* Date Range Toolbar */}
        <div className="card flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between print:hidden">
          <div className="flex flex-wrap items-center gap-1">
            {presets.map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={p.run}
                className={activePreset === p.label ? "chip chip-active" : "chip"}
              >
                {p.label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="w-36"><MuiDatePicker value={from} onChange={(v) => { if (v) { setFrom(v); setActivePreset("Custom"); } }} /></div>
            <span className="text-xs font-semibold text-muted">to</span>
            <div className="w-36"><MuiDatePicker value={to} min={from} onChange={(v) => { if (v) { setTo(v); setActivePreset("Custom"); } }} /></div>
          </div>
        </div>

        <Tabs value={tab} onChange={setTab} options={tabOptions} />

        {/* ── OVERVIEW TAB ── */}
        {tab === "overview" && (
          <div className="space-y-4">
            <ErrorText error={revenue.error} />

            {/* Smart insights strip */}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
              <InsightCard
                icon={Sparkles}
                title="Top revenue stream"
                value={topService ? `${label(topService.type)} (${inr(topService.total)})` : "No revenue yet"}
                tone="gold"
              />
              <InsightCard
                icon={TrendingUp}
                title="Avg daily collection"
                value={dailySeries.length ? inr(Math.round((revenue.data?.netRevenue ?? 0) / dailySeries.length)) : "—"}
                tone="navy"
              />
              <InsightCard
                icon={IndianRupee}
                title="Receivables alert"
                value={due.data ? `${due.data.count} unpaid (${inr(due.data.totalDue)})` : "Loading…"}
                tone={due.data && due.data.totalDue > 0 ? "danger" : "success"}
              />
              {isAdmin ? (
                <InsightCard
                  icon={Clock}
                  title="Attendance health"
                  value={appts.data ? `${Math.max(0, 100 - appts.data.noShowRate - appts.data.cancellationRate).toFixed(1)}% kept rate` : "Loading…"}
                  tone={appts.data && appts.data.noShowRate >= 10 ? "warning" : "success"}
                />
              ) : (
                <InsightCard
                  icon={Users}
                  title="Packages sold"
                  value={pkgs.data ? `${pkgs.data.sales.reduce((s, x) => s + x.count, 0)} in period` : "Loading…"}
                  tone="navy"
                />
              )}
            </div>

            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <Stat label="Net revenue" value={revenue.data ? inr(revenue.data.netRevenue) : "…"} icon={IndianRupee} tone="gold" />
              <Stat label="Outstanding" value={due.data ? inr(due.data.totalDue) : "…"} hint={due.data ? `${due.data.count} invoices` : undefined} tone={due.data && due.data.totalDue > 0 ? "danger" : "default"} />
              {isAdmin && <Stat label="Appointments" value={appts.data?.total ?? "…"} hint={appts.data ? `No-show ${appts.data.noShowRate}% · Cancel ${appts.data.cancellationRate}%` : undefined} icon={Clock} />}
              <Stat label="Packages sold" value={pkgs.data?.sales.reduce((s, x) => s + x.count, 0) ?? "…"} icon={TrendingUp} tone="navy" />
            </div>

            <div className="grid gap-4 lg:grid-cols-12">
              <div className="card lg:col-span-7">
                <div className="mb-3 flex items-center justify-between">
                  <h2 className="text-sm font-bold text-navy-900">Daily collections trend</h2>
                  <span className="text-[11px] font-medium text-muted">{dailySeries.length} active days</span>
                </div>
                {revenue.isLoading ? (
                  <Spinner />
                ) : (
                  <TrendAreaChart
                    data={dailySeries}
                    name="Collections"
                    color="#c9a14a"
                    height={230}
                    formatter={(v) => inr(v)}
                  />
                )}
              </div>

              <div className="card lg:col-span-5">
                <h2 className="mb-3 text-sm font-bold text-navy-900">Revenue by service</h2>
                <DonutChart
                  data={(revenue.data?.byServiceType ?? []).map((s) => ({
                    name: label(s.type),
                    value: s.total,
                  }))}
                  centerValue={revenue.data ? inr(revenue.data.netRevenue) : "—"}
                  centerLabel="Net revenue"
                  height={190}
                  formatter={(v) => inr(v)}
                />
              </div>

              {isAdmin && (
                <div className="card lg:col-span-6">
                  <h2 className="mb-3 text-sm font-bold text-navy-900">Therapist utilization</h2>
                  <div className="space-y-3">
                    {(util.data?.therapists ?? []).length === 0 ? (
                      <Empty>No utilization data for this range.</Empty>
                    ) : (
                      (util.data?.therapists ?? []).map((t) => (
                        <div key={t.therapistId} className="space-y-1">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-semibold text-navy-900">{t.name}</span>
                            <span className="font-mono text-muted">
                              {t.booked}/{t.booked + t.available} · <b className="text-navy-900">{t.percent}%</b>
                            </span>
                          </div>
                          <ProgressBar percent={t.percent} color={t.colorTag} />
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}

              {isAdmin && (
                <div className="card lg:col-span-6">
                  <h2 className="mb-3 text-sm font-bold text-navy-900">Appointments by status</h2>
                  <CategoryBarChart
                    data={(appts.data?.byStatus ?? []).map((s) => ({
                      label: label(s.status),
                      value: s.count,
                    }))}
                    barColors
                    height={210}
                  />
                </div>
              )}

              <div className="card lg:col-span-6">
                <h2 className="mb-2.5 text-sm font-bold text-navy-900">Package sales</h2>
                <div className="table-wrap-sm">
                  <table className="table">
                    <thead><tr><th>Package</th><th>Sold</th><th>Revenue</th><th>Sessions used</th></tr></thead>
                    <tbody>
                      {!pkgs.data?.sales.length ? (
                        <tr><td colSpan={4} className="py-6 text-center text-muted">No packages sold in this period.</td></tr>
                      ) : pkgs.data.sales.map((s) => (
                        <tr key={s.name}>
                          <td className="font-medium">{s.name}</td>
                          <td>{s.count}</td>
                          <td className="font-semibold">{inr(s.revenue)}</td>
                          <td>{s.sessionsUsed}/{s.sessionsSold}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="card lg:col-span-6">
                <h2 className="mb-2.5 text-sm font-bold text-navy-900">Outstanding invoices</h2>
                <div className="table-wrap-sm">
                  <table className="table">
                    <thead><tr><th>Invoice</th><th>Patient</th><th className="text-right">Due</th><th /></tr></thead>
                    <tbody>
                      {!due.data?.invoices.length ? (
                        <tr><td colSpan={4} className="py-6 text-center text-muted">No outstanding dues!</td></tr>
                      ) : due.data.invoices.map((i) => (
                        <tr key={i.id}>
                          <td className="font-mono text-xs text-muted">{i.invoiceNo}</td>
                          <td>
                            <div className="font-medium">{fullName(i.patient)}</div>
                            <div className="text-[10px] text-muted">{i.patient.phone}</div>
                          </td>
                          <td className="text-right font-bold text-rose-700">{inr(i.dueAmount)}</td>
                          <td className="text-right">
                            <a href={`tel:${i.patient.phone}`} className="btn-ghost btn-sm" title="Call patient">
                              <Phone size={12} />
                            </a>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ── PATIENTS & RETENTION TAB ── */}
        {tab === "patients" && (
          patients.isLoading ? <Spinner /> : patients.error ? <ErrorText error={patients.error} /> : patients.data ? (
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <Stat label="New patients" value={patients.data.newPatients} hint={`${patients.data.totalPatients} total registered`} icon={Users} tone="navy" />
                <Stat label="Patients seen" value={patients.data.activePatients} hint={`${patients.data.returningPatients} returning (${patients.data.returningRate}%)`} icon={TrendingUp} tone="success" />
                <Stat label="To call back" value={patients.data.dropOffCapped ? `${patients.data.dropOffCount}+` : patients.data.dropOffCount} hint={`Not seen in ${patients.data.dropOffDays}+ days`} icon={Phone} tone={patients.data.dropOffCount > 0 ? "warning" : "default"} />
              </div>

              <div className="grid gap-4 lg:grid-cols-12">
                <div className="card lg:col-span-4">
                  <h2 className="mb-3 text-sm font-bold text-navy-900">New vs returning</h2>
                  <DonutChart
                    data={[
                      { name: "Returning", value: patients.data.returningPatients, color: "#173b69" },
                      { name: "New", value: Math.max(0, patients.data.activePatients - patients.data.returningPatients), color: "#c9a14a" },
                    ]}
                    centerValue={`${patients.data.returningRate}%`}
                    centerLabel="Retention"
                    height={175}
                  />
                </div>

                <div className="card lg:col-span-4">
                  <h2 className="mb-3 text-sm font-bold text-navy-900">Patient type</h2>
                  <DonutChart
                    data={patients.data.patientTypes.map((t) => ({
                      name: label(t.type),
                      value: t.count,
                      color: t.type === "WALK_IN" ? "#d97706" : "#047857",
                    }))}
                    centerValue={String(patients.data.totalPatients)}
                    centerLabel="Total"
                    height={175}
                  />
                </div>

                <div className="card lg:col-span-4">
                  <h2 className="mb-3 text-sm font-bold text-navy-900">Gender split</h2>
                  <DonutChart
                    data={patients.data.gender.map((g) => ({
                      name: label(g.gender),
                      value: g.count,
                    }))}
                    height={175}
                  />
                </div>

                <div className="card lg:col-span-6">
                  <h2 className="mb-3 text-sm font-bold text-navy-900">Age distribution</h2>
                  <CategoryBarChart
                    data={patients.data.ageGroups.map((a) => ({ label: a.bucket, value: a.count }))}
                    color="#245089"
                    height={210}
                  />
                </div>

                <div className="card lg:col-span-6">
                  <h2 className="mb-3 text-sm font-bold text-navy-900">Where new patients come from</h2>
                  <Bars rows={patients.data.referralSources.map((r) => ({ label: r.name, value: r.count, color: "var(--color-gold-500)" }))} />
                </div>

                <div className="card lg:col-span-12">
                  <div className="mb-2.5 flex items-center justify-between">
                    <h2 className="text-sm font-bold text-navy-900">Patients to call back ({patients.data.dropOffDays}+ days away)</h2>
                    <span className="badge badge-warning">{patients.data.dropOffCount}{patients.data.dropOffCapped ? "+" : ""} total</span>
                  </div>
                  {!patients.data.dropOffs.length ? (
                    <Empty>Nobody has been away for {patients.data.dropOffDays}+ days without a visit booked.</Empty>
                  ) : (
                    <div className="table-wrap-sm">
                      <table className="table">
                        <thead><tr><th>Patient</th><th>Visits</th><th>Last seen</th><th className="text-right">Action</th></tr></thead>
                        <tbody>
                          {patients.data.dropOffs.map((p) => (
                            <tr key={p.id}>
                              <td>
                                <Link href={`/patients/${p.id}`} className="font-semibold text-navy-900 hover:underline">{fullName(p)}</Link>
                                <div className="text-[11px] text-muted">{p.patientCode} · {p.phone}</div>
                              </td>
                              <td>{p.visits}</td>
                              <td><span className={p.daysAgo > 60 ? "badge badge-danger" : "badge badge-warning"}>{p.daysAgo} days ago</span></td>
                              <td>
                                <div className="flex justify-end gap-1">
                                  <a href={`tel:${p.phone}`} className="btn-ghost btn-sm"><Phone size={12} /> Call</a>
                                  <Link href={`/appointments/book?patientId=${p.id}`} className="btn-primary btn-sm"><CalendarPlus size={12} /> Book</Link>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            </div>
          ) : null
        )}

        {/* ── CLINICAL OUTCOMES TAB ── */}
        {tab === "outcomes" && (
          outcomes.isLoading ? <Spinner /> : outcomes.error ? <ErrorText error={outcomes.error} /> : outcomes.data ? (() => {
            const d = outcomes.data;
            const dailyCheck = d.daily ?? { entries: 0, improved: 0, same: 0, worse: 0, improvingRate: 0, avgPain: null };
            return (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
                  <Stat label="Avg pain relief" value={d.avgPainReduction === null ? "—" : `${d.avgPainReduction > 0 ? "−" : ""}${Math.abs(d.avgPainReduction)} pts`} hint={d.avgPainBefore !== null ? `${d.avgPainBefore} → ${d.avgPainAfter} / 10` : undefined} tone="success" />
                  <Stat label="Sessions w/ relief" value={`${d.reliefRate}%`} hint={`of ${d.sessionsMeasured} measured`} />
                  <Stat label="Plans completed" value={d.completedPlans} hint={`${d.goalsMetRate}% met goals`} tone="navy" />
                  <Stat label="Progress rating" value={d.avgProgressRating === null ? "—" : `${d.avgProgressRating} / 5`} hint={`${d.sessionsCompleted} sessions`} />
                  <Stat label="Daily improving" value={dailyCheck.entries ? `${dailyCheck.improvingRate}%` : "—"} hint={`${dailyCheck.entries} check-ins`} tone="gold" />
                </div>

                <div className="grid gap-4 lg:grid-cols-12">
                  <div className="card lg:col-span-6">
                    <h2 className="mb-3 text-sm font-bold text-navy-900">Treatment outcomes</h2>
                    <DonutChart
                      data={[
                        { name: "Goals met", value: d.outcomes.goalsMet, color: "#047857" },
                        { name: "Partially met", value: d.outcomes.partiallyMet, color: "#c9a14a" },
                        { name: "Not met", value: d.outcomes.notMet, color: "#e11d48" },
                        { name: "Discontinued", value: d.outcomes.discontinued, color: "#64748b" },
                        { name: "Not recorded", value: d.outcomes.notRecorded, color: "#cbd5e1" },
                      ]}
                      centerValue={`${d.goalsMetRate}%`}
                      centerLabel="Goals met"
                      height={190}
                    />
                  </div>

                  <div className="card lg:col-span-6">
                    <h2 className="mb-3 text-sm font-bold text-navy-900">Daily check-in trend</h2>
                    <DonutChart
                      data={[
                        { name: "Improved", value: dailyCheck.improved, color: "#047857" },
                        { name: "Same", value: dailyCheck.same, color: "#64748b" },
                        { name: "Worse", value: dailyCheck.worse, color: "#e11d48" },
                      ]}
                      centerValue={dailyCheck.avgPain !== null ? `${dailyCheck.avgPain}/10` : "—"}
                      centerLabel="Avg pain"
                      height={190}
                    />
                  </div>

                  <div className="card lg:col-span-12">
                    <h2 className="mb-3 text-sm font-bold text-navy-900">Physiotherapist clinical outcomes</h2>
                    <div className="overflow-x-auto">
                      <table className="table">
                        <thead><tr><th>Physiotherapist</th><th>Sessions</th><th>Pain relief</th><th className="w-48">Relief rate</th><th>Avg rating</th></tr></thead>
                        <tbody>
                          {!d.byTherapist.length ? (
                            <tr><td colSpan={5} className="py-6 text-center text-muted">No completed sessions in this period.</td></tr>
                          ) : d.byTherapist.map((t) => (
                            <tr key={t.therapistId}>
                              <td className="font-semibold text-navy-900">{t.name}</td>
                              <td>{t.sessions}</td>
                              <td className="font-semibold text-emerald-700">{t.avgReduction === null ? "—" : `${t.avgReduction > 0 ? "↓" : "↑"} ${Math.abs(t.avgReduction)} pts`}</td>
                              <td>
                                <div className="flex items-center gap-2">
                                  <div className="flex-1"><ProgressBar percent={t.reliefRate} color="#047857" /></div>
                                  <span className="w-10 text-right font-mono text-xs font-bold">{t.reliefRate}%</span>
                                </div>
                              </td>
                              <td className="font-semibold text-gold-700">{t.avgRating === null ? "—" : `★ ${t.avgRating} / 5`}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              </div>
            );
          })() : null
        )}

        {/* ── OPERATIONS & PEAK TIMES HEATMAP ── */}
        {tab === "operations" && (
          ops.isLoading ? <Spinner /> : ops.error ? <ErrorText error={ops.error} /> : ops.data ? (() => {
            const d = ops.data;
            const maxCell = Math.max(1, ...d.heatmap.cells.map((c) => c.count));
            const countAt = (day: string, hour: number) => d.heatmap.cells.find((c) => c.day === day && c.hour === hour)?.count ?? 0;
            return (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                  <Stat label="Visits" value={d.totalVisits} hint={d.busiestDay ? `Busiest: ${d.busiestDay}${d.busiestHour !== null ? ` · ${hourLong(d.busiestHour)}` : ""}` : undefined} tone="navy" />
                  <Stat label="Slots used" value={`${d.slotFillRate}%`} hint={`${d.slotsBooked} booked · ${d.slotsUnused} unused`} tone="gold" />
                  <Stat label="Home visits" value={`${d.homeVisitShare}%`} hint="of all visits" />
                  <Stat label="Avg session" value={d.avgSessionMinutes === null ? "—" : `${Math.round(d.avgSessionMinutes)} min`} hint={`${d.sessionsTimed} timed`} />
                </div>

                <div className="card">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-sm font-bold text-navy-900">Busy times heatmap</h2>
                      <p className="text-xs text-muted">Visits by weekday and hour. Darker cells indicate peak hours.</p>
                    </div>
                    <div className="flex items-center gap-1 text-[10px] text-muted">
                      <span>Less</span>
                      {[0.08, 0.25, 0.5, 0.75, 1].map((a) => (
                        <span key={a} className="h-3 w-3 rounded-sm" style={{ background: `rgba(23, 59, 105, ${a})` }} />
                      ))}
                      <span>More</span>
                    </div>
                  </div>
                  {!d.heatmap.hours.length ? <Empty>No visits in this period.</Empty> : (
                    <div className="overflow-x-auto pb-1">
                      <div className="min-w-[560px] space-y-1">
                        <div className="grid gap-1" style={{ gridTemplateColumns: `2.8rem repeat(${d.heatmap.hours.length}, minmax(0, 1fr))` }}>
                          <div />
                          {d.heatmap.hours.map((h) => (
                            <div key={h} className="text-center text-[10px] font-bold text-muted">{hourLabel(h)}</div>
                          ))}
                        </div>
                        {d.heatmap.days.map((day) => (
                          <div key={day} className="grid items-center gap-1" style={{ gridTemplateColumns: `2.8rem repeat(${d.heatmap.hours.length}, minmax(0, 1fr))` }}>
                            <div className="text-[11px] font-semibold text-navy-700">{day}</div>
                            {d.heatmap.hours.map((h) => {
                              const n = countAt(day, h);
                              const ratio = n / maxCell;
                              return (
                                <div
                                  key={h}
                                  title={`${day} ${hourLong(h)}: ${n} visits`}
                                  className="flex h-7 items-center justify-center rounded-[4px] text-[10px] font-bold transition hover:ring-2 hover:ring-gold-500"
                                  style={{
                                    backgroundColor: n ? `rgba(23, 59, 105, ${(0.15 + 0.85 * ratio).toFixed(2)})` : "#eef2f8",
                                    color: ratio > 0.48 ? "#ffffff" : "#102e54",
                                  }}
                                >
                                  {n || ""}
                                </div>
                              );
                            })}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                <div className="grid gap-4 lg:grid-cols-12">
                  <div className="card lg:col-span-7">
                    <h2 className="mb-3 text-sm font-bold text-navy-900">Visits by weekday (peak highlighted)</h2>
                    <CategoryBarChart
                      data={d.perDay.map((x) => ({ label: x.day, value: x.count }))}
                      highlightLabel={d.busiestDay}
                      height={220}
                    />
                  </div>
                  <div className="card lg:col-span-5">
                    <h2 className="mb-3 text-sm font-bold text-navy-900">Visit types</h2>
                    <DonutChart
                      data={d.byType.map((t) => ({ name: label(t.type), value: t.count }))}
                      centerValue={String(d.totalVisits)}
                      centerLabel="Visits"
                      height={190}
                    />
                  </div>
                  <div className="card lg:col-span-12">
                    <h2 className="mb-3 text-sm font-bold text-navy-900">No-shows &amp; cancellations by physiotherapist</h2>
                    <ComparisonBarChart
                      data={d.perTherapist.map((t) => ({
                        label: t.name.split(" ")[0],
                        noShowRate: t.noShowRate,
                        cancelRate: t.cancelRate,
                      }))}
                      series={[
                        { key: "noShowRate", name: "No-show %", color: "#e11d48" },
                        { key: "cancelRate", name: "Cancel %", color: "#d97706" },
                      ]}
                      height={220}
                      formatter={(v) => `${v}%`}
                    />
                  </div>
                </div>
              </div>
            );
          })() : null
        )}

        {/* ── FINANCE DEEP-DIVE TAB ── */}
        {tab === "finance" && (
          finance.isLoading ? <Spinner /> : finance.error ? <ErrorText error={finance.error} /> : finance.data ? (() => {
            const d = finance.data;
            return (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                  <Stat
                    label="Net revenue"
                    value={inr(d.netRevenue)}
                    hint={d.changePct === null ? "No prior period" : `${d.changePct >= 0 ? "▲" : "▼"} ${Math.abs(d.changePct)}% vs prev`}
                    tone={d.changePct !== null && d.changePct > 0 ? "success" : "gold"}
                    icon={IndianRupee}
                  />
                  <Stat label="Collection rate" value={`${d.collectionRate}%`} hint={`${inr(d.collected)} of ${inr(d.billed)}`} tone={d.collectionRate >= 90 ? "success" : "warning"} />
                  <Stat label="Per visit" value={d.revenuePerVisit === null ? "—" : inr(d.revenuePerVisit)} hint={`${d.completedVisits} completed`} />
                  <Stat label="Per patient" value={d.revenuePerPatient === null ? "—" : inr(d.revenuePerPatient)} hint={`${d.payingPatients} paying`} />
                </div>

                <div className="grid gap-4 lg:grid-cols-12">
                  <div className="card lg:col-span-6">
                    <h2 className="mb-3 text-sm font-bold text-navy-900">Billed vs collected vs due</h2>
                    <CategoryBarChart
                      data={[
                        { label: "Billed", value: d.billed, color: "#173b69" },
                        { label: "Collected", value: d.collected, color: "#047857" },
                        { label: "Still due", value: d.stillDue, color: "#e11d48" },
                      ]}
                      height={220}
                      formatter={(v) => inr(v)}
                    />
                  </div>
                  <div className="card lg:col-span-6">
                    <h2 className="mb-3 text-sm font-bold text-navy-900">Payment methods</h2>
                    <DonutChart
                      data={d.paymentMethods.map((m) => ({ name: label(m.method), value: m.total }))}
                      centerValue={inr(d.collected)}
                      centerLabel="Collected"
                      height={190}
                      formatter={(v) => inr(v)}
                    />
                  </div>
                  <div className="card grid grid-cols-1 gap-4 sm:grid-cols-3 lg:col-span-12">
                    <div>
                      <div className="label">Packages sold</div>
                      <div className="text-2xl font-bold text-navy-900">{d.packagesSold}</div>
                    </div>
                    <div>
                      <div className="label">Package revenue</div>
                      <div className="text-2xl font-bold text-gold-700">{inr(d.packageRevenue)}</div>
                    </div>
                    {d.packageSessionsRedeemed !== null && (
                      <div>
                        <div className="label">Sessions redeemed</div>
                        <div className="text-2xl font-bold text-navy-900">{d.packageSessionsRedeemed}</div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })() : null
        )}
      </div>
    </RoleGuard>
  );
}
