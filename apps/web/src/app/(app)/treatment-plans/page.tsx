"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { PlanForm } from "@/components/plan-form";
import { hasRole, useAuth } from "@/lib/auth-store";
import { Empty, ErrorText, Modal, PageHeader, Pager, Spinner, StatusBadge } from "@/components/ui";
import { MuiSelect } from "@/components/mui-controls";
import { api } from "@/lib/api";
import { date, fullName, label } from "@/lib/format";
import type { TreatmentPlan } from "@/lib/types";
import { staleClass, usePagedQuery } from "@/lib/list-query";
import { useListState } from "@/lib/list-state";
import { qk } from "@/lib/query-keys";
import { useDebounced } from "@/lib/use-debounced";

export default function TreatmentPlansPage() {
  // Remembered while signed in, so coming back from a plan shows the same list.
  const [status, setStatus] = useListState("plans", "status", "ACTIVE");
  const [search, setSearch] = useListState("plans", "search", "");
  const [page, setPage] = useListState("plans", "page", 1);
  const term = useDebounced(search.trim());
  const [creating, setCreating] = useState(false);
  const router = useRouter();
  const user = useAuth((s) => s.user);
  const canManage = hasRole(user, "PHYSIOTHERAPIST", "ADMIN");
  const q = usePagedQuery(
    (pg) => qk.plans.list({ status, search: term, page: pg }),
    (pg) => api.page<TreatmentPlan>("/treatment-plans", { status: status || undefined, search: term || undefined, page: pg }),
    page,
  );

  return (
    <>
      <PageHeader
        title="Treatment plans"
        subtitle="Create here, from a consultation, or from the booking page."
        actions={canManage && <button className="btn-primary" onClick={() => setCreating(true)}><Plus size={16} /> New plan</button>}
      />
      <Modal open={creating} onClose={() => setCreating(false)} title="New treatment plan" wide>
        {creating && <PlanForm onSaved={(planId) => { setCreating(false); router.push(`/treatment-plans/${planId}`); }} onCancel={() => setCreating(false)} />}
      </Modal>
      <div className="card">
        <div className="mb-4 flex flex-wrap gap-3">
          <input className="input max-w-xs" placeholder="Search title or plan no." value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
          <div className="w-full sm:w-44">
            <MuiSelect
              value={status}
              placeholder="All statuses"
              onChange={(v) => { setStatus(v); setPage(1); }}
              options={["", "DRAFT", "ACTIVE", "COMPLETED", "CANCELLED"].map((s) => ({ value: s, label: s ? label(s) : "All" }))}
            />
          </div>
        </div>
        {q.isLoading ? <Spinner /> : q.error && !q.data ? <ErrorText error={q.error} /> : !q.data?.data.length ? <Empty>No plans.</Empty> : (
          <div className={`table-wrap ${staleClass(q.isPlaceholderData)}`} aria-busy={q.isPlaceholderData}>
            <table className="table">
              <thead><tr><th>Plan</th><th>Patient</th><th>Physiotherapist</th><th>Sessions</th><th>Frequency</th><th>Status</th><th>Created</th></tr></thead>
              <tbody>
                {q.data.data.map((p) => (
                  <tr key={p.id}>
                    <td><Link href={`/treatment-plans/${p.id}`} className="font-semibold hover:underline">{p.title}</Link><div className="font-mono text-xs text-navy-500">{p.planNo}</div></td>
                    <td>{fullName(p.patient)}</td>
                    <td>{p.therapist.user.name}</td>
                    <td>{p.prescribedSessions}</td>
                    <td>{p.frequencyPerWeek}× / week</td>
                    <td><StatusBadge status={p.status} /></td>
                    <td>{date(p.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {q.data && <Pager page={page} totalPages={q.data.meta.totalPages} onChange={setPage} />}
      </div>
    </>
  );
}
