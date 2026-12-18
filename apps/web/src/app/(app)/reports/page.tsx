"use client";

import Link from "next/link";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  BarChart3,
  Clock,
  Download,
  IndianRupee,
  Phone,
  TrendingUp,
  Users,
} from "lucide-react";
import { Bars, Empty, ErrorText, PageHeader, Spinner, Stat, Tabs } from "@/components/ui";
import { api, downloadFile } from "@/lib/api";
import { hasRole, useAuth } from "@/lib/auth-store";
import { addDays, fullName, inr, label, today } from "@/lib/format";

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

function lastMonthRange() {
  const t = today();
  const firstThis = `${t.slice(0, 7)}-01`;
  const lastPrev = addDays(firstThis, -1);
  return { from: `${lastPrev.slice(0, 7)}-01`, to: lastPrev };
}

export default function ReportsPage() {
  const user = useAuth((s) => s.user);
  const isAdmin = hasRole(user, "ADMIN");
  const [tab, setTab] = useState<TabKey>("overview");
  const [from, setFrom] = useState(`${today().slice(0, 7)}-01`);
  const [to, setTo] = useState(today());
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

  const daily = Object.entries(
    (revenue.data?.series ?? []).reduce<Record<string, number>>((acc, s) => ({ ...acc, [s.period.slice(0, 10)]: (acc[s.period.slice(0, 10)] ?? 0) + s.total }), {}),
  );

  const presets = [
    { label: "7D", run: () => { setFrom(addDays(today(), -6)); setTo(today()); } },
    { label: "30D", run: () => { setFrom(addDays(today(), -29)); setTo(today()); } },
    { label: "This month", run: () => { setFrom(`${today().slice(0, 7)}-01`); setTo(today()); } },
    { label: "Last month", run: () => { const r = lastMonthRange(); setFrom(r.from); setTo(r.to); } },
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
    <div className="space-y-5 animate-fade-in">
      <PageHeader
        title="Reports & analytics"
        subtitle="Track clinic growth, patient outcomes, busy hours and collections."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {(["payments", "invoices", "appointments"] as const).map((t) => (
              <button
                key={t}
                className="btn-ghost btn-sm"
                onClick={() => downloadFile(`/reports/export?type=${t}&from=${from}&to=${to}`, `${t}-${from}-${to}.csv`)}
              >
                <Download size={13} /> {label(t)} CSV
              </button>
            ))}
          </div>
        }
      />

      {/* Date Range Bar */}
      <div className="card flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-1.5">
          {presets.map((p) => (
            <button key={p.label} type="button" onClick={p.run} className="chip">
              {p.label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input type="date" className="input w-40 py-1.5" value={from} onChange={(e) => setFrom(e.target.value)} />
          <span className="text-xs font-semibold text-muted">to</span>
          <input type="date" className="input w-40 py-1.5" value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
      </div>

      <Tabs value={tab} onChange={setTab} options={tabOptions} />

      {/* ── OVERVIEW TAB ── */}
      {tab === "overview" && (
        <div className="space-y-5">
          <ErrorText error={revenue.error} />
          <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-4">
            <Stat label="Net revenue" value={revenue.data ? inr(revenue.data.netRevenue) : "…"} icon={IndianRupee} tone="gold" />
            <Stat label="Outstanding" value={due.data ? inr(due.data.totalDue) : "…"} hint={due.data ? `${due.data.count} invoices` : undefined} tone={due.data && due.data.totalDue > 0 ? "danger" : "default"} />
            {isAdmin && <Stat label="Appointments" value={appts.data?.total ?? "…"} hint={appts.data ? `No-show ${appts.data.noShowRate}% · Cancel ${appts.data.cancellationRate}%` : undefined} icon={Clock} />}
            <Stat label="Packages sold" value={pkgs.data?.sales.reduce((s, x) => s + x.count, 0) ?? "…"} icon={TrendingUp} tone="navy" />
          </div>

          <div className="grid gap-5 lg:grid-cols-2">
            <div className="card">
              <h2 className="mb-4 font-bold text-navy-900">Daily collections</h2>
              {revenue.isLoading ? <Spinner /> : <Bars rows={daily.map(([d, v]) => ({ label: d, value: v, display: inr(v), color: "var(--color-gold-500)" }))} />}
            </div>
            <div className="card">
              <h2 className="mb-4 font-bold text-navy-900">Revenue by service</h2>
              <Bars rows={(revenue.data?.byServiceType ?? []).map((s) => ({ label: label(s.type), value: s.total, display: inr(s.total) }))} />
            </div>
            {isAdmin && (
              <div className="card">
                <h2 className="mb-4 font-bold text-navy-900">Therapist utilization</h2>
                <Bars rows={(util.data?.therapists ?? []).map((t) => ({ label: `${t.name} (${t.booked}/${t.booked + t.available})`, value: t.percent, display: `${t.percent}%`, color: t.colorTag }))} />
              </div>
            )}
            {isAdmin && (
              <div className="card">
                <h2 className="mb-4 font-bold text-navy-900">Appointments by status</h2>
                <Bars rows={(appts.data?.byStatus ?? []).map((s) => ({ label: label(s.status), value: s.count }))} />
              </div>
            )}
            <div className="card">
              <h2 className="mb-3 font-bold text-navy-900">Package sales</h2>
              <div className="table-wrap-sm">
                <table className="table">
                  <thead><tr><th>Package</th><th>Sold</th><th>Revenue</th><th>Sessions used</th></tr></thead>
                  <tbody>
                    {!pkgs.data?.sales.length ? (
                      <tr><td colSpan={4} className="text-center text-muted py-6">No packages sold in this period.</td></tr>
                    ) : pkgs.data.sales.map((s) => (
                      <tr key={s.name}><td>{s.name}</td><td>{s.count}</td><td>{inr(s.revenue)}</td><td>{s.sessionsUsed}/{s.sessionsSold}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            <div className="card">
              <h2 className="mb-3 font-bold text-navy-900">Outstanding invoices</h2>
              <div className="table-wrap-sm">
                <table className="table">
                  <thead><tr><th>Invoice</th><th>Patient</th><th>Phone</th><th className="text-right">Due</th></tr></thead>
                  <tbody>
                    {!due.data?.invoices.length ? (
                      <tr><td colSpan={4} className="text-center text-muted py-6">No outstanding dues!</td></tr>
                    ) : due.data.invoices.map((i) => (
                      <tr key={i.id}>
                        <td className="font-mono text-xs">{i.invoiceNo}</td>
                        <td>{fullName(i.patient)}</td>
                        <td className="text-xs text-muted">{i.patient.phone}</td>
                        <td className="text-right font-bold text-rose-700">{inr(i.dueAmount)}</td>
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
          <div className="space-y-5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Stat label="New patients" value={patients.data.newPatients} hint={`${patients.data.totalPatients} total registered`} icon={Users} tone="navy" />
              <Stat label="Patients seen" value={patients.data.activePatients} hint={`${patients.data.returningPatients} returning (${patients.data.returningRate}%)`} icon={TrendingUp} tone="success" />
              <Stat label="To call back" value={patients.data.dropOffCapped ? `${patients.data.dropOffCount}+` : patients.data.dropOffCount} hint={`Not seen in ${patients.data.dropOffDays}+ days`} icon={Phone} tone={patients.data.dropOffCount > 0 ? "warning" : "default"} />
            </div>

            <div className="grid gap-5 lg:grid-cols-2">
              <div className="card lg:col-span-2">
                <h2 className="mb-3 font-bold text-navy-900">Patients to call back</h2>
                {!patients.data.dropOffs.length ? (
                  <Empty>Nobody has been away for {patients.data.dropOffDays}+ days without a visit booked.</Empty>
                ) : (
                  <div className="divide-y divide-[#edf0f5]">
                    {patients.data.dropOffs.map((p) => (
                      <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                        <div>
                          <Link href={`/patients/${p.id}`} className="font-semibold text-navy-900 hover:underline">{fullName(p)}</Link>
                          <div className="text-xs text-muted">{p.patientCode} · last seen {p.daysAgo} days ago · {p.visits} visit{p.visits === 1 ? "" : "s"}</div>
                        </div>
                        <a href={`tel:${p.phone}`} className="btn-ghost btn-sm"><Phone size={13} /> {p.phone}</a>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="card">
                <h2 className="mb-4 font-bold text-navy-900">Where new patients come from</h2>
                <Bars rows={patients.data.referralSources.map((r) => ({ label: r.name, value: r.count, color: "var(--color-gold-500)" }))} />
              </div>

              <div className="card">
                <h2 className="mb-4 font-bold text-navy-900">Age groups</h2>
                <Bars rows={patients.data.ageGroups.map((a) => ({ label: a.bucket, value: a.count, color: "var(--color-navy-600)" }))} />
              </div>

              <div className="card">
                <h2 className="mb-4 font-bold text-navy-900">Gender</h2>
                <Bars rows={patients.data.gender.map((g) => ({ label: label(g.gender), value: g.count }))} />
              </div>

              <div className="card">
                <h2 className="mb-4 font-bold text-navy-900">Patient type</h2>
                <Bars rows={patients.data.patientTypes.map((t) => ({ label: label(t.type), value: t.count, color: "var(--color-gold-500)" }))} />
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
            <div className="space-y-5">
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
                <Stat label="Avg pain relief" value={d.avgPainReduction === null ? "—" : `${d.avgPainReduction > 0 ? "−" : ""}${Math.abs(d.avgPainReduction)} pts`} hint={d.avgPainBefore !== null ? `${d.avgPainBefore} → ${d.avgPainAfter} / 10` : undefined} tone="success" />
                <Stat label="Sessions w/ relief" value={`${d.reliefRate}%`} hint={`of ${d.sessionsMeasured} measured`} />
                <Stat label="Plans completed" value={d.completedPlans} hint={`${d.goalsMetRate}% met goals`} tone="navy" />
                <Stat label="Progress rating" value={d.avgProgressRating === null ? "—" : `${d.avgProgressRating} / 5`} hint={`${d.sessionsCompleted} sessions`} />
                <Stat label="Daily improving" value={dailyCheck.entries ? `${dailyCheck.improvingRate}%` : "—"} hint={`${dailyCheck.entries} check-ins`} tone="gold" />
              </div>

              <div className="grid gap-5 lg:grid-cols-2">
                <div className="card">
                  <h2 className="mb-4 font-bold text-navy-900">Treatment outcomes</h2>
                  <Bars rows={[
                    { label: "Goals met", value: d.outcomes.goalsMet, color: "#059669" },
                    { label: "Partially met", value: d.outcomes.partiallyMet, color: "var(--color-gold-500)" },
                    { label: "Not met", value: d.outcomes.notMet, color: "#e11d48" },
                    { label: "Discontinued", value: d.outcomes.discontinued, color: "#64748b" },
                    { label: "Not recorded", value: d.outcomes.notRecorded, color: "#d6e0ee" },
                  ]} />
                </div>

                <div className="card">
                  <h2 className="mb-4 font-bold text-navy-900">Daily check-ins</h2>
                  <Bars rows={[
                    { label: "Improved", value: dailyCheck.improved, color: "#059669" },
                    { label: "Same", value: dailyCheck.same, color: "#64748b" },
                    { label: "Worse", value: dailyCheck.worse, color: "#e11d48" },
                  ]} />
                </div>

                <div className="card lg:col-span-2">
                  <h2 className="mb-3 font-bold text-navy-900">Outcomes by physiotherapist</h2>
                  <div className="overflow-x-auto">
                    <table className="table">
                      <thead><tr><th>Physiotherapist</th><th>Sessions</th><th>Pain relief</th><th>Relief rate</th><th>Avg rating</th></tr></thead>
                      <tbody>
                        {!d.byTherapist.length ? (
                          <tr><td colSpan={5} className="text-center text-muted py-6">No completed sessions in this period.</td></tr>
                        ) : d.byTherapist.map((t) => (
                          <tr key={t.therapistId}>
                            <td className="font-semibold text-navy-900">{t.name}</td>
                            <td>{t.sessions}</td>
                            <td>{t.avgReduction === null ? "—" : `${t.avgReduction > 0 ? "↓" : "↑"} ${Math.abs(t.avgReduction)} pts`}</td>
                            <td><span className="badge badge-success">{t.reliefRate}%</span></td>
                            <td>{t.avgRating === null ? "—" : `${t.avgRating} / 5`}</td>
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
            <div className="space-y-5">
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <Stat label="Visits" value={d.totalVisits} hint={d.busiestDay ? `Busiest: ${d.busiestDay}${d.busiestHour !== null ? ` · ${hourLong(d.busiestHour)}` : ""}` : undefined} tone="navy" />
                <Stat label="Slots used" value={`${d.slotFillRate}%`} hint={`${d.slotsBooked} booked · ${d.slotsUnused} unused`} tone="gold" />
                <Stat label="Home visits" value={`${d.homeVisitShare}%`} hint="of all visits" />
                <Stat label="Avg session" value={d.avgSessionMinutes === null ? "—" : `${Math.round(d.avgSessionMinutes)} min`} hint={`${d.sessionsTimed} timed`} />
              </div>

              <div className="card">
                <h2 className="mb-1 font-bold text-navy-900">Busy times heatmap</h2>
                <p className="mb-4 text-xs text-muted">Visits by weekday and hour. Darker cells indicate peak clinic hours.</p>
                {!d.heatmap.hours.length ? <Empty>No visits in this period.</Empty> : (
                  <div className="overflow-x-auto pb-1">
                    <div className="min-w-[600px] space-y-1.5">
                      <div className="grid gap-1.5" style={{ gridTemplateColumns: `3rem repeat(${d.heatmap.hours.length}, minmax(0, 1fr))` }}>
                        <div />
                        {d.heatmap.hours.map((h) => (
                          <div key={h} className="text-center text-[10px] font-bold text-muted">{hourLabel(h)}</div>
                        ))}
                      </div>
                      {d.heatmap.days.map((day) => (
                        <div key={day} className="grid items-center gap-1.5" style={{ gridTemplateColumns: `3rem repeat(${d.heatmap.hours.length}, minmax(0, 1fr))` }}>
                          <div className="text-xs font-semibold text-navy-700">{day}</div>
                          {d.heatmap.hours.map((h) => {
                            const n = countAt(day, h);
                            const ratio = n / maxCell;
                            return (
                              <div
                                key={h}
                                title={`${day} ${hourLong(h)}: ${n} visits`}
                                className="flex h-8 items-center justify-center rounded-lg text-[11px] font-bold transition"
                                style={{
                                  backgroundColor: n ? `rgba(23, 59, 105, ${(0.14 + 0.86 * ratio).toFixed(2)})` : "#eef2f8",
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

              <div className="grid gap-5 lg:grid-cols-2">
                <div className="card">
                  <h2 className="mb-4 font-bold text-navy-900">Visits by weekday</h2>
                  <Bars rows={d.perDay.map((x) => ({ label: x.day, value: x.count, color: "var(--color-navy-600)" }))} />
                </div>
                <div className="card">
                  <h2 className="mb-4 font-bold text-navy-900">Visit types</h2>
                  <Bars rows={d.byType.map((t) => ({ label: label(t.type), value: t.count, color: "var(--color-gold-500)" }))} />
                </div>
                <div className="card lg:col-span-2">
                  <h2 className="mb-3 font-bold text-navy-900">No-shows &amp; cancellations by physiotherapist</h2>
                  <div className="overflow-x-auto">
                    <table className="table">
                      <thead><tr><th>Physiotherapist</th><th>Visits</th><th>Completed</th><th>No-show rate</th><th>Cancel rate</th></tr></thead>
                      <tbody>
                        {d.perTherapist.map((t) => (
                          <tr key={t.therapistId}>
                            <td className="font-semibold text-navy-900">{t.name}</td>
                            <td>{t.visits}</td>
                            <td>{t.completed}</td>
                            <td><span className={t.noShowRate >= 10 ? "badge badge-danger" : "badge badge-neutral"}>{t.noShowRate}%</span></td>
                            <td><span className={t.cancelRate >= 15 ? "badge badge-danger" : "badge badge-neutral"}>{t.cancelRate}%</span></td>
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

      {/* ── FINANCE DEEP-DIVE TAB ── */}
      {tab === "finance" && (
        finance.isLoading ? <Spinner /> : finance.error ? <ErrorText error={finance.error} /> : finance.data ? (() => {
          const d = finance.data;
          return (
            <div className="space-y-5">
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

              <div className="grid gap-5 lg:grid-cols-2">
                <div className="card">
                  <h2 className="mb-4 font-bold text-navy-900">Billed vs collected</h2>
                  <Bars rows={[
                    { label: `Billed (${d.invoicesIssued} invoices)`, value: d.billed, display: inr(d.billed), color: "var(--color-navy-600)" },
                    { label: "Collected", value: d.collected, display: inr(d.collected), color: "#059669" },
                    { label: "Still due", value: d.stillDue, display: inr(d.stillDue), color: "#e11d48" },
                  ]} />
                </div>
                <div className="card">
                  <h2 className="mb-4 font-bold text-navy-900">Payment methods</h2>
                  <Bars rows={d.paymentMethods.map((m) => ({ label: `${label(m.method)} (${m.count})`, value: m.total, display: `${inr(m.total)} · ${m.share}%`, color: "var(--color-gold-500)" }))} />
                </div>
                <div className="card lg:col-span-2 grid grid-cols-1 gap-4 sm:grid-cols-3">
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
  );
}
