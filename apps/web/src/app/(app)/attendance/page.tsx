"use client";

import { useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CalendarCheck2,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock,
  Pencil,
  Trash2,
  Users,
} from "lucide-react";
import { AttendanceWidget, type AttendanceRecord } from "@/components/attendance-widget";
import { Empty, ErrorText, Field, Modal, PageHeader, Spinner, Stat, StatusBadge, Tabs } from "@/components/ui";
import { MuiDatePicker, MuiTimePicker } from "@/components/mui-controls";
import { RoleGuard } from "@/components/role-guard";
import { api } from "@/lib/api";
import { hasRole, useAuth } from "@/lib/auth-store";
import { addDays, date as fmtDate, label, today } from "@/lib/format";
import { refresh } from "@/lib/invalidate";
import { useListState } from "@/lib/list-state";
import { qk } from "@/lib/query-keys";

type AttStatus = "PRESENT" | "LATE" | "ABSENT" | "ON_LEAVE" | "OFF" | "NOT_YET";

interface RegisterRow {
  userId: string;
  name: string;
  role: string;
  expectedStart: string | null;
  status: AttStatus;
  lateBy: number;
  record: AttendanceRecord | null;
}

interface RegisterRes {
  date: string;
  summary: { present: number; late: number; absent: number; notYet: number; onLeave: number; off: number };
  staff: RegisterRow[];
}

interface HistoryDay {
  date: string;
  dayCode: string;
  expectedStart: string | null;
  status: AttStatus;
  lateBy: number;
  workedMinutes: number;
  record: AttendanceRecord | null;
}

interface HistoryRes {
  month: string;
  trackedFrom: string | null;
  user: { id: string; name: string; role: string };
  summary: {
    present: number;
    late: number;
    absent: number;
    onLeave: number;
    off: number;
    workedMinutes: number;
    averageCheckIn: string | null;
  };
  days: HistoryDay[];
}

function fmtMinutes(m: number) {
  if (!m) return "—";
  const h = Math.floor(m / 60);
  const mins = m % 60;
  return h ? `${h}h ${mins}m` : `${mins}m`;
}

function shiftMonth(ym: string, delta: number) {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return d.toISOString().slice(0, 7);
}

function monthLabel(ym: string) {
  return new Date(`${ym}-01T12:00:00Z`).toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
}

