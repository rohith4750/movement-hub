"use client";

import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth-store";
import { refresh } from "@/lib/invalidate";
import { qk } from "@/lib/query-keys";
import { ageFrom, dobFromAge } from "@/lib/format";
import type { Patient } from "@/lib/types";
import { ErrorText, Field } from "./ui";
import { MuiCheckbox, MuiDatePicker, MuiSelect } from "./mui-controls";

const EMPTY = { firstName: "", lastName: "", gender: "MALE", patientType: "REGULAR" as "REGULAR" | "WALK_IN", dateOfBirth: "", phone: "", email: "", referredBy: "", line1: "", city: "", state: "", pincode: "", consentGiven: true };

/**
 * Patient registration form. Used on the Patients page (dialog) and inline on the booking page.
 * `compact` = single column, fewer optional fields shown up front.
 */
export function PatientForm({ onCreated, onCancel, compact, submitLabel = "Add patient" }: { onCreated: (p: Patient) => void; onCancel?: () => void; compact?: boolean; submitLabel?: string }) {
  const qc = useQueryClient();
  const user = useAuth((s) => s.user);
  const [f, setF] = useState(EMPTY);
  const [submitted, setSubmitted] = useState(false);
  const [touched, setTouched] = useState<Record<string, boolean>>({});

  // Regular physio: defaults to the physio registering the patient.
  const [physio, setPhysio] = useState<string | null>(null);
  const therapists = useQuery({ queryKey: qk.therapists.list(), queryFn: () => api.get<{ id: string; user: { name: string } }[]>("/therapists") });
  const primaryTherapistId = physio ?? (user?.role === "PHYSIOTHERAPIST" ? user.therapistId ?? "" : "");
  const [more, setMore] = useState(!compact);

  const set = (k: keyof typeof EMPTY) => (e: { target: { value: string; checked?: boolean; type?: string } }) => setF({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value });
  const mark = (k: string) => setTouched((x) => ({ ...x, [k]: true }));

  const errors: Record<string, string | undefined> = {};
  const cleanPhone = f.phone.replace(/\D/g, "");
  if (!cleanPhone) {
    errors.phone = "Mobile number is required";
  } else if (cleanPhone.length < 10) {
    errors.phone = "Enter a valid 10-digit mobile number";
  }
  if (f.email.trim() && !/^\S+@\S+\.\S+$/.test(f.email.trim())) {
    errors.email = "Enter a valid email address";
  }
  if (f.line1.trim()) {
    if (!f.city.trim()) errors.city = "City is required for address";
    if (!f.state.trim()) errors.state = "State is required for address";
    if (!f.pincode.trim()) {
      errors.pincode = "Pincode is required";
    } else if (!/^\d{6}$/.test(f.pincode.trim())) {
      errors.pincode = "Pincode must be 6 digits";
    }
  }

  const err = (k: string) => ((submitted || touched[k]) ? errors[k] : undefined);

  const m = useMutation({
    meta: { successMessage: "Patient registered successfully!" },
    mutationFn: () =>
      api.post<Patient>("/patients", {
        firstName: f.firstName.trim() || undefined,
        lastName: f.lastName.trim() || undefined,
        gender: f.gender,
        patientType: f.patientType,
        dateOfBirth: f.dateOfBirth || undefined,
        phone: f.phone,
        email: f.email.trim() || undefined,
        referredBy: f.referredBy.trim() || undefined,
        primaryTherapistId: primaryTherapistId || undefined,
        consentGiven: f.consentGiven,
        address: f.line1.trim() ? { line1: f.line1.trim(), city: f.city.trim(), state: f.state.trim(), pincode: f.pincode.trim() } : undefined,
      }),
    onSuccess: (p) => {
      void refresh(qc, "patients");
      setF(EMPTY);
      setPhysio(null);
      setSubmitted(false);
      setTouched({});
      onCreated(p);
    },
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    if (Object.keys(errors).length > 0) return;
    m.mutate();
  };

  const grid = clsx("grid gap-2.5", compact ? "grid-cols-2" : "md:grid-cols-2 gap-3");
  const full = compact ? "col-span-2" : "md:col-span-2";

  return (
    <form onSubmit={submit} className={grid} noValidate>
      <Field label="First name" error={err("firstName")}><input className="input" value={f.firstName} onChange={set("firstName")} onBlur={() => mark("firstName")} autoFocus={compact} /></Field>
      <Field label="Last name"><input className="input" value={f.lastName} onChange={set("lastName")} /></Field>
      <Field label="Phone *" error={err("phone")}><input className="input" inputMode="tel" placeholder="98765 43210" value={f.phone} onChange={set("phone")} onBlur={() => mark("phone")} /></Field>
      <Field label="Patient type">
        <MuiSelect
          value={f.patientType}
          onChange={(v) => setF({ ...f, patientType: v as "REGULAR" | "WALK_IN" })}
          options={[
            { value: "REGULAR", label: "Regular" },
            { value: "WALK_IN", label: "Walk-in" },
          ]}
        />
      </Field>
      <Field label="Gender">
        <MuiSelect
          value={f.gender}
          onChange={(v) => setF({ ...f, gender: v })}
          options={[
            { value: "MALE", label: "Male" },
            { value: "FEMALE", label: "Female" },
            { value: "OTHER", label: "Other" },
          ]}
        />
      </Field>
      <div className={clsx(full, "grid min-w-0 grid-cols-[minmax(0,1fr)_5.5rem] gap-2")}>
        <Field label="Date of birth">
          <MuiDatePicker
            value={f.dateOfBirth}
            onChange={(v) => setF({ ...f, dateOfBirth: v })}
            max={new Date().toISOString().slice(0, 10)}
            clearable
            placeholder="Select DOB"
          />
        </Field>
        <Field label="Age">
          <input
            className="input"
            inputMode="numeric"
            placeholder="yrs"
            value={ageFrom(f.dateOfBirth) ?? ""}
            onChange={(e) => {
              const v = e.target.value.replace(/\D/g, "").slice(0, 3);
              setF({ ...f, dateOfBirth: v && Number(v) < 130 ? dobFromAge(Number(v)) : "" });
            }}
          />
        </Field>
      </div>
      <Field label="Email" error={err("email")}><input className="input" type="email" value={f.email} onChange={set("email")} onBlur={() => mark("email")} /></Field>
      <Field label="Regular physiotherapist">
        <MuiSelect
          value={primaryTherapistId}
          onChange={(v) => setPhysio(v)}
          placeholder="None"
          options={[
            { value: "", label: "None" },
            ...(therapists.data?.map((t) => ({ value: t.id, label: t.user.name })) ?? []),
          ]}
        />
      </Field>

      {compact && !more && (
        <button type="button" className={clsx(full, "text-left text-xs font-semibold text-gold-700")} onClick={() => setMore(true)}>+ Add address &amp; referral (needed for home visits)</button>
      )}
      {more && (
        <>
          <div className={full}><Field label="Address"><input className="input" value={f.line1} onChange={set("line1")} /></Field></div>
          <Field label="City" error={err("city")}><input className="input" value={f.city} onChange={set("city")} onBlur={() => mark("city")} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="State" error={err("state")}><input className="input" value={f.state} onChange={set("state")} onBlur={() => mark("state")} /></Field>
            <Field label="Pincode" error={err("pincode")}><input className="input" inputMode="numeric" maxLength={6} value={f.pincode} onChange={set("pincode")} onBlur={() => mark("pincode")} /></Field>
          </div>
          <div className={full}><Field label="Referred by"><input className="input" value={f.referredBy} onChange={set("referredBy")} /></Field></div>
        </>
      )}

      <div className={full}>
        <MuiCheckbox
          checked={f.consentGiven}
          onChange={(checked) => setF({ ...f, consentGiven: checked })}
          label="Patient consents to treatment and data processing"
        />
      </div>
      <div className={full}><ErrorText error={m.error} /></div>
      <div className={clsx(full, "flex justify-end gap-2")}>
        {onCancel && <button type="button" className="btn-ghost" onClick={onCancel}>Cancel</button>}
        <button className="btn-primary" disabled={m.isPending}>{m.isPending ? "Saving…" : submitLabel}</button>
      </div>
    </form>
  );
}
