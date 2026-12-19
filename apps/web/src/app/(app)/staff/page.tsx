"use client";

import { Fragment, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, KeyRound, Minus, Pencil, Plus, ShieldCheck, Smartphone, Trash2, Users } from "lucide-react";
import { PinBadge, PinFields, pinProblem, SetPinModal } from "@/components/pin";
import { RoleGuard } from "@/components/role-guard";
import { Avatar, ConfirmDelete, Empty, ErrorText, Field, Modal, PageHeader, Spinner, Tabs } from "@/components/ui";
import { api } from "@/lib/api";
import { hasRole, useAuth, type Role } from "@/lib/auth-store";
import { dateTime, label } from "@/lib/format";
import { refresh } from "@/lib/invalidate";
import { qk } from "@/lib/query-keys";
import { PERMISSION_MATRIX, PERMISSIONS, ROLE_SUMMARY } from "@/lib/permissions";

interface Staff {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: string;
  isActive: boolean;
  lastLoginAt: string | null;
  hasPin: boolean;
}

const MATRIX_ROLES: Role[] = ["SUPER_ADMIN", "ADMIN", "PHYSIOTHERAPIST", "RECEPTIONIST", "ACCOUNTANT", "PATIENT"];

export default function StaffPage() {
  const qc = useQueryClient();
  const me = useAuth((s) => s.user);
  const isSuper = me?.role === "SUPER_ADMIN";
  const [tab, setTab] = useState<"accounts" | "permissions">("accounts");
  const [adding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState<Staff | null>(null);
  const [pinFor, setPinFor] = useState<Staff | null>(null);
  const [editing, setEditing] = useState<Staff | null>(null);

  const q = useQuery({
    queryKey: qk.users(),
    queryFn: () => api.page<Staff>("/users", { limit: 100 }),
    enabled: hasRole(me, "ADMIN"),
  });
  const remove = useMutation({
    mutationFn: (u: Staff) => api.del(`/users/${u.id}`),
    meta: { successMessage: "Staff account deleted." },
    onSuccess: () => {
      refresh(qc, "staff");
      setDeleting(null);
    },
  });

  const withoutPin = q.data?.data.filter((u) => !u.hasPin).length ?? 0;

  return (
    <RoleGuard permission="staff.manage">
      <div className="space-y-5 animate-fade-in">
        <PageHeader
          title="Staff & permissions"
          subtitle="Web portal: email/phone + password · Mobile app: personal 6-digit PIN"
          actions={
            tab === "accounts" && (
              <button className="btn-primary" onClick={() => setAdding(true)}>
                <Plus size={16} /> Add Super Admin
              </button>
            )
          }
        />

        <Tabs
          value={tab}
          onChange={setTab}
          options={[
            { value: "accounts", label: "Staff accounts", icon: Users, count: q.data?.data.length },
            { value: "permissions", label: "Role permissions", icon: ShieldCheck },
          ]}
        />

        {tab === "accounts" ? (
          <>
            {withoutPin > 0 && (
              <div className="flex items-center gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
                <Smartphone size={16} className="shrink-0" />
                <span>
                  {withoutPin} staff member{withoutPin > 1 ? "s" : ""} can&apos;t use the mobile app yet. Use <b>Set PIN</b> to give them access.
                </span>
              </div>
            )}

            <div className="card overflow-hidden p-0 sm:p-0">
              {q.isLoading ? (
                <Spinner />
              ) : !q.data?.data.length ? (
                <Empty icon={Users}>No staff accounts yet.</Empty>
              ) : (
                <>
                  {/* Desktop table */}
                  <div className="hidden overflow-x-auto md:block">
                    <table className="table">
                      <thead>
                        <tr>
                          <th>Name</th>
                          <th>Role</th>
                          <th>Email</th>
                          <th>Phone</th>
                          <th>Mobile app</th>
                          <th>Last login</th>
                          <th />
                        </tr>
                      </thead>
                      <tbody>
                        {q.data.data.map((u) => {
                          const canPin = u.role !== "SUPER_ADMIN" || isSuper;
                          const rs = ROLE_SUMMARY[u.role as Role];
                          return (
                            <tr key={u.id}>
                              <td>
                                <div className="flex items-center gap-2.5">
                                  <Avatar name={u.name} size="sm" color="#173b69" />
                                  <span className="font-semibold text-navy-900">
                                    {u.name}
                                    {u.id === me?.id && <span className="ml-2 text-xs font-normal text-muted">(you)</span>}
                                  </span>
                                </div>
                              </td>
                              <td><span className={`badge ${rs?.badge ?? "badge-neutral"}`}>{label(u.role)}</span></td>
                              <td className="text-xs text-muted">{u.email}</td>
                              <td className="font-mono text-xs">{u.phone}</td>
                              <td><PinBadge hasPin={u.hasPin} /></td>
                              <td className="whitespace-nowrap text-xs text-muted">{dateTime(u.lastLoginAt)}</td>
                              <td>
                                <div className="flex justify-end gap-1.5">
                                  {canPin && (
                                    <button className="btn-ghost btn-sm" onClick={() => setEditing(u)}>
                                      <Pencil size={13} /> Edit
                                    </button>
                                  )}
                                  {canPin && (
                                    <button className="btn-ghost btn-sm" onClick={() => setPinFor(u)}>
                                      <KeyRound size={13} /> {u.hasPin ? "Reset PIN" : "Set PIN"}
                                    </button>
                                  )}
                                  {u.id !== me?.id && (
                                    <button
                                      className="btn-ghost btn-sm text-rose-600 hover:bg-rose-50"
                                      onClick={() => {
                                        remove.reset();
                                        setDeleting(u);
                                      }}
                                    >
                                      <Trash2 size={13} /> Delete
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Mobile cards */}
                  <div className="divide-y divide-[#edf0f5] md:hidden">
                    {q.data.data.map((u) => {
                      const canPin = u.role !== "SUPER_ADMIN" || isSuper;
                      const rs = ROLE_SUMMARY[u.role as Role];
                      return (
                        <div key={u.id} className="space-y-2.5 p-4">
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-2.5">
                              <Avatar name={u.name} size="sm" color="#173b69" />
                              <div className="min-w-0">
                                <div className="truncate font-semibold text-navy-900">
                                  {u.name}
                                  {u.id === me?.id && <span className="ml-1 text-xs font-normal text-muted">(you)</span>}
                                </div>
                                <div className="truncate text-xs text-muted">{u.phone}</div>
                              </div>
                            </div>
                            <span className={`badge ${rs?.badge ?? "badge-neutral"}`}>{label(u.role)}</span>
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <PinBadge hasPin={u.hasPin} />
                            <div className="flex gap-1.5">
                              {canPin && (
                                <button className="btn-ghost btn-sm" onClick={() => setEditing(u)} aria-label={`Edit ${u.name}`}>
                                  <Pencil size={12} />
                                </button>
                              )}
                              {canPin && (
                                <button className="btn-ghost btn-sm" onClick={() => setPinFor(u)}>
                                  <KeyRound size={12} /> {u.hasPin ? "Reset PIN" : "Set PIN"}
                                </button>
                              )}
                              {u.id !== me?.id && (
                                <button className="btn-ghost btn-sm text-rose-600" onClick={() => { remove.reset(); setDeleting(u); }}>
                                  <Trash2 size={12} />
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          </>
        ) : (
          <PermissionsMatrixView />
        )}

        {adding && <AddStaff onClose={() => setAdding(false)} />}
        {editing && <EditStaff user={editing} onClose={() => setEditing(null)} />}
        <SetPinModal user={pinFor} onClose={() => setPinFor(null)} />
        <ConfirmDelete
          open={!!deleting}
          title={`Delete ${deleting?.name ?? ""}?`}
          message={
            <>
              This removes <b>{deleting?.name}</b> ({label(deleting?.role)}) from Movement Hub. They will be logged out of the web and the app and can no longer sign in. Their past records (appointments, consultations, invoices) are kept for history.
            </>
          }
          onCancel={() => setDeleting(null)}
          onConfirm={() => deleting && remove.mutate(deleting)}
          busy={remove.isPending}
          error={remove.error}
        />
      </div>
    </RoleGuard>
  );
}

function PermissionsMatrixView() {
  const roleAllows = (role: Role, allowed: readonly Role[]) => {
    if (role === "SUPER_ADMIN") return true;
    if (allowed.includes(role)) return true;
    if (role === "PHYSIOTHERAPIST" && (allowed.includes("RECEPTIONIST") || allowed.includes("ACCOUNTANT"))) return true;
    return false;
  };

  return (
    <div className="space-y-5">
      {/* Role Overview Cards */}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {MATRIX_ROLES.map((r) => {
          const info = ROLE_SUMMARY[r];
          return (
            <div key={r} className="card space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-bold text-navy-900">{info.title}</h3>
                <span className={`badge ${info.badge}`}>{r === "PHYSIOTHERAPIST" ? "Clinical + Desk" : label(r)}</span>
              </div>
              <p className="text-xs leading-relaxed text-muted">{info.description}</p>
            </div>
          );
        })}
      </div>

      {/* Full Permissions Table */}
      <div className="card overflow-hidden p-0 sm:p-0">
        <div className="border-b border-[#edf0f5] bg-cream/70 px-4 py-3 text-xs text-navy-800">
          <b>Note:</b> These permissions match the server API security checks directly. Physiotherapists automatically include Front Desk (<code>RECEPTIONIST</code>) and Billing (<code>ACCOUNTANT</code>) access so they can run the clinic end to end.
        </div>
        <div className="overflow-x-auto">
          <table className="table min-w-[760px]">
            <thead>
              <tr>
                <th className="sticky left-0 z-20 bg-[#f8f9fb]">Capability</th>
                {MATRIX_ROLES.map((r) => (
                  <th key={r} className="text-center">{ROLE_SUMMARY[r].title}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {PERMISSION_MATRIX.map(({ group, items }) => (
                <Fragment key={group}>
                  <tr className="bg-navy-50/70">
                    <td colSpan={MATRIX_ROLES.length + 1} className="py-2 text-[11px] font-bold uppercase tracking-wider text-navy-700">
                      {group}
                    </td>
                  </tr>
                  {items.map((item) => (
                    <tr key={item.key}>
                      <td className="sticky left-0 bg-white font-medium text-navy-900">{item.label}</td>
                      {MATRIX_ROLES.map((r) => {
                        const allowed = roleAllows(r, PERMISSIONS[item.key]);
                        return (
                          <td key={r} className="text-center">
                            {allowed ? (
                              <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-emerald-50 text-emerald-700">
                                <Check size={14} strokeWidth={2.5} />
                              </span>
                            ) : (
                              <span className="inline-flex h-6 w-6 items-center justify-center text-slate-300">
                                <Minus size={14} />
                              </span>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function AddStaff({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState({ name: "", email: "", phone: "", role: "SUPER_ADMIN", password: "" });
  const [pin, setPin] = useState("");
  const [confirm, setConfirm] = useState("");
  const m = useMutation({
    mutationFn: () => api.post("/users", { ...f, pin }),
    meta: { successMessage: "Super Admin account created!" },
    onSuccess: () => {
      void refresh(qc, "staff");
      onClose();
    },
  });
  const invalid = !f.name.trim() || !f.email.trim() || !f.phone.trim() || f.password.length < 8 || !!pinProblem(pin, confirm);
  return (
    <Modal open onClose={onClose} title="Add Super Admin">
      <div className="space-y-3">
        <Field label="Name *">
          <input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        </Field>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Email *">
            <input className="input" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
          </Field>
          <Field label="Mobile number *">
            <input className="input" inputMode="tel" placeholder="98765 43210" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
          </Field>
        </div>
        <p className="rounded-xl bg-navy-50 px-3 py-2 text-xs text-navy-700">
          This creates a <b>Super Admin</b> (full access). Physiotherapists are added from the <b>Therapists</b> page so their schedule is set up.
        </p>

        <div className="rounded-xl border border-[#e3e8f0] p-3">
          <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-navy-500">Web portal sign-in</div>
          <Field label="Temporary password * (min 8 characters)">
            <input className="input" type="password" autoComplete="new-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
          </Field>
        </div>
        <div className="rounded-xl border border-cream-border bg-cream p-3">
          <div className="mb-2 flex items-center gap-1 text-xs font-semibold uppercase tracking-wide text-gold-700">
            <Smartphone size={13} /> Mobile app sign-in
          </div>
          <PinFields pin={pin} confirm={confirm} onPin={setPin} onConfirm={setConfirm} />
        </div>

        <ErrorText error={m.error} />
        <div className="flex justify-end gap-2">
          <button className="btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={invalid || m.isPending} onClick={() => m.mutate()}>
            {m.isPending ? "Creating…" : "Create"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

/** Change a staff member's name, email or mobile number. The email is where their sign-in codes and leave emails go. */
function EditStaff({ user, onClose }: { user: Staff; onClose: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState({ name: user.name, email: user.email ?? "", phone: user.phone });
  const changes = {
    ...(f.name.trim() !== user.name ? { name: f.name.trim() } : {}),
    ...(f.email.trim().toLowerCase() !== (user.email ?? "").toLowerCase() ? { email: f.email.trim().toLowerCase() } : {}),
    ...(f.phone.trim() !== user.phone ? { phone: f.phone.trim() } : {}),
  };
  const m = useMutation({
    mutationFn: () => api.patch(`/users/${user.id}`, changes),
    meta: { successMessage: `${f.name.trim().split(" ")[0]}'s details updated.` },
    onSuccess: () => {
      void refresh(qc, "staff");
      onClose();
    },
  });
  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim());
  const invalid = f.name.trim().length < 2 || !emailOk || !f.phone.trim();
  return (
    <Modal open onClose={onClose} title={`Edit ${user.name}`}>
      <div className="space-y-3">
        <Field label="Name *">
          <input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        </Field>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Email *">
            <input className="input" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
          </Field>
          <Field label="Mobile number *">
            <input className="input" inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
          </Field>
        </div>
        <p className="rounded-xl bg-navy-50 px-3 py-2 text-xs text-navy-700">
          Web sign-in codes and leave emails go to this email address.
        </p>
        <ErrorText error={m.error} />
        <div className="flex justify-end gap-2">
          <button className="btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={invalid || m.isPending || Object.keys(changes).length === 0} onClick={() => m.mutate()}>
            {m.isPending ? "Saving…" : "Save"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
