"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Search,
  UserPlus,
  X,
} from "lucide-react";
import { Avatar, Empty, ErrorText, Modal, PageHeader, ProgressBar, Spinner, StatusBadge, Tabs } from "@/components/ui";
import { MuiCheckbox, MuiDatePicker, MuiSelect } from "@/components/mui-controls";
import { useFeedback } from "@/components/providers";
import { RoleGuard } from "@/components/role-guard";
import { api } from "@/lib/api";
import { addDays, date as fmtDate, fullName, label, time, today } from "@/lib/format";
import { refresh } from "@/lib/invalidate";
import { qk } from "@/lib/query-keys";
import { useDebounced } from "@/lib/use-debounced";
import type { Patient } from "@/lib/types";

type VisitType = "INITIAL_CONSULTATION" | "FOLLOW_UP_CONSULTATION" | "THERAPY_SESSION";

interface PlannerTherapist {
  id: string;
  name: string;
  colorTag: string | null;
  homeVisits: boolean;
  onLeave: boolean;
  slots: { total: number; free: number; booked: number; blocked: number };
  full: boolean;
}

interface PlannerSlot {
  id: string;
  therapistId: string;
  startAt: string;
  endAt: string;
  status: "AVAILABLE" | "BOOKED" | "BLOCKED";
}

interface PlannerAppt {
  id: string;
  appointmentNo: string;
  type: string;
  status: string;
  source: string;
  startAt: string;
  endAt: string;
  therapistId: string;
  needsMove: boolean;
  patient: { id: string; patientCode: string; firstName: string; lastName: string | null; phone: string };
  treatmentPlan: { id: string; title: string; planNo: string } | null;
}

interface PlannerCandidate {
  patient: { id: string; patientCode: string; firstName: string; lastName: string | null; phone: string };
  category: string;
  lastVisitAt: string | null;
  completedVisits: number;
  plan: { id: string; planNo: string; title: string; frequencyPerWeek: number; prescribedSessions: number; sessionsBooked: number; full: boolean } | null;
  package: { id: string; name: string; remaining: number; expiryDate: string } | null;
  type: VisitType;
  therapistId: string | null;
  therapistOnLeave: boolean;
  regularTherapistId: string | null;
  regularTherapistName: string | null;
  regularAway: boolean;
  regularAwayReason: string | null;
  covering: boolean;
  usualTime: string | null;
  suggestedSlotId: string | null;
  suggestedIsUsual: boolean;
}

interface PlannerRes {
  date: string;
  therapists: PlannerTherapist[];
  slots: PlannerSlot[];
  appointments: PlannerAppt[];
  toPlan: PlannerCandidate[];
}

interface DraftChoice {
  selected: boolean;
  therapistId: string;
  slotId: string;
  type: VisitType;
  usePackage: boolean;
}

interface BookResult {
  booked: number;
  failed: number;
  results: { patientId: string; slotId: string; ok: boolean; appointmentNo?: string; error?: string }[];
}

