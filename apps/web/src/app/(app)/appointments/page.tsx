"use client";

import Link from "next/link";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CalendarClock, CalendarPlus, CheckCircle2, ClipboardCheck, Pencil, Trash2 } from "lucide-react";
import { ConfirmDelete, Empty, ErrorText, Field, Modal, PageHeader, Pager, Spinner, StatusBadge } from "@/components/ui";
import { MuiDatePicker, MuiSelect } from "@/components/mui-controls";
import { api } from "@/lib/api";
import { hasRole, useAuth } from "@/lib/auth-store";
import { date, fullName, label, time, today } from "@/lib/format";
import type { Appointment } from "@/lib/types";
import { refresh } from "@/lib/invalidate";
import { staleClass, usePagedQuery } from "@/lib/list-query";
import { useListState } from "@/lib/list-state";
import { qk } from "@/lib/query-keys";

const STATUSES = ["", "SCHEDULED", "CONFIRMED", "CHECKED_IN", "IN_PROGRESS", "COMPLETED", "CANCELLED", "NO_SHOW", "RESCHEDULED"];

export default function AppointmentsPage() {
  const qc = useQueryClient();
  const user = useAuth((s) => s.user);
  const isPatient = user?.role === "PATIENT";
  // Remembered while signed in, so coming back from a visit shows the same day, filter and page.
  const [day, setDay] = useListState("appointments", "day", isPatient ? "" : today());
  const [status, setStatus] = useListState("appointments", "status", "");
  const [page, setPage] = useListState("appointments", "page", 1);
  const [cancelling, setCancelling] = useState<Appointment | null>(null);

  const list = usePagedQuery(
    (pg) => qk.appointments.list({ date: day, status, page: pg, desc: isPatient }),
    (pg) => api.page<Appointment>("/appointments", { date: day || undefined, status: status || undefined, page: pg, sort: isPatient ? "startAt:desc" : undefined }),
    page,
  );

  const act = useMutation({
    mutationFn: ({ id, action }: { id: string; action: string }) => api.patch(`/appointments/${id}/${action}`),
    meta: { successMessage: "Appointment status updated." },
    onSuccess: () => refresh(qc, "appointments"),
  });

  const [deleting, setDeleting] = useState<Appointment | null>(null);
  const remove = useMutation({
    mutationFn: (a: Appointment) => api.del(`/appointments/${a.id}`),
    meta: { successMessage: "Appointment deleted." },
    onSuccess: () => {
      refresh(qc, "appointments");
      setDeleting(null);
    },
  });

  const canManage = hasRole(user, "RECEPTIONIST", "ADMIN");
  const isAdmin = hasRole(user, "ADMIN");
  const isPhysio = hasRole(user, "PHYSIOTHERAPIST");

  const renderActions = (a: Appointment) => {
    const open = ["SCHEDULED", "CONFIRMED"].includes(a.status);
    return (
      <div className="flex flex-wrap justify-end gap-1">
        {(canManage || isPhysio) && open && (
          <button
            className="btn-ghost btn-sm border-emerald-200 text-emerald-700 hover:bg-emerald-50"
            onClick={() => act.mutate({ id: a.id, action: "check-in" })}
          >
            <CheckCircle2 size={13} /> Check in
          </button>
        )}
        {(canManage || isPhysio) && a.status === "NO_SHOW" && (
          <button
            className="btn-ghost btn-sm border-emerald-200 text-emerald-700 hover:bg-emerald-50"
            onClick={() => act.mutate({ id: a.id, action: "check-in" })}
          >
            Mark present
          </button>
        )}
        {isPhysio && a.type.includes("CONSULTATION") && !a.consultation && !["CANCELLED", "NO_SHOW", "RESCHEDULED", "COMPLETED"].includes(a.status) && (
          <Link href={`/consultations/new?appointmentId=${a.id}`} className="btn-gold btn-sm">Consult</Link>
        )}
        {isPhysio && a.therapySession && ["SCHEDULED", "IN_PROGRESS"].includes(a.therapySession.status) && (
          <Link href={`/therapy-sessions?open=${a.therapySession.id}`} className="btn-gold btn-sm">Session</Link>
        )}
        {isPhysio && a.consultation && a.status === "IN_PROGRESS" && (
          <button className="btn-ghost btn-sm" onClick={() => act.mutate({ id: a.id, action: "complete" })}>Complete</button>
        )}
        {(canManage || isPatient) && open && (
          <Link href={`/appointments/book?reschedule=${a.id}`} className="btn-ghost btn-sm">Reschedule</Link>
        )}
        {(canManage || isPatient) && open && (
          <button className="btn-ghost btn-sm text-rose-600 hover:bg-rose-50" onClick={() => setCancelling(a)}>Cancel</button>
        )}
        {canManage && open && (
          <button className="btn-ghost btn-sm" onClick={() => act.mutate({ id: a.id, action: "no-show" })}>No-show</button>
        )}
        {(canManage || isPhysio) && (
          <Link href={`/appointments/${a.id}`} className="btn-ghost btn-sm" title="View / edit appointment">
            <Pencil size={13} /> Edit
          </Link>
        )}
        {(isAdmin || (canManage && !["COMPLETED", "IN_PROGRESS", "CHECKED_IN"].includes(a.status) && !a.consultation)) && (
          <button
            className="btn-ghost btn-sm border-rose-200 text-rose-600 hover:bg-rose-50"
            title="Delete appointment"
            onClick={() => {
              remove.reset();
              setDeleting(a);
            }}
          >
            <Trash2 size={13} />
          </button>
        )}
      </div>
    );
  };

  return (
    <div className="animate-fade-in">
      <PageHeader
        title={isPatient ? "My appointments" : "Appointments"}
        subtitle={list.data ? `${list.data.meta.total} appointment${list.data.meta.total === 1 ? "" : "s"}` : undefined}
        actions={
          <div className="flex flex-wrap gap-2">
            {canManage && (
              <Link href="/planner" className="btn-ghost">
                <ClipboardCheck size={16} /> Day planner
              </Link>
            )}
            {(canManage || isPatient) && (
              <Link href="/appointments/book" className="btn-primary">
                <CalendarPlus size={16} /> Book appointment
              </Link>
            )}
          </div>
        }
      />
      <div className="card">
        <div className="mb-4 flex flex-wrap items-center gap-2.5">
          <div className="w-full sm:w-44">
            <MuiDatePicker
              value={day}
              clearable
              placeholder="All dates"
              onChange={(v) => {
                setDay(v);
                setPage(1);
              }}
            />
          </div>
          {day && (
            <button
              className="btn-ghost btn-sm"
              onClick={() => {
                setDay("");
                setPage(1);
              }}
            >
              All dates
            </button>
          )}
          <div className="w-full sm:w-48">
            <MuiSelect
              value={status}
              placeholder="All statuses"
              onChange={(v) => {
                setStatus(v);
                setPage(1);
              }}
              options={STATUSES.map((s) => ({ value: s, label: s ? label(s) : "All statuses" }))}
            />
          </div>
        </div>

        <ErrorText error={act.error} />

        {list.isLoading ? (
          <Spinner />
        ) : list.error && !list.data ? (
          <ErrorText error={list.error} />
        ) : !list.data?.data.length ? (
          <Empty icon={CalendarClock}>No appointments found for these filters.</Empty>
        ) : (
          <div className={staleClass(list.isPlaceholderData)} aria-busy={list.isPlaceholderData}>
            {/* Tablet / Desktop Table */}
            <div className="hidden table-wrap md:block">
              <table className="table">
                <thead>
                  <tr>
                    <th>When</th>
                    <th>No.</th>
                    {!isPatient && <th>Patient</th>}
                    <th>Therapist</th>
                    <th>Type</th>
                    <th>Status</th>
                    <th className="text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {list.data.data.map((a) => (
                    <tr key={a.id}>
                      <td className="whitespace-nowrap">
                        <div className="font-mono text-xs font-bold text-navy-900">{time(a.startAt)}</div>
                        <div className="text-[11px] text-muted">{date(a.startAt)}</div>
                      </td>
                      <td className="font-mono text-xs text-muted">{a.appointmentNo}</td>
                      {!isPatient && (
                        <td>
                          <Link className="font-semibold text-navy-900 hover:text-gold-700 hover:underline" href={`/patients/${a.patient.id}`}>
                            {fullName(a.patient)}
                          </Link>
                        </td>
                      )}
                      <td className="whitespace-nowrap text-xs">
                        <span className="mr-1.5 inline-block h-2 w-2 rounded-full" style={{ background: a.therapist.colorTag ?? "#c9a14a" }} />
                        {a.therapist.user.name}
                      </td>
                      <td className="text-xs">
                        {label(a.type)}{a.therapySession?.sessionNumber ? ` #${a.therapySession.sessionNumber}` : ""}
                      </td>
                      <td><StatusBadge status={a.status} /></td>
                      <td>{renderActions(a)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile Card List */}
            <div className="divide-y divide-[#edf0f5] md:hidden">
              {list.data.data.map((a) => (
                <div key={a.id} className="space-y-2.5 py-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-bold text-navy-900">{time(a.startAt)}</span>
                        <span className="text-[11px] text-muted">{date(a.startAt)}</span>
                      </div>
                      {!isPatient && (
                        <Link href={`/patients/${a.patient.id}`} className="mt-0.5 block truncate text-sm font-bold text-navy-900 hover:underline">
                          {fullName(a.patient)}
                        </Link>
                      )}
                      <div className="mt-0.5 text-xs text-muted">
                        {a.therapist.user.name} · {label(a.type)}{a.therapySession?.sessionNumber ? ` #${a.therapySession.sessionNumber}` : ""}
                      </div>
                    </div>
                    <StatusBadge status={a.status} />
                  </div>
                  <div className="flex justify-start">{renderActions(a)}</div>
                </div>
              ))}
            </div>
          </div>
        )}
        {list.data && <Pager page={page} totalPages={list.data.meta.totalPages} onChange={setPage} />}
      </div>

      <CancelModal appt={cancelling} onClose={() => setCancelling(null)} />
      <ConfirmDelete
        open={!!deleting}
        title={`Delete ${deleting?.appointmentNo ?? ""}?`}
        message={
          <>
            This permanently removes the {label(deleting?.type).toLowerCase()} for <b>{fullName(deleting?.patient)}</b> on {date(deleting?.startAt)} at {time(deleting?.startAt)} with {deleting?.therapist.user.name}.
            {deleting && (["COMPLETED", "IN_PROGRESS", "CHECKED_IN"].includes(deleting.status) || deleting.consultation) ? (
              <>
                <br /><br /><b className="text-rose-700">This visit already happened.</b> Its consultation / session notes are deleted too, and any package session it used is given back. Treatment plans written from it are kept.
              </>
            ) : (
              <>
                {" "}The time slot becomes free again and any pending reminder is stopped.
                <br /><br />Use <b>Cancel</b> instead if you want to keep a record that the appointment existed.
              </>
            )}
          </>
        }
        onCancel={() => setDeleting(null)}
        onConfirm={() => deleting && remove.mutate(deleting)}
        busy={remove.isPending}
        error={remove.error}
      />
    </div>
  );
}

function CancelModal({ appt, onClose }: { appt: Appointment | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [reason, setReason] = useState("");
  const m = useMutation({
    mutationFn: () => api.post(`/appointments/${appt!.id}/cancel`, { reason }),
    meta: { successMessage: "Appointment cancelled." },
    onSuccess: () => {
      refresh(qc, "appointments");
      setReason("");
      onClose();
    },
  });
  return (
    <Modal open={!!appt} onClose={onClose} title={`Cancel ${appt?.appointmentNo ?? ""}`}>
      <div className="space-y-3">
        <Field label="Reason">
          <textarea className="input" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        <ErrorText error={m.error} />
        <div className="flex justify-end gap-2">
          <button className="btn-ghost" onClick={onClose}>Keep</button>
          <button className="btn-danger" disabled={reason.length < 2 || m.isPending} onClick={() => m.mutate()}>
            Cancel appointment
          </button>
        </div>
      </div>
    </Modal>
  );
}
