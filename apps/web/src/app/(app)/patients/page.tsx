"use client";

import Link from "next/link";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { CalendarPlus, Search, Trash2, UserPlus, Users } from "lucide-react";
import { PatientForm } from "@/components/patient-form";
import { Avatar, ConfirmDelete, Empty, ErrorText, Modal, PageHeader, Pager, Spinner, StatusBadge } from "@/components/ui";
import { api } from "@/lib/api";
import { hasRole, useAuth } from "@/lib/auth-store";
import { ageFrom, date, fullName, label } from "@/lib/format";
import type { Patient } from "@/lib/types";
import { refresh } from "@/lib/invalidate";
import { staleClass, usePagedQuery } from "@/lib/list-query";
import { useListState } from "@/lib/list-state";
import { qk } from "@/lib/query-keys";
import { useDebounced } from "@/lib/use-debounced";

export default function PatientsPage() {
  const qc = useQueryClient();
  const user = useAuth((s) => s.user);
  const canDelete = hasRole(user, "ADMIN");
  const canBook = hasRole(user, "ADMIN", "RECEPTIONIST");
  // Search, page and filter are remembered while signed in, so coming back from a patient shows the same list.
  const [search, setSearch] = useListState("patients", "search", "");
  const [page, setPage] = useListState("patients", "page", 1);
  // Physios start on their own regular patients.
  const isPhysio = user?.role === "PHYSIOTHERAPIST";
  const [mine, setMine] = useListState("patients", "mine", isPhysio);
  const term = useDebounced(search.trim());
  const [open, setOpen] = useState(false);
  const [deleting, setDeleting] = useState<Patient | null>(null);
  const { data, isLoading, error, isPlaceholderData } = usePagedQuery(
    (pg) => qk.patients.list({ search: term, page: pg, mine: isPhysio && mine }),
    (pg) => api.page<Patient>("/patients", { search: term || undefined, page: pg, mine: isPhysio && mine ? "true" : undefined }),
    page,
  );
  const remove = useMutation({
    mutationFn: (p: Patient) => api.del(`/patients/${p.id}`),
    meta: { successMessage: "Patient deleted." },
    onSuccess: () => {
      refresh(qc, "patients");
      setDeleting(null);
    },
  });

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Patients"
        subtitle={data ? `${data.meta.total} registered patient${data.meta.total === 1 ? "" : "s"}` : undefined}
        actions={
          canBook && (
            <button className="btn-primary" onClick={() => setOpen(true)}>
              <UserPlus size={16} /> Add patient
            </button>
          )
        }
      />
      <div className="card">
        <div className="mb-4 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full sm:max-w-sm">
            <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
            <input
              className="input pl-9"
              placeholder="Search name, phone or code…"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
          </div>
          {isPhysio && (
            <div className="flex gap-1.5">
              <button
                className={mine ? "chip chip-active" : "chip"}
                onClick={() => {
                  setMine(true);
                  setPage(1);
                }}
              >
                My patients
              </button>
              <button
                className={!mine ? "chip chip-active" : "chip"}
                onClick={() => {
                  setMine(false);
                  setPage(1);
                }}
              >
                All patients
              </button>
            </div>
          )}
        </div>

        {isLoading ? (
          <Spinner />
        ) : error ? (
          <ErrorText error={error} />
        ) : !data?.data.length ? (
          <Empty icon={Users}>No patients found.</Empty>
        ) : (
          <div className={staleClass(isPlaceholderData)} aria-busy={isPlaceholderData}>
            {/* Tablet / Desktop table */}
            <div className="hidden table-wrap md:block">
              <table className="table">
                <thead>
                  <tr>
                    <th>Code</th>
                    <th>Patient</th>
                    <th>Type</th>
                    <th>Gender / Age</th>
                    <th>Phone</th>
                    <th>Regular physio</th>
                    <th>Active plan</th>
                    <th>Package</th>
                    <th>Registered</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {data.data.map((p) => (
                    <tr key={p.id}>
                      <td className="font-mono text-xs text-muted">{p.patientCode}</td>
                      <td>
                        <Link href={`/patients/${p.id}`} className="flex items-center gap-2.5 font-semibold text-navy-900 hover:text-gold-700">
                          <Avatar name={fullName(p)} size="sm" color="#173b69" />
                          <span className="hover:underline">{fullName(p)}</span>
                        </Link>
                      </td>
                      <td>
                        <StatusBadge
                          status={p.patientType === "WALK_IN" ? "WALK_IN" : "REGULAR"}
                          text={p.patientType === "WALK_IN" ? "Walk-in" : "Regular"}
                          dot={false}
                        />
                      </td>
                      <td className="text-xs text-muted">
                        {label(p.gender)}{ageFrom(p.dateOfBirth) !== null ? ` · ${ageFrom(p.dateOfBirth)} yrs` : ""}
                      </td>
                      <td className="font-mono text-xs">{p.phone}</td>
                      <td className="text-xs">
                        {p.primaryTherapist ? (
                          <span className="inline-flex items-center gap-1.5">
                            <span className="h-2 w-2 rounded-full" style={{ background: p.primaryTherapist.colorTag ?? "#c9a14a" }} />
                            {p.primaryTherapist.user.name}
                          </span>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="text-xs">{p.treatmentPlans?.[0]?.title ?? "—"}</td>
                      <td className="text-xs">
                        {p.packages?.[0] ? (
                          <span className="badge badge-gold">{p.packages[0].remainingSessions} left</span>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="whitespace-nowrap text-xs text-muted">{date(p.createdAt)}</td>
                      <td>
                        <div className="flex justify-end gap-1">
                          {canBook && (
                            <Link
                              href={`/appointments/book?patientId=${p.id}`}
                              className="btn-ghost btn-sm"
                              title="Book appointment"
                            >
                              <CalendarPlus size={14} />
                            </Link>
                          )}
                          {canDelete && (
                            <button
                              className="btn-ghost btn-sm text-rose-600 hover:bg-rose-50"
                              title="Delete patient"
                              onClick={() => {
                                remove.reset();
                                setDeleting(p);
                              }}
                            >
                              <Trash2 size={14} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile card list */}
            <div className="divide-y divide-[#edf0f5] md:hidden">
              {data.data.map((p) => (
                <div key={p.id} className="space-y-2 py-3">
                  <div className="flex items-start justify-between gap-2.5">
                    <Link href={`/patients/${p.id}`} className="flex min-w-0 flex-1 items-center gap-3">
                      <Avatar name={fullName(p)} size="md" color="#173b69" />
                      <div className="min-w-0">
                        <div className="truncate font-bold text-navy-900">{fullName(p)}</div>
                        <div className="truncate text-xs text-muted">
                          {p.patientCode} · {p.phone}
                        </div>
                      </div>
                    </Link>
                    <StatusBadge
                      status={p.patientType === "WALK_IN" ? "WALK_IN" : "REGULAR"}
                      text={p.patientType === "WALK_IN" ? "Walk-in" : "Regular"}
                      dot={false}
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 pl-13 text-xs text-muted">
                    <div className="flex flex-wrap items-center gap-2">
                      <span>{label(p.gender)}{ageFrom(p.dateOfBirth) !== null ? `, ${ageFrom(p.dateOfBirth)}` : ""}</span>
                      {p.primaryTherapist && <span>· {p.primaryTherapist.user.name}</span>}
                      {p.packages?.[0] && <span className="badge badge-gold">{p.packages[0].remainingSessions} left</span>}
                    </div>
                    <div className="flex gap-1">
                      {canBook && (
                        <Link href={`/appointments/book?patientId=${p.id}`} className="btn-ghost btn-sm">
                          <CalendarPlus size={13} /> Book
                        </Link>
                      )}
                      {canDelete && (
                        <button
                          className="btn-ghost btn-sm text-rose-600"
                          onClick={() => {
                            remove.reset();
                            setDeleting(p);
                          }}
                        >
                          <Trash2 size={13} />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
        {data && <Pager page={page} totalPages={data.meta.totalPages} onChange={setPage} />}
      </div>

      <Modal open={open} onClose={() => setOpen(false)} title="Add patient" wide>
        <PatientForm onCreated={() => setOpen(false)} onCancel={() => setOpen(false)} />
      </Modal>

      <ConfirmDelete
        open={!!deleting}
        title={`Delete ${deleting ? fullName(deleting) : ""}?`}
        message={
          <>
            <b>{deleting && fullName(deleting)}</b> ({deleting?.patientCode}) will be removed from the patient list and search, any active package is cancelled, and their app login stops working.
            Past consultations, sessions and invoices are kept for medical and tax records.
            <br /><br />Patients with upcoming appointments or unpaid invoices can&apos;t be deleted until those are cleared.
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