export default function PlannerPage() {
  const qc = useQueryClient();
  const { notify } = useFeedback();
  const [day, setDay] = useState(addDays(today(), 1));
  const [therapistFilter, setTherapistFilter] = useState("");
  const [extraIds, setExtraIds] = useState<string[]>([]);
  const [tab, setTab] = useState<"plan" | "booked">("plan");
  const [drafts, setDrafts] = useState<Record<string, DraftChoice>>({});
  const [addingPatient, setAddingPatient] = useState(false);
  const [lastResult, setLastResult] = useState<BookResult | null>(null);

  const q = useQuery({
    // No placeholder on purpose: another day's plan must never be booked by mistake.
    queryKey: qk.planner(day, therapistFilter, extraIds.join(",")),
    queryFn: () =>
      api.get<PlannerRes>("/planner", {
        date: day,
        therapistId: therapistFilter || undefined,
        include: extraIds.length ? extraIds.join(",") : undefined,
      }),
  });

  const d = q.data;
  const isPast = day < today();

  const slotsByTherapist = useMemo(() => {
    const map = new Map<string, PlannerSlot[]>();
    const now = Date.now();
    for (const s of d?.slots ?? []) {
      if (s.status !== "AVAILABLE" || new Date(s.startAt).getTime() <= now) continue;
      const list = map.get(s.therapistId) ?? [];
      list.push(s);
      map.set(s.therapistId, list);
    }
    return map;
  }, [d?.slots]);

  const choiceFor = (c: PlannerCandidate): DraftChoice => {
    const existing = drafts[c.patient.id];
    if (existing) return existing;
    return {
      selected: !!c.suggestedSlotId && !!c.therapistId,
      therapistId: c.therapistId ?? "",
      slotId: c.suggestedSlotId ?? "",
      type: c.type,
      usePackage: !!c.package,
    };
  };

  const updateChoice = (c: PlannerCandidate, patch: Partial<DraftChoice>) => {
    const cur = choiceFor(c);
    setDrafts((prev) => ({
      ...prev,
      [c.patient.id]: { ...cur, ...patch },
    }));
  };

  const selectedItems = useMemo(() => {
    if (!d) return [];
    return d.toPlan
      .map((c) => ({ c, ch: choiceFor(c) }))
      .filter(({ ch }) => ch.selected && ch.slotId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d, drafts]);

  const needsMoveCount = d?.appointments.filter((a) => a.needsMove).length ?? 0;

  const bookBatch = useMutation({
    mutationFn: () =>
      api.post<BookResult>("/planner/book", {
        items: selectedItems.map(({ c, ch }) => ({
          patientId: c.patient.id,
          slotId: ch.slotId,
          type: ch.type,
          treatmentPlanId: ch.type === "THERAPY_SESSION" && c.plan ? c.plan.id : undefined,
          patientPackageId: ch.usePackage && ch.type === "THERAPY_SESSION" && c.package ? c.package.id : undefined,
        })),
      }),
    onSuccess: (res) => {
      setLastResult(res);
      setDrafts({});
      refresh(qc, "appointments");
      if (res.failed > 0) {
        notify(`Booked ${res.booked} visit(s), ${res.failed} could not be booked.`, "warning");
      } else {
        notify(`Booked ${res.booked} visit${res.booked === 1 ? "" : "s"} successfully!`);
      }
    },
  });

  const therapistName = (id: string) => d?.therapists.find((t) => t.id === id)?.name ?? "Physiotherapist";

  return (
    <RoleGuard permission="planner.use">
    <div className="space-y-5 animate-fade-in">
      <PageHeader
        title="Day planner"
        subtitle={`${fmtDate(`${day}T12:00:00Z`)} · Replace the whiteboard: review capacity and batch-book regular patients.`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button className="btn-ghost btn-sm" onClick={() => { setDay(addDays(day, -1)); setDrafts({}); setLastResult(null); }} aria-label="Previous day">
              <ChevronLeft size={15} />
            </button>
            <button className="btn-ghost btn-sm" onClick={() => { setDay(today()); setDrafts({}); setLastResult(null); }}>Today</button>
            <button className="btn-ghost btn-sm" onClick={() => { setDay(addDays(today(), 1)); setDrafts({}); setLastResult(null); }}>Tomorrow</button>
            <div className="w-40">
              <MuiDatePicker
                value={day}
                onChange={(v) => {
                  if (!v) return;
                  setDay(v);
                  setDrafts({});
                  setLastResult(null);
                }}
              />
            </div>
            <button className="btn-ghost btn-sm" onClick={() => { setDay(addDays(day, 1)); setDrafts({}); setLastResult(null); }} aria-label="Next day">
              <ChevronRight size={15} />
            </button>
          </div>
        }
      />

      {/* Therapist Capacity Strip */}
      {d && d.therapists.length > 0 && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {d.therapists.map((t) => {
            const pct = t.slots.total > 0 ? Math.round((t.slots.booked / t.slots.total) * 100) : 0;
            const active = therapistFilter === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTherapistFilter(active ? "" : t.id)}
                className={clsx(
                  "card cursor-pointer text-left transition hover:-translate-y-0.5 hover:border-gold-300",
                  active && "ring-2 ring-gold-500 border-gold-500",
                  t.onLeave && "opacity-70",
                )}
              >
                <div className="flex items-center gap-3">
                  <Avatar name={t.name} color={t.colorTag} size="sm" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-bold text-navy-900">{t.name}</div>
                    <div className="text-[11px] text-muted">
                      {t.onLeave ? "On approved leave" : `${t.slots.free} free · ${t.slots.booked} booked`}
                    </div>
                  </div>
                  {t.onLeave ? (
                    <StatusBadge status="ON_LEAVE" dot={false} />
                  ) : t.full ? (
                    <StatusBadge status="BOOKED" text="Full" dot={false} />
                  ) : (
                    <span className="badge badge-success">{t.slots.free} open</span>
                  )}
                </div>
                <div className="mt-3">
                  <ProgressBar percent={pct} color={t.colorTag} />
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Batch result banner */}
      {lastResult && (
        <div
          className={clsx(
            "flex flex-wrap items-start justify-between gap-3 rounded-2xl border p-4 text-sm",
            lastResult.failed > 0
              ? "border-amber-200 bg-amber-50 text-amber-900"
              : "border-emerald-200 bg-emerald-50 text-emerald-900",
          )}
        >
          <div className="flex items-start gap-2.5">
            {lastResult.failed > 0 ? <AlertTriangle size={18} className="mt-0.5 shrink-0" /> : <CheckCircle2 size={18} className="mt-0.5 shrink-0" />}
            <div>
              <div className="font-bold">
                Booked {lastResult.booked} visit{lastResult.booked === 1 ? "" : "s"}
                {lastResult.failed > 0 ? ` · ${lastResult.failed} could not be booked` : " successfully!"}
              </div>
              {lastResult.failed > 0 && (
                <ul className="mt-1 list-disc pl-4 text-xs">
                  {lastResult.results.filter((r) => !r.ok).map((r) => (
                    <li key={`${r.patientId}-${r.slotId}`}>{r.error}</li>
                  ))}
                </ul>
              )}
            </div>
          </div>
          <button type="button" onClick={() => setLastResult(null)} className="text-current opacity-60 hover:opacity-100">
            <X size={16} />
          </button>
        </div>
      )}

      <ErrorText error={q.error ?? bookBatch.error} />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Tabs
          value={tab}
          onChange={setTab}
          options={[
            { value: "plan", label: "To plan", icon: ClipboardCheck, count: d?.toPlan.length },
            { value: "booked", label: "Already booked", icon: CalendarClock, count: d?.appointments.length },
          ]}
        />
        <div className="flex flex-wrap items-center gap-2">
          {therapistFilter && (
            <button className="btn-ghost btn-sm" onClick={() => setTherapistFilter("")}>
              Clear filter <X size={13} />
            </button>
          )}
          <button className="btn-ghost btn-sm" onClick={() => setAddingPatient(true)}>
            <UserPlus size={14} /> Add patient
          </button>
          {tab === "plan" && !isPast && (
            <button
              className="btn-gold"
              disabled={!selectedItems.length || bookBatch.isPending}
              onClick={() => bookBatch.mutate()}
            >
              <ClipboardCheck size={16} />
              {bookBatch.isPending ? "Booking…" : `Book selected (${selectedItems.length})`}
            </button>
          )}
        </div>
      </div>

      {q.isLoading ? (
        <Spinner text="Loading planner…" />
      ) : !d ? null : tab === "plan" ? (
        <div className="space-y-3">
          {isPast && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs font-medium text-amber-800">
              Viewing a past date. Pick today or a future date to batch-book new visits.
            </div>
          )}

          {!d.toPlan.length ? (
            <div className="card">
              <Empty
                icon={CheckCircle2}
                action={
                  <button className="btn-ghost btn-sm" onClick={() => setAddingPatient(true)}>
                    <UserPlus size={14} /> Add a patient manually
                  </button>
                }
              >
                Everyone in ongoing care is already booked for this day!
              </Empty>
            </div>
          ) : (
            <div className="space-y-3">
              {d.toPlan.map((c) => {
                const ch = choiceFor(c);
                const availSlots = ch.therapistId ? slotsByTherapist.get(ch.therapistId) ?? [] : [];
                return (
                  <div
                    key={c.patient.id}
                    className={clsx(
                      "card transition",
                      ch.selected ? "border-gold-300 bg-cream/60" : "bg-white",
                    )}
                  >
                    <div className="flex flex-col gap-4 lg:flex-row lg:items-center">
                      {/* Checkbox + Patient Info */}
                      <div className="flex min-w-0 flex-1 items-start gap-3">
                        <MuiCheckbox
                          checked={ch.selected}
                          disabled={isPast}
                          onChange={(checked) => updateChoice(c, { selected: checked })}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <Link href={`/patients/${c.patient.id}`} className="font-bold text-navy-900 hover:underline">
                              {fullName(c.patient)}
                            </Link>
                            <span className="font-mono text-[11px] text-muted">{c.patient.patientCode}</span>
                            <StatusBadge status={c.category} dot={false} />
                            {c.covering && (
                              <span className="badge badge-warning">
                                Covering for {c.regularTherapistName}
                              </span>
                            )}
                            {c.regularAway && !c.covering && (
                              <span className="badge badge-danger">
                                Regular physio away
                              </span>
                            )}
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
                            <span>{c.patient.phone}</span>
                            {c.plan && (
                              <span>
                                Plan: <b className="text-navy-700">{c.plan.title}</b> ({c.plan.sessionsBooked}/{c.plan.prescribedSessions})
                              </span>
                            )}
                            {c.usualTime && <span>Usual time: <b className="text-navy-700">{c.usualTime}</b></span>}
                          </div>
                          {c.package && (
                            <div className="mt-1">
                              <MuiCheckbox
                                checked={ch.usePackage}
                                onChange={(checked) => updateChoice(c, { usePackage: checked })}
                                label={<span className="text-xs font-medium text-emerald-700">Use package: {c.package.name} ({c.package.remaining} left)</span>}
                              />
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Controls: Type, Physio, Slot */}
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 lg:w-[560px] lg:shrink-0">
                        <MuiSelect
                          value={ch.type}
                          onChange={(v) => updateChoice(c, { type: v as VisitType })}
                          options={[
                            { value: "THERAPY_SESSION", label: "Therapy session" },
                            { value: "INITIAL_CONSULTATION", label: "Initial consult" },
                            { value: "FOLLOW_UP_CONSULTATION", label: "Follow-up" },
                          ]}
                        />

                        <MuiSelect
                          value={ch.therapistId}
                          placeholder="Choose physio…"
                          onChange={(tid) => {
                            const firstSlot = (slotsByTherapist.get(tid) ?? [])[0]?.id ?? "";
                            updateChoice(c, { therapistId: tid, slotId: firstSlot });
                          }}
                          options={[
                            { value: "", label: "Choose physio…" },
                            ...d.therapists.map((t) => ({
                              value: t.id,
                              label: `${t.name}${t.onLeave ? " (leave)" : ` (${t.slots.free} free)`}`,
                            })),
                          ]}
                        />

                        <MuiSelect
                          value={ch.slotId}
                          error={!ch.slotId && ch.selected}
                          placeholder={availSlots.length ? "Pick time…" : "No free slots"}
                          onChange={(v) => updateChoice(c, { slotId: v, selected: !!v })}
                          options={[
                            { value: "", label: availSlots.length ? "Pick time…" : "No free slots" },
                            ...availSlots.map((s) => {
                              const tStr = time(s.startAt);
                              return {
                                value: s.id,
                                label: `${tStr}${s.id === c.suggestedSlotId && c.suggestedIsUsual ? " ★ usual" : ""}`,
                              };
                            }),
                          ]}
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        /* ── ALREADY BOOKED TAB ── */
        <div className="space-y-3">
          {needsMoveCount > 0 && (
            <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
              <AlertTriangle size={18} className="shrink-0" />
              <span>
                <b>{needsMoveCount} visit{needsMoveCount === 1 ? " is" : "s are"}</b> booked with a physiotherapist who is away today. Reschedule to cover them.
              </span>
            </div>
          )}
          <div className="card overflow-hidden p-0 sm:p-0">
            {!d.appointments.length ? (
              <Empty icon={CalendarClock}>No visits booked for this day yet.</Empty>
            ) : (
              <div className="overflow-x-auto">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Time</th>
                      <th>Patient</th>
                      <th>Physiotherapist</th>
                      <th>Type</th>
                      <th>Status</th>
                      <th className="text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.appointments.map((a) => (
                      <tr key={a.id} className={a.needsMove ? "bg-rose-50/50" : undefined}>
                        <td className="font-mono text-xs font-bold text-navy-900">{time(a.startAt)}</td>
                        <td>
                          <Link href={`/patients/${a.patient.id}`} className="font-semibold text-navy-900 hover:underline">
                            {fullName(a.patient)}
                          </Link>
                          <div className="text-[11px] text-muted">{a.patient.patientCode}</div>
                        </td>
                        <td>
                          <span>{therapistName(a.therapistId)}</span>
                          {a.needsMove && <span className="ml-2 badge badge-danger">Needs move</span>}
                        </td>
                        <td className="text-xs">{label(a.type)}</td>
                        <td><StatusBadge status={a.status} /></td>
                        <td className="text-right">
                          <Link
                            href={a.needsMove ? `/appointments/book?reschedule=${a.id}` : `/appointments/${a.id}`}
                            className={a.needsMove ? "btn-gold btn-sm" : "btn-ghost btn-sm"}
                          >
                            {a.needsMove ? "Move visit" : "Open"}
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      <AddPatientToPlannerModal
        open={addingPatient}
        onClose={() => setAddingPatient(false)}
        existingIds={[...(d?.toPlan.map((c) => c.patient.id) ?? []), ...(d?.appointments.map((a) => a.patient.id) ?? []), ...extraIds]}
        onAdd={(id) => {
          setExtraIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
          setAddingPatient(false);
        }}
      />
    </div>
    </RoleGuard>
  );
}

function AddPatientToPlannerModal({
  open,
  onClose,
  existingIds,
  onAdd,
}: {
  open: boolean;
  onClose: () => void;
  existingIds: string[];
  onAdd: (id: string) => void;
}) {
  const [search, setSearch] = useState("");
  const term = useDebounced(search.trim());
  const q = useQuery({
    // Its own key: this is a search result list, not one patient (it used to share a key shape with one).
    queryKey: qk.patientLite.search(term),
    queryFn: () => api.page<Patient>("/patients", { search: term || undefined, page: 1, limit: 15 }),
    placeholderData: keepPreviousData,
    enabled: open,
  });

  return (
    <Modal open={open} onClose={onClose} title="Add patient to planner">
      <div className="space-y-3">
        <div className="relative">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input
            className="input pl-9"
            placeholder="Search name, phone or patient code…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            autoFocus
          />
        </div>
        <div className="max-h-72 divide-y divide-[#edf0f5] overflow-y-auto rounded-xl border border-[#edf0f5]">
          {q.isLoading ? (
            <Spinner />
          ) : !q.data?.data.length ? (
            <Empty>No matching patients.</Empty>
          ) : (
            q.data.data.map((p) => {
              const already = existingIds.includes(p.id);
              return (
                <div key={p.id} className="flex items-center justify-between gap-2 p-3 text-sm">
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-navy-900">{fullName(p)}</div>
                    <div className="text-xs text-muted">{p.patientCode} · {p.phone}</div>
                  </div>
                  <button
                    className="btn-ghost btn-sm"
                    disabled={already}
                    onClick={() => onAdd(p.id)}
                  >
                    {already ? "On list" : "Add"}
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>
    </Modal>
  );
}
