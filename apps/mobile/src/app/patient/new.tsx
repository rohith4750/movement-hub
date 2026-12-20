import { router } from "expo-router";
import { useState } from "react";
import { Switch } from "react-native";
import { DobAgeFields, goBack, RegularPhysioField, RequireRole, SectionTitle, useOwnTherapistId } from "@/components/form";
import { Button, Card, Chips, ErrorBox, Field, FormProblem, Input, Row, Screen, Text, TopBar } from "@/components/ui";
import { api, fieldErrors } from "@/lib/api";
import { useAction } from "@/lib/refresh";
import { emailProblem, phoneProblem, useValidation } from "@/lib/validation";
import { PATIENT_TYPES, type PatientType } from "@/lib/types";
import { colors, space } from "@/theme";

type Gender = "MALE" | "FEMALE" | "OTHER";
const EMPTY = {
  firstName: "",
  lastName: "",
  phone: "",
  dateOfBirth: "",
  email: "",
  referredBy: "",
  address: "",
};

export default function NewPatient() {
  return (
    <RequireRole roles={["ADMIN", "RECEPTIONIST"]} title="Register patient">
      <NewPatientForm />
    </RequireRole>
  );
}

function NewPatientForm() {
  const [f, setF] = useState(EMPTY);
  const [gender, setGender] = useState<Gender>("FEMALE");
  const [patientType, setPatientType] = useState<PatientType>("HUB");
  const [consent, setConsent] = useState(true);
  const ownTherapist = useOwnTherapistId();
  const [physio, setPhysio] = useState<string | null>(null);
  const primaryTherapistId = physio ?? ownTherapist;

  const set = (k: keyof typeof EMPTY) => (t: string) => setF((x) => ({ ...x, [k]: t }));

  // Only the mobile number is required. Email is checked only once typed; the address is one optional free-text block.
  const address = f.address.trim();
  const errors = {
    phone: phoneProblem(f.phone),
    email: emailProblem(f.email),
    address: address && address.length < 2 ? "Enter the full address" : undefined,
  };

  const save = useAction(
    () =>
      api.post<{ id: string }>("/patients", {
        firstName: f.firstName.trim() || undefined,
        lastName: f.lastName.trim() || undefined,
        gender,
        patientType,
        dateOfBirth: f.dateOfBirth || undefined,
        phone: f.phone.trim(),
        email: f.email.trim() || undefined,
        referredBy: f.referredBy.trim() || undefined,
        primaryTherapistId: primaryTherapistId || null,
        consentGiven: consent,
        address: address ? { line1: address } : undefined,
      }),
    // Next: the patient page, where Book appointment starts the First Consultation.
    {
      refresh: ["patients"],
      confirm: () => ({
        title: "Register patient?",
        message: `${[f.firstName.trim(), f.lastName.trim()].filter(Boolean).join(" ") || "New patient"} · ${f.phone.trim()} · ${patientType === "HOME" ? "Home visit" : "Hub visit"}`,
        ok: "Register",
      }),
      onSuccess: (p) => router.replace({ pathname: "/patient/[id]", params: { id: p.id } }),
    },
  );

  // Fields the server rejected (e.g. this mobile number already belongs to another patient) show under the field.
  const v = useValidation(errors, fieldErrors(save.error));
  const err = v.err;
  const mark = v.mark;

  return (
    <Screen edges={["top", "bottom"]}>
      <TopBar title="Register patient" onBack={() => goBack("/patients")} />

      <Card style={{ gap: space.md }}>
        <SectionTitle>Personal details</SectionTitle>
        <Field label="First name" error={err("firstName")}>
          <Input value={f.firstName} onChangeText={set("firstName")} invalid={!!err("firstName")} autoCapitalize="words" autoComplete="given-name" />
        </Field>
        <Field label="Last name">
          <Input value={f.lastName} onChangeText={set("lastName")} autoCapitalize="words" autoComplete="family-name" />
        </Field>
        <Field label="Mobile number" required error={err("phone")}>
          <Input value={f.phone} onChangeText={set("phone")} onBlur={() => mark("phone")} invalid={!!err("phone")} keyboardType="phone-pad" placeholder="98765 43210" maxLength={18} />
        </Field>
        <Field label="Patient type" required>
          <Chips<PatientType> value={patientType} onChange={setPatientType} options={PATIENT_TYPES} />
        </Field>
        <Field label="Gender">
          <Chips<Gender> value={gender} onChange={setGender} options={[{ value: "FEMALE", label: "Female" }, { value: "MALE", label: "Male" }, { value: "OTHER", label: "Other" }]} />
        </Field>
        <DobAgeFields dob={f.dateOfBirth} onDob={set("dateOfBirth")} clearable />
        <Field label="Email" error={err("email")}>
          <Input value={f.email} onChangeText={set("email")} onBlur={() => mark("email")} invalid={!!err("email")} keyboardType="email-address" autoCapitalize="none" autoComplete="email" />
        </Field>
        <Field label="Referred by">
          <Input value={f.referredBy} onChangeText={set("referredBy")} />
        </Field>
        <RegularPhysioField value={primaryTherapistId} onChange={setPhysio} />
      </Card>

      <Card style={{ gap: space.md }}>
        <SectionTitle>Address (needed for home visits)</SectionTitle>
        <Field label="Address" error={err("address")}>
          <Input value={f.address} onChangeText={set("address")} onBlur={() => mark("address")} invalid={!!err("address")} multiline placeholder="House, street, area, city, pincode" />
        </Field>
      </Card>

      <Card>
        <Row style={{ justifyContent: "space-between" }}>
          <Text style={{ flex: 1, paddingRight: space.md }}>Patient consents to treatment and data processing</Text>
          <Switch value={consent} onValueChange={setConsent} trackColor={{ true: colors.gold500, false: colors.navy100 }} thumbColor={colors.white} />
        </Row>
      </Card>

      <ErrorBox error={save.error} />
      <FormProblem show={v.showSummary} />
      <Button title="Register patient" icon="person-add-outline" onPress={() => v.attempt(() => save.mutate())} loading={save.isPending} />
    </Screen>
  );
}
