"use client";

import { useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  CalendarOff,
  Check,
  Plus,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { Empty, ErrorText, Field, Modal, PageHeader, ProgressBar, Spinner, Stat, StatusBadge, Tabs } from "@/components/ui";
import { MuiDatePicker, MuiSelect } from "@/components/mui-controls";
import { useFeedback } from "@/components/providers";
import { RoleGuard } from "@/components/role-guard";
import { api } from "@/lib/api";
import { hasRole, useAuth } from "@/lib/auth-store";
import { date as fmtDate, today } from "@/lib/format";
import { refresh } from "@/lib/invalidate";
import { useListState } from "@/lib/list-state";
import { qk } from "@/lib/query-keys";
import type { Therapist } from "@/lib/types";

interface LeaveBalance {
  year: number;
  allowance: number | null;
  used: number;
  pending: number;
  left: number | null;
}

interface LeaveRow {
  id: string;
  therapistId: string;
  therapistName?: string;
  startDate: string;
  endDate: string;
  halfDay: "AM" | "PM" | null;
  days: number;
  paidDays?: number;
  unpaidDays?: number;
  reason: string | null;
  status: "PENDING" | "APPROVED" | "REJECTED";
  createdAt: string;
  balance?: LeaveBalance;
  conflicts?: { id: string; appointmentNo: string; startAt: string }[];
}

interface MyLeaveRes {
  balance: LeaveBalance;
  workingDays: string[];
  leaves: LeaveRow[];
}

interface BalanceRow extends LeaveBalance {
  therapistId: string;
  name: string;
}

function fmtRange(l: LeaveRow) {
  const s = fmtDate(`${l.startDate.slice(0, 10)}T12:00:00Z`);
  const e = fmtDate(`${l.endDate.slice(0, 10)}T12:00:00Z`);
  if (l.startDate.slice(0, 10) === l.endDate.slice(0, 10)) {
    return l.halfDay ? `${s} (${l.halfDay} half-day)` : s;
  }
  return `${s} – ${e}`;
}

export default function LeavePage() {
  const user = useAuth((s) => s.user);
  const isAdmin = hasRole(user, "ADMIN");
  const isPhysio = user?.role === "PHYSIOTHERAPIST";
  const thisYear = Number(today().slice(0, 4));
  const [year, setYear] = useListState("leave", "year", thisYear);
  const [tab, setTab] = useListState<"requests" | "balances" | "me">("leave", "tab", isAdmin ? "requests" : "me");
  const [reqFilter, setReqFilter] = useListState<"PENDING" | "ALL">("leave", "filter", "PENDING");
  const [applying, setApplying] = useState(false);
  const [recordingFor, setRecordingFor] = useState(false);
  const [editingAllowance, setEditingAllowance] = useState<BalanceRow | null>(null);

  const qc = useQueryClient();

  const myLeave = useQuery({
    queryKey: qk.leave.me(year),
    placeholderData: keepPreviousData,
    queryFn: () => api.get<MyLeaveRes>("/leave/me", { year }),
    enabled: isPhysio && tab === "me",
  });

  const requests = useQuery({
    queryKey: qk.leave.requests(reqFilter, year),
    placeholderData: keepPreviousData,
    queryFn: () => api.get<LeaveRow[]>("/leave/requests", { status: reqFilter, year }),
    enabled: isAdmin && tab === "requests",
  });

  const pendingCount = useQuery({
    queryKey: qk.leave.pendingCount(),
    queryFn: () => api.get<{ id: string }[]>("/leave/requests", { status: "PENDING" }),
    enabled: isAdmin,
  });

  const balances = useQuery({
    queryKey: qk.leave.balances(year),
    placeholderData: keepPreviousData,
    queryFn: () => api.get<{ year: number; rows: BalanceRow[] }>("/leave/balances", { year }),
    enabled: isAdmin && tab === "balances",
  });

  const decide = useMutation({
    mutationFn: ({ id, status }: { id: string; status: "APPROVED" | "REJECTED" }) =>
      api.post(`/leave/${id}/decide`, { status }),
    meta: { successMessage: "Leave decision saved." },
    onSuccess: () => refresh(qc, "leave"),
  });

  const cancel = useMutation({
    mutationFn: (id: string) => api.post(`/leave/${id}/cancel`),
    meta: { successMessage: "Leave request cancelled." },
    onSuccess: () => refresh(qc, "leave"),
  });

  return (
    <RoleGuard anyOf={["leave.me", "leave.manage"]}>
    <div className="space-y-5 animate-fade-in">
      <PageHeader
        title="Leave management"
        subtitle="Yearly leave allowances, applications, and approvals."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="w-28">
              <MuiSelect
                value={String(year)}
                onChange={(v) => setYear(Number(v))}
                options={[thisYear - 1, thisYear, thisYear + 1].map((y) => ({ value: String(y), label: String(y) }))}
              />
            </div>
            {isPhysio && (
              <button className="btn-gold" onClick={() => setApplying(true)}>
                <Plus size={16} /> Apply for leave
              </button>
            )}
            {isAdmin && (
              <button className="btn-primary" onClick={() => setRecordingFor(true)}>
                <Plus size={16} /> Record leave
              </button>
            )}
          </div>
        }
      />

      {isAdmin && (
        <Tabs
          value={tab}
          onChange={setTab}
          options={[
            { value: "requests", label: "Requests inbox", icon: CalendarOff, count: pendingCount.data?.length ?? 0 },
            { value: "balances", label: "Yearly allowances", icon: Wallet },
            ...(isPhysio ? [{ value: "me" as const, label: "My leave", icon: Users }] : []),
          ]}
        />
      )}

      <ErrorText error={decide.error ?? cancel.error} />

      {/* ── PHYSIO: MY LEAVE ── */}
      {isPhysio && tab === "me" && (
        <div className="space-y-5">
          {myLeave.isLoading ? (
            <Spinner />
          ) : myLeave.error ? (
            <ErrorText error={myLeave.error} />
          ) : myLeave.data ? (
            <>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Stat label="Yearly allowance" value={myLeave.data.balance.allowance ?? "Not set"} tone="navy" hint={`${year}`} />
                <Stat label="Used" value={myLeave.data.balance.used} tone="default" />
                <Stat label="Pending" value={myLeave.data.balance.pending} tone="warning" />
                <Stat label="Remaining" value={myLeave.data.balance.left ?? "—"} tone={myLeave.data.balance.left !== null && myLeave.data.balance.left < 0 ? "danger" : "success"} />
              </div>

              <div className="card">
                <div className="mb-3 flex items-center justify-between">
                  <h2 className="font-bold text-navy-900">My leave requests ({year})</h2>
                  <button className="btn-ghost btn-sm" onClick={() => setApplying(true)}>
                    <Plus size={14} /> New request
                  </button>
                </div>
                {!myLeave.data.leaves.length ? (
                  <Empty icon={CalendarOff}>No leave requests for {year}.</Empty>
                ) : (
                  <div className="divide-y divide-[#edf0f5]">
                    {myLeave.data.leaves.map((l) => (
                      <div key={l.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-navy-900">{fmtRange(l)}</span>
                            <span className="badge badge-neutral">{l.days} day{l.days === 1 ? "" : "s"}</span>
                            <StatusBadge status={l.status} />
                          </div>
                          {l.reason && <p className="mt-0.5 text-xs text-muted">{l.reason}</p>}
                          {(l.unpaidDays ?? 0) > 0 && (
                            <p className="mt-0.5 text-xs font-medium text-rose-600">{l.unpaidDays} unpaid day(s)</p>
                          )}
                        </div>
                        {l.status === "PENDING" && (
                          <button
                            className="btn-ghost btn-sm self-start text-rose-600 hover:bg-rose-50 sm:self-center"
                            disabled={cancel.isPending}
                            onClick={() => cancel.mutate(l.id)}
                          >
                            Withdraw
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          ) : null}
        </div>
      )}

      {/* ── ADMIN: REQUESTS INBOX ── */}
      {isAdmin && tab === "requests" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <button
              className={reqFilter === "PENDING" ? "chip chip-active" : "chip"}
              onClick={() => setReqFilter("PENDING")}
            >
              Waiting approval {pendingCount.data?.length ? `(${pendingCount.data.length})` : ""}
            </button>
            <button
              className={reqFilter === "ALL" ? "chip chip-active" : "chip"}
              onClick={() => setReqFilter("ALL")}
            >
              All {year} leave
            </button>
          </div>

          {requests.isLoading ? (
            <Spinner />
          ) : requests.error ? (
            <ErrorText error={requests.error} />
          ) : !requests.data?.length ? (
            <div className="card">
              <Empty icon={CalendarOff}>
                {reqFilter === "PENDING" ? "No leave requests waiting for approval." : `No leave recorded for ${year}.`}
              </Empty>
            </div>
          ) : (
            <div className="grid gap-4 lg:grid-cols-2">
              {requests.data.map((l) => (
                <div key={l.id} className="card flex flex-col justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <h3 className="text-base font-bold text-navy-900">{l.therapistName ?? "Physiotherapist"}</h3>
                        <p className="text-sm font-medium text-navy-700">{fmtRange(l)}</p>
                      </div>
                      <StatusBadge status={l.status} />
                    </div>
                    <div className="mt-2 flex flex-wrap gap-2 text-xs text-muted">
                      <span className="badge badge-neutral">{l.days} day{l.days === 1 ? "" : "s"}</span>
                      {l.balance && l.balance.allowance !== null && (
                        <span className="badge badge-gold">
                          {l.balance.left} of {l.balance.allowance} left
                        </span>
                      )}
                      {(l.unpaidDays ?? 0) > 0 && (
                        <span className="badge badge-danger">{l.unpaidDays} unpaid</span>
                      )}
                    </div>
                    {l.reason && <p className="mt-2 rounded-xl bg-[#f8f9fb] p-2.5 text-xs text-navy-700">{l.reason}</p>}
                    {l.conflicts && l.conflicts.length > 0 && (
                      <div className="mt-2 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-800">
                        <AlertTriangle size={15} className="mt-0.5 shrink-0" />
                        <span>
                          <b>{l.conflicts.length} booked appointment{l.conflicts.length === 1 ? "" : "s"}</b> clash with these dates
                          ({l.conflicts.slice(0, 3).map((c) => c.appointmentNo).join(", ")}
                          {l.conflicts.length > 3 ? ` +${l.conflicts.length - 3} more` : ""}).
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap justify-end gap-2 border-t border-[#edf0f5] pt-3">
                    {l.status === "PENDING" ? (
                      <>
                        <button
                          className="btn-ghost btn-sm text-rose-600 hover:bg-rose-50"
                          disabled={decide.isPending}
                          onClick={() => decide.mutate({ id: l.id, status: "REJECTED" })}
                        >
                          <X size={14} /> Reject
                        </button>
                        <button
                          className="btn-primary btn-sm bg-emerald-700 hover:bg-emerald-800"
                          disabled={decide.isPending}
                          onClick={() => decide.mutate({ id: l.id, status: "APPROVED" })}
                        >
                          <Check size={14} /> Approve
                        </button>
                      </>
                    ) : l.status === "APPROVED" ? (
                      <button
                        className="btn-ghost btn-sm text-rose-600 hover:bg-rose-50"
                        disabled={cancel.isPending}
                        onClick={() => cancel.mutate(l.id)}
                      >
                        Cancel leave
                      </button>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ── ADMIN: YEARLY ALLOWANCES ── */}
      {isAdmin && tab === "balances" && (
        <div className="card overflow-hidden p-0 sm:p-0">
          {balances.isLoading ? (
            <Spinner />
          ) : balances.error ? (
            <ErrorText error={balances.error} />
          ) : !balances.data?.rows.length ? (
            <Empty icon={Wallet}>No active physiotherapists found.</Empty>
          ) : (
            <div className="overflow-x-auto">
              <table className="table">
                <thead>
                  <tr>
                    <th>Physiotherapist</th>
                    <th>Allowance</th>
                    <th>Used</th>
                    <th>Pending</th>
                    <th>Remaining</th>
                    <th className="w-40">Usage</th>
                    <th className="text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {balances.data.rows.map((r) => {
                    const pct = r.allowance !== null && r.allowance > 0 ? Math.round((r.used / r.allowance) * 100) : 0;
                    return (
                      <tr key={r.therapistId}>
                        <td className="font-semibold text-navy-900">{r.name}</td>
                        <td className="font-mono text-xs font-bold">{r.allowance ?? "Not set"}</td>
                        <td className="font-mono text-xs">{r.used}</td>
                        <td className="font-mono text-xs text-amber-700">{r.pending}</td>
                        <td className="font-mono text-xs font-bold text-emerald-700">{r.left ?? "—"}</td>
                        <td><ProgressBar percent={pct} color={pct > 90 ? "#e11d48" : undefined} /></td>
                        <td className="text-right">
                          <button className="btn-ghost btn-sm" onClick={() => setEditingAllowance(r)}>
                            Set days
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {applying && <ApplyLeaveModal onClose={() => setApplying(false)} />}
      {recordingFor && <AdminRecordLeaveModal onClose={() => setRecordingFor(false)} />}
      {editingAllowance && (
        <AllowanceModal
          row={editingAllowance}
          year={year}
          onClose={() => setEditingAllowance(null)}
        />
      )}
    </div>
    </RoleGuard>
  );
}

function ApplyLeaveModal({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState({ startDate: today(), endDate: today(), halfDay: "", reason: "" });
  const isSingle = f.startDate === f.endDate;

  const submit = useMutation({
    meta: { successMessage: "Leave request submitted!" },
    mutationFn: () =>
      api.post("/leave/me", {
        startDate: f.startDate,
        endDate: f.endDate,
        halfDay: isSingle && f.halfDay ? f.halfDay : null,
        reason: f.reason.trim() || undefined,
      }),
    onSuccess: () => {
      refresh(qc, "leave");
      onClose();
    },
  });

  return (
    <Modal open onClose={onClose} title="Apply for leave">
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="From *">
            <MuiDatePicker
              value={f.startDate}
              onChange={(v) => {
                if (!v) return;
                setF((prev) => ({ ...prev, startDate: v, endDate: prev.endDate < v ? v : prev.endDate }));
              }}
            />
          </Field>
          <Field label="To *">
            <MuiDatePicker
              value={f.endDate}
              min={f.startDate}
              onChange={(v) => v && setF({ ...f, endDate: v })}
            />
          </Field>
        </div>

        {isSingle && (
          <Field label="Duration">
            <div className="flex flex-wrap gap-2">
              {[{ v: "", l: "Full day" }, { v: "AM", l: "Morning half (AM)" }, { v: "PM", l: "Afternoon half (PM)" }].map((o) => (
                <button
                  key={o.v || "full"}
                  type="button"
                  onClick={() => setF({ ...f, halfDay: o.v })}
                  className={f.halfDay === o.v ? "chip chip-active" : "chip"}
                >
                  {o.l}
                </button>
              ))}
            </div>
          </Field>
        )}

        <Field label="Reason">
          <textarea
            className="input"
            rows={3}
            placeholder="Optional note for your admin…"
            value={f.reason}
            onChange={(e) => setF({ ...f, reason: e.target.value })}
          />
        </Field>
        <ErrorText error={submit.error} />
        <div className="flex justify-end gap-2">
          <button className="btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={!f.startDate || !f.endDate || submit.isPending} onClick={() => submit.mutate()}>
            {submit.isPending ? "Submitting…" : "Submit request"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

function AdminRecordLeaveModal({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const { notify } = useFeedback();
  const therapists = useQuery({ queryKey: qk.therapists.list(), queryFn: () => api.get<Therapist[]>("/therapists") });
  const [f, setF] = useState({ therapistId: "", startDate: today(), endDate: today(), halfDay: "", reason: "" });
  const isSingle = f.startDate === f.endDate;

  const submit = useMutation({
    meta: { successMessage: "Leave request submitted!" },
    mutationFn: () =>
      api.post<{ conflicts?: { appointmentNo: string }[] }>("/leave", {
        therapistId: f.therapistId,
        startDate: f.startDate,
        endDate: f.endDate,
        halfDay: isSingle && f.halfDay ? f.halfDay : null,
        reason: f.reason.trim() || undefined,
      }),
    onSuccess: (r) => {
      refresh(qc, "leave");
      if (r.conflicts?.length) {
        notify(`Leave recorded. ${r.conflicts.length} appointment(s) need rescheduling: ${r.conflicts.map((c) => c.appointmentNo).join(", ")}`, "warning");
      } else {
        notify("Leave recorded and approved.");
      }
      onClose();
    },
  });

  return (
    <Modal open onClose={onClose} title="Record approved leave">
      <div className="space-y-4">
        <Field label="Physiotherapist *">
          <MuiSelect
            value={f.therapistId}
            onChange={(v) => setF({ ...f, therapistId: v })}
            placeholder="Select physiotherapist…"
            options={[
              { value: "", label: "Select physiotherapist…" },
              ...(therapists.data?.map((t) => ({ value: t.id, label: t.user.name })) ?? []),
            ]}
          />
        </Field>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="From *">
            <MuiDatePicker
              value={f.startDate}
              onChange={(v) => v && setF((p) => ({ ...p, startDate: v, endDate: p.endDate < v ? v : p.endDate }))}
            />
          </Field>
          <Field label="To *">
            <MuiDatePicker
              value={f.endDate}
              min={f.startDate}
              onChange={(v) => v && setF({ ...f, endDate: v })}
            />
          </Field>
        </div>
        {isSingle && (
          <Field label="Duration">
            <div className="flex flex-wrap gap-2">
              {[{ v: "", l: "Full day" }, { v: "AM", l: "Morning half (AM)" }, { v: "PM", l: "Afternoon half (PM)" }].map((o) => (
                <button key={o.v || "full"} type="button" onClick={() => setF({ ...f, halfDay: o.v })} className={f.halfDay === o.v ? "chip chip-active" : "chip"}>
                  {o.l}
                </button>
              ))}
            </div>
          </Field>
        )}
        <Field label="Reason">
          <input className="input" value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} />
        </Field>
        <ErrorText error={submit.error} />
        <div className="flex justify-end gap-2">
          <button className="btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={!f.therapistId || submit.isPending} onClick={() => submit.mutate()}>
            {submit.isPending ? "Saving…" : "Approve & save"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

function AllowanceModal({ row, year, onClose }: { row: BalanceRow; year: number; onClose: () => void }) {
  const qc = useQueryClient();
  const [days, setDays] = useState(String(row.allowance ?? 12));

  const save = useMutation({
    mutationFn: () => api.put("/leave/allowance", { therapistId: row.therapistId, year, days: Number(days) }),
    meta: { successMessage: "Leave allowance updated!" },
    onSuccess: () => {
      refresh(qc, "leave");
      onClose();
    },
  });

  return (
    <Modal open onClose={onClose} title={`Leave allowance · ${row.name}`}>
      <div className="space-y-4">
        <Field label={`Allowed days in ${year}`} hint="Supports half-days (e.g. 12.5)">
          <input
            type="number"
            min={0}
            max={365}
            step={0.5}
            className="input"
            value={days}
            onChange={(e) => setDays(e.target.value)}
          />
        </Field>
        <ErrorText error={save.error} />
        <div className="flex justify-end gap-2">
          <button className="btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={save.isPending} onClick={() => save.mutate()}>
            {save.isPending ? "Saving…" : "Save allowance"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