export default function AttendancePage() {
  const user = useAuth((s) => s.user);
  const isAdmin = hasRole(user, "ADMIN");
  const [tab, setTab] = useListState<"me" | "team">("attendance", "tab", isAdmin ? "team" : "me");
  const [regDate, setRegDate] = useListState("attendance", "date", today());
  const [month, setMonth] = useListState("attendance", "month", today().slice(0, 7));
  const [historyUser, setHistoryUser] = useState<{ id: string; name: string } | null>(null);
  const [editing, setEditing] = useState<RegisterRow | null>(null);

  const register = useQuery({
    queryKey: qk.attendance.register(regDate),
    queryFn: () => api.get<RegisterRes>("/attendance", { date: regDate }),
    placeholderData: keepPreviousData, // the previous day stays while the next loads
    enabled: isAdmin && tab === "team",
  });

  const targetUserId = historyUser?.id ?? user?.id;
  const history = useQuery({
    queryKey: qk.attendance.history(targetUserId, month),
    queryFn: () => api.get<HistoryRes>("/attendance/history", { month, ...(historyUser ? { userId: historyUser.id } : {}) }),
    placeholderData: keepPreviousData,
    enabled: tab === "me" || !!historyUser,
  });

  return (
    <RoleGuard permission="attendance.me">
    <div className="space-y-5 animate-fade-in">
      <PageHeader
        title="Staff attendance"
        subtitle="Check in when you arrive, track hours, and manage the daily clinic register."
      />

      <AttendanceWidget />

      {isAdmin && (
        <Tabs
          value={tab}
          onChange={(v) => {
            setTab(v);
            if (v === "me") setHistoryUser(null);
          }}
          options={[
            { value: "team", label: "Team register", icon: Users, count: register.data?.summary.absent || undefined },
            { value: "me", label: "My monthly history", icon: CalendarDays },
          ]}
        />
      )}

      {/* ── ADMIN TEAM REGISTER ── */}
      {isAdmin && tab === "team" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <button className="btn-ghost btn-sm" onClick={() => setRegDate(addDays(regDate, -1))} aria-label="Previous day">
                <ChevronLeft size={16} />
              </button>
              <button className="btn-ghost btn-sm" onClick={() => setRegDate(today())}>Today</button>
              <div className="w-40">
                <MuiDatePicker value={regDate} max={today()} onChange={(v) => v && setRegDate(v)} />
              </div>
              <button
                className="btn-ghost btn-sm"
                disabled={regDate >= today()}
                onClick={() => setRegDate(addDays(regDate, 1))}
                aria-label="Next day"
              >
                <ChevronRight size={16} />
              </button>
            </div>
            <span className="text-xs font-semibold text-muted">{fmtDate(`${regDate}T12:00:00Z`)}</span>
          </div>

          {register.isLoading ? (
            <Spinner />
          ) : register.error ? (
            <ErrorText error={register.error} />
          ) : register.data ? (
            <>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                <Stat label="Present" value={register.data.summary.present} tone="success" hint={`${register.data.summary.late} late`} />
                <Stat label="Late" value={register.data.summary.late} tone="warning" />
                <Stat label="Absent" value={register.data.summary.absent} tone="danger" />
                <Stat label="Not yet in" value={register.data.summary.notYet} tone="navy" />
                <Stat label="On leave / Off" value={`${register.data.summary.onLeave} / ${register.data.summary.off}`} />
              </div>

              <div className="card p-0 sm:p-0 overflow-hidden">
                {!register.data.staff.length ? (
                  <Empty icon={Users}>No staff members on the register for this date.</Empty>
                ) : (
                  <>
                    {/* Desktop table */}
                    <div className="hidden overflow-x-auto md:block">
                      <table className="table">
                        <thead>
                          <tr>
                            <th>Staff member</th>
                            <th>Role</th>
                            <th>Expected</th>
                            <th>Check-in</th>
                            <th>Check-out</th>
                            <th>Status</th>
                            <th className="text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody>
                          {register.data.staff.map((s) => (
                            <tr key={s.userId}>
                              <td className="font-semibold text-navy-900">{s.name}</td>
                              <td className="text-muted">{label(s.role)}</td>
                              <td className="font-mono text-xs">{s.expectedStart ?? "—"}</td>
                              <td className="font-mono text-xs font-semibold">
                                {s.record?.checkIn ?? "—"}
                                {s.record?.markedByAdmin && <span className="ml-1 text-[10px] text-gold-700">(edited)</span>}
                              </td>
                              <td className="font-mono text-xs">{s.record?.checkOut ?? "—"}</td>
                              <td>
                                <StatusBadge
                                  status={s.status}
                                  text={s.status === "LATE" ? `Late (${s.lateBy}m)` : undefined}
                                />
                              </td>
                              <td>
                                <div className="flex justify-end gap-1.5">
                                  <button
                                    className="btn-ghost btn-sm"
                                    onClick={() => setEditing(s)}
                                  >
                                    <Pencil size={13} /> Edit
                                  </button>
                                  <button
                                    className="btn-ghost btn-sm"
                                    onClick={() => setHistoryUser({ id: s.userId, name: s.name })}
                                  >
                                    <CalendarDays size={13} /> History
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    {/* Mobile cards */}
                    <div className="divide-y divide-[#edf0f5] md:hidden">
                      {register.data.staff.map((s) => (
                        <div key={s.userId} className="space-y-2 p-4">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="truncate font-semibold text-navy-900">{s.name}</div>
                              <div className="text-xs text-muted">{label(s.role)}{s.expectedStart ? ` · Due ${s.expectedStart}` : ""}</div>
                            </div>
                            <StatusBadge
                              status={s.status}
                              text={s.status === "LATE" ? `Late ${s.lateBy}m` : undefined}
                            />
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="font-mono text-navy-700">
                              In: <b>{s.record?.checkIn ?? "—"}</b> · Out: <b>{s.record?.checkOut ?? "—"}</b>
                            </span>
                            <div className="flex gap-1.5">
                              <button className="btn-ghost btn-sm" onClick={() => setEditing(s)}><Pencil size={12} /> Edit</button>
                              <button className="btn-ghost btn-sm" onClick={() => setHistoryUser({ id: s.userId, name: s.name })}>History</button>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>
            </>
          ) : null}
        </div>
      )}

      {/* ── MONTHLY HISTORY (My history, or Admin viewing a staff member) ── */}
      {(tab === "me" || (isAdmin && historyUser)) && (
        <HistoryView
          data={history.data}
          isLoading={history.isLoading}
          error={history.error}
          month={month}
          onMonth={setMonth}
          backToTeam={isAdmin && historyUser ? () => setHistoryUser(null) : undefined}
        />
      )}

      {editing && (
        <EditAttendanceModal
          row={editing}
          date={regDate}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
    </RoleGuard>
  );
}

function HistoryView({
  data,
  isLoading,
  error,
  month,
  onMonth,
  backToTeam,
}: {
  data?: HistoryRes;
  isLoading: boolean;
  error: unknown;
  month: string;
  onMonth: (m: string) => void;
  backToTeam?: () => void;
}) {
  const thisMonth = today().slice(0, 7);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          {backToTeam && (
            <button className="btn-ghost btn-sm" onClick={backToTeam}>
              <ChevronLeft size={14} /> Back to register
            </button>
          )}
          <h2 className="text-base font-bold text-navy-900">
            {data?.user ? `${data.user.name} · ` : ""}{monthLabel(month)}
          </h2>
        </div>
        <div className="flex items-center gap-1.5">
          <button className="btn-ghost btn-sm" onClick={() => onMonth(shiftMonth(month, -1))} aria-label="Previous month">
            <ChevronLeft size={15} />
          </button>
          <button className="btn-ghost btn-sm" onClick={() => onMonth(thisMonth)}>This month</button>
          <button className="btn-ghost btn-sm" disabled={month >= thisMonth} onClick={() => onMonth(shiftMonth(month, 1))} aria-label="Next month">
            <ChevronRight size={15} />
          </button>
        </div>
      </div>

      {isLoading ? (
        <Spinner />
      ) : error ? (
        <ErrorText error={error} />
      ) : data ? (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <Stat label="Present" value={data.summary.present} tone="success" icon={CalendarCheck2} />
            <Stat label="Late" value={data.summary.late} tone="warning" icon={Clock} />
            <Stat label="Absent" value={data.summary.absent} tone="danger" />
            <Stat label="On leave" value={data.summary.onLeave} />
            <Stat label="Hours worked" value={fmtMinutes(data.summary.workedMinutes)} tone="navy" />
            <Stat label="Avg check-in" value={data.summary.averageCheckIn ?? "—"} tone="gold" />
          </div>

          <div className="card overflow-hidden p-0 sm:p-0">
            {!data.days.length ? (
              <Empty icon={CalendarDays}>No attendance days tracked in this month yet.</Empty>
            ) : (
              <div className="table-wrap border-0 rounded-none">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Expected</th>
                      <th>Check-in</th>
                      <th>Check-out</th>
                      <th>Worked</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.days.map((d) => (
                      <tr key={d.date}>
                        <td className="whitespace-nowrap">
                          <span className="font-semibold text-navy-900">{fmtDate(`${d.date}T12:00:00Z`)}</span>
                          <span className="ml-1.5 text-xs text-muted">{d.dayCode}</span>
                        </td>
                        <td className="font-mono text-xs">{d.expectedStart ?? "—"}</td>
                        <td className="font-mono text-xs font-semibold">
                          {d.record?.checkIn ?? "—"}
                          {d.record?.markedByAdmin && <span className="ml-1 text-[10px] text-gold-700">(admin)</span>}
                        </td>
                        <td className="font-mono text-xs">{d.record?.checkOut ?? "—"}</td>
                        <td className="text-xs text-muted">{fmtMinutes(d.workedMinutes)}</td>
                        <td>
                          <StatusBadge
                            status={d.status}
                            text={d.status === "LATE" ? `Late (${d.lateBy}m)` : undefined}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      ) : null}
    </div>
  );
}

function EditAttendanceModal({ row, date, onClose }: { row: RegisterRow; date: string; onClose: () => void }) {
  const qc = useQueryClient();
  const [checkIn, setCheckIn] = useState(row.record?.checkIn ?? row.expectedStart ?? "09:00");
  const [checkOut, setCheckOut] = useState(row.record?.checkOut ?? "");

  const save = useMutation({
    mutationFn: () => api.put("/attendance", { userId: row.userId, date, checkIn, checkOut: checkOut || null }),
    meta: { successMessage: "Attendance times saved!" },
    onSuccess: () => {
      refresh(qc, "attendance");
      onClose();
    },
  });

  const clear = useMutation({
    mutationFn: () => api.post("/attendance/clear", { userId: row.userId, date }),
    meta: { successMessage: "Attendance entry cleared." },
    onSuccess: () => {
      refresh(qc, "attendance");
      onClose();
    },
  });

  return (
    <Modal open onClose={onClose} title={`Edit attendance · ${row.name}`}>
      <div className="space-y-4">
        <p className="text-xs text-muted">
          Date: <b className="text-navy-900">{fmtDate(`${date}T12:00:00Z`)}</b>
          {row.expectedStart ? ` · Expected start: ${row.expectedStart}` : ""}
        </p>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Check-in time *">
            <MuiTimePicker value={checkIn} onChange={setCheckIn} />
          </Field>
          <Field label="Check-out time">
            <MuiTimePicker value={checkOut} onChange={setCheckOut} />
          </Field>
        </div>
        <ErrorText error={save.error ?? clear.error} />
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
          {row.record ? (
            <button
              type="button"
              className="btn-ghost btn-sm text-rose-600 hover:bg-rose-50"
              disabled={clear.isPending || save.isPending}
              onClick={() => clear.mutate()}
            >
              <Trash2 size={14} /> {clear.isPending ? "Clearing…" : "Clear entry"}
            </button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <button className="btn-ghost" onClick={onClose}>Cancel</button>
            <button className="btn-primary" disabled={!checkIn || save.isPending} onClick={() => save.mutate()}>
              {save.isPending ? "Saving…" : "Save times"}
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
