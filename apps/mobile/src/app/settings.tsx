import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { View } from "react-native";
import { RequireRole, SectionTitle, SelectField, goBack, type Option } from "@/components/form";
import { Button, Card, ErrorBox, Field, FieldError, FormProblem, Input, Loading, Muted, Row, Screen, Text, TopBar } from "@/components/ui";
import { api, fieldErrors } from "@/lib/api";
import { useTreatmentPrices } from "@/lib/queries";
import { qk } from "@/lib/query-keys";
import { useAction } from "@/lib/refresh";
import { amountProblem, emailProblem, minLen, need, pincodeProblem, useValidation } from "@/lib/validation";
import { colors, space } from "@/theme";

interface Settings {
  defaultSlotMinutes: number;
  openingTime: string;
  closingTime: string;
  gstPercent: string;
  consultationFee: string;
  therapySessionFee: string;
  homeVisitFee: string;
  travelChargePerKm: string;
  cancellationHours: number;
  reminderHoursBefore: number;
  invoicePrefix: string;
  branchId: string;
  branch: Clinic;
}
/** The clinic's details printed on every invoice and receipt. */
interface Clinic {
  id: string;
  name: string;
  address: string;
  city: string;
  state: string;
  pincode: string;
  phone: string | null;
  email: string | null;
  gstin: string | null;
}
type ClinicForm = Record<"name" | "address" | "city" | "state" | "pincode" | "phone" | "email" | "gstin", string>;
const toClinicForm = (b: Clinic): ClinicForm => ({ name: b.name, address: b.address, city: b.city, state: b.state, pincode: b.pincode, phone: b.phone ?? "", email: b.email ?? "", gstin: b.gstin ?? "" });
type Form = Record<"consultationFee" | "therapySessionFee" | "homeVisitFee" | "travelChargePerKm" | "gstPercent" | "defaultSlotMinutes" | "openingTime" | "closingTime" | "cancellationHours" | "reminderHoursBefore" | "invoicePrefix", string>;

const TIMES: Option[] = Array.from({ length: 24 * 4 }, (_, i) => {
  const m = i * 15;
  const v = `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  const h = Math.floor(m / 60);
  return { value: v, label: `${h % 12 === 0 ? 12 : h % 12}:${String(m % 60).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}` };
});
const SLOTS: Option[] = [10, 15, 20, 30, 45, 60, 90, 120].map((n) => ({ value: String(n), label: `${n} min` }));

const toForm = (s: Settings): Form => ({
  consultationFee: String(Number(s.consultationFee)),
  therapySessionFee: String(Number(s.therapySessionFee)),
  homeVisitFee: String(Number(s.homeVisitFee)),
  travelChargePerKm: String(Number(s.travelChargePerKm)),
  gstPercent: String(Number(s.gstPercent)),
  defaultSlotMinutes: String(s.defaultSlotMinutes),
  openingTime: s.openingTime,
  closingTime: s.closingTime,
  cancellationHours: String(s.cancellationHours),
  reminderHoursBefore: String(s.reminderHoursBefore),
  invoicePrefix: s.invoicePrefix,
});

/** The API's rules for the settings form: fees 0 or more, GST 0-28, opening before closing, cancellation 0-72 and reminder 1-72 hours, prefix 1-10 characters. */
function formErrors(f: Form): Record<string, string | undefined> {
  const hours = (value: string, min: number, max: number) => {
    const n = Number(value);
    return value.trim() !== "" && Number.isInteger(n) && n >= min && n <= max ? undefined : `Enter ${min} to ${max}`;
  };
  const prefix = f.invoicePrefix.trim();
  return {
    consultationFee: amountProblem(f.consultationFee, "Fee"),
    therapySessionFee: amountProblem(f.therapySessionFee, "Fee"),
    homeVisitFee: amountProblem(f.homeVisitFee, "Fee"),
    travelChargePerKm: amountProblem(f.travelChargePerKm, "Fee"),
    gstPercent: amountProblem(f.gstPercent, "GST") ?? (Number(f.gstPercent) > 28 ? "GST can't be more than 28%" : undefined),
    closingTime: f.openingTime >= f.closingTime ? "Must be after opening" : undefined,
    cancellationHours: hours(f.cancellationHours, 0, 72),
    reminderHoursBefore: hours(f.reminderHoursBefore, 1, 72),
    invoicePrefix: !prefix ? "Invoice prefix is required" : prefix.length > 10 ? "Use 10 characters or fewer" : undefined,
  };
}

export default function SettingsScreen() {
  return (
    <RequireRole roles={["SUPER_ADMIN"]} title="Settings">
      <SettingsForm />
    </RequireRole>
  );
}

function SettingsForm() {
  const q = useQuery({ queryKey: qk.settings(), queryFn: () => api.get<Settings>("/settings") });
  // null = untouched → show the saved values
  const [draft, setDraft] = useState<Form | null>(null);
  const f: Form | null = draft ?? (q.data ? toForm(q.data) : null);
  const set = (k: keyof Form, value: string) => f && setDraft({ ...f, [k]: value });
  const num = (v: string) => v.replace(/[^\d.]/g, "");

  // The form is passed in when saving (not read from `f` here): the React Compiler would turn
  // `f!.x` in this callback into a change-check that crashes while settings are still loading.
  const save = useAction(
    (form: Form) =>
      api.patch<Settings>("/settings", {
        consultationFee: Number(form.consultationFee),
        therapySessionFee: Number(form.therapySessionFee),
        homeVisitFee: Number(form.homeVisitFee),
        travelChargePerKm: Number(form.travelChargePerKm),
        gstPercent: Number(form.gstPercent),
        defaultSlotMinutes: Number(form.defaultSlotMinutes),
        openingTime: form.openingTime,
        closingTime: form.closingTime,
        cancellationHours: Number(form.cancellationHours),
        reminderHoursBefore: Number(form.reminderHoursBefore),
        invoicePrefix: form.invoicePrefix.trim(),
      }),
    { refresh: ["settings"], onSuccess: () => setDraft(null) },
  );

  // `f` is null while the settings load; the hook still runs on every render, with nothing to check yet.
  const v = useValidation(f ? formErrors(f) : {}, fieldErrors(save.error));
  const err = v.err;
  const mark = v.mark;

  return (
    <Screen edges={["top", "bottom"]} refreshing={q.isRefetching} onRefresh={() => { setDraft(null); q.refetch(); }}>
      <TopBar title="Hospital settings" onBack={() => goBack("/more")} />
      {q.isLoading ? (
        <Loading />
      ) : q.error ? (
        <ErrorBox error={q.error} onRetry={() => q.refetch()} />
      ) : f && q.data ? (
        <>
          <ClinicDetails clinic={q.data.branch} />

          <SectionTitle>Fees (₹)</SectionTitle>
          <Card style={{ gap: space.md }}>
            <Row gap={space.sm} style={{ alignItems: "flex-start" }}>
              <View style={{ flex: 1 }}><Field label="Consultation" required error={err("consultationFee")}><Input value={f.consultationFee} onChangeText={(t) => set("consultationFee", num(t))} onBlur={() => mark("consultationFee")} invalid={!!err("consultationFee")} keyboardType="decimal-pad" /></Field></View>
              <View style={{ flex: 1 }}><Field label="Therapy session" required error={err("therapySessionFee")}><Input value={f.therapySessionFee} onChangeText={(t) => set("therapySessionFee", num(t))} onBlur={() => mark("therapySessionFee")} invalid={!!err("therapySessionFee")} keyboardType="decimal-pad" /></Field></View>
            </Row>
            <Row gap={space.sm} style={{ alignItems: "flex-start" }}>
              <View style={{ flex: 1 }}><Field label="Home visit" required error={err("homeVisitFee")}><Input value={f.homeVisitFee} onChangeText={(t) => set("homeVisitFee", num(t))} onBlur={() => mark("homeVisitFee")} invalid={!!err("homeVisitFee")} keyboardType="decimal-pad" /></Field></View>
              <View style={{ flex: 1 }}><Field label="Travel per km" required error={err("travelChargePerKm")}><Input value={f.travelChargePerKm} onChangeText={(t) => set("travelChargePerKm", num(t))} onBlur={() => mark("travelChargePerKm")} invalid={!!err("travelChargePerKm")} keyboardType="decimal-pad" /></Field></View>
            </Row>
            <Field label="GST %" required error={err("gstPercent")}><Input value={f.gstPercent} onChangeText={(t) => set("gstPercent", num(t))} onBlur={() => mark("gstPercent")} invalid={!!err("gstPercent")} keyboardType="decimal-pad" /></Field>
          </Card>

          <TreatmentPrices />

          <SectionTitle>Clinic hours & booking</SectionTitle>
          <Card style={{ gap: space.md }}>
            <Row gap={space.sm} style={{ alignItems: "flex-start" }}>
              <View style={{ flex: 1 }}><SelectField label="Opening" required value={f.openingTime} options={TIMES} onChange={(t) => set("openingTime", t)} /></View>
              <View style={{ flex: 1 }}><SelectField label="Closing" required error={err("closingTime")} value={f.closingTime} options={TIMES} onChange={(t) => set("closingTime", t)} /></View>
            </Row>
            <SelectField label="Default slot length" required value={f.defaultSlotMinutes} options={SLOTS} onChange={(t) => set("defaultSlotMinutes", t)} />
            <Row gap={space.sm} style={{ alignItems: "flex-start" }}>
              <View style={{ flex: 1 }}><Field label="Cancel up to (hours before)" required error={err("cancellationHours")}><Input value={f.cancellationHours} onChangeText={(t) => set("cancellationHours", t.replace(/\D/g, ""))} onBlur={() => mark("cancellationHours")} invalid={!!err("cancellationHours")} keyboardType="number-pad" /></Field></View>
              <View style={{ flex: 1 }}><Field label="Reminder (hours before)" required error={err("reminderHoursBefore")}><Input value={f.reminderHoursBefore} onChangeText={(t) => set("reminderHoursBefore", t.replace(/\D/g, ""))} onBlur={() => mark("reminderHoursBefore")} invalid={!!err("reminderHoursBefore")} keyboardType="number-pad" /></Field></View>
            </Row>
          </Card>

          <SectionTitle>Invoices</SectionTitle>
          <Card>
            <Field label="Invoice prefix" required error={err("invoicePrefix")}><Input value={f.invoicePrefix} onChangeText={(t) => set("invoicePrefix", t.toUpperCase())} onBlur={() => mark("invoicePrefix")} invalid={!!err("invoicePrefix")} autoCapitalize="characters" maxLength={10} /></Field>
          </Card>

          <ErrorBox error={save.error} />
          {save.isSuccess && !draft ? <Text style={{ color: colors.success, fontSize: 13 }}>✓ Settings saved</Text> : null}
          <FormProblem show={v.showSummary} />
          <Row>
            {draft ? <Button title="Discard" variant="ghost" onPress={() => setDraft(null)} style={{ flex: 1 }} /> : null}
            <Button title="Save settings" icon="save-outline" onPress={() => v.attempt(() => f && save.mutate(f))} disabled={!draft} loading={save.isPending} style={{ flex: 1 }} />
          </Row>
          {!draft ? <Muted style={{ fontSize: 12, textAlign: "center" }}>Change any value to enable Save.</Muted> : null}
        </>
      ) : null}
    </Screen>
  );
}

/**
 * Price per treatment, used when billing: pick a treatment on an invoice and its price is filled in.
 * Saves on its own (separate from the settings form above).
 */
function TreatmentPrices() {
  const q = useTreatmentPrices();
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [newName, setNewName] = useState("");
  const [newPrice, setNewPrice] = useState("");
  const rows = q.data ? q.data : [];
  const changed = rows.filter((r) => edits[r.category] !== undefined && Number(edits[r.category]) !== Number(r.price));
  // A new treatment needs a name (2+ characters) and a price, but only once one of the two has been started.
  const startedNew = newName.trim() !== "" || newPrice !== "";
  const adding = newName.trim().length >= 2 && newPrice !== "" && Number.isFinite(Number(newPrice));
  const errors: Record<string, string | undefined> = {
    newName: startedNew ? (newName.trim() === "" ? "Enter a name" : newName.trim().length < 2 ? "At least 2 characters" : undefined) : undefined,
    newPrice: startedNew ? (newPrice !== "" && Number.isFinite(Number(newPrice)) ? undefined : "Enter a price") : undefined,
  };
  // A price that was edited must still be a number. These cells are narrow, so the message is short.
  for (const r of rows) {
    const e = edits[r.category];
    if (e !== undefined) errors[`price-${r.category}`] = e !== "" && Number.isFinite(Number(e)) ? undefined : "Enter a price";
  }

  const save = useAction(
    () =>
      api.put("/settings/treatment-prices", {
        prices: [
          ...changed.map((r) => ({ category: r.category, price: Number(edits[r.category]) })),
          ...(adding ? [{ category: newName.trim(), price: Number(newPrice) }] : []),
        ],
      }),
    {
      refresh: ["settings"],
      onSuccess: () => {
        setEdits({});
        setNewName("");
        setNewPrice("");
      },
    },
  );
  const dirty = changed.length > 0 || adding;
  const v = useValidation(errors, fieldErrors(save.error));
  const err = v.err;
  const mark = v.mark;

  return (
    <>
      <SectionTitle>Treatment prices (₹ for 1 session)</SectionTitle>
      <Card style={{ gap: space.md }}>
        <Muted style={{ fontSize: 12 }}>The price of one session of each therapy. Package prices are worked out from these: the therapies chosen × the number of sessions.</Muted>
        {q.isLoading ? (
          <Loading />
        ) : q.error ? (
          <ErrorBox error={q.error} onRetry={() => q.refetch()} />
        ) : (
          rows.map((r) => {
            const rowError = err(`price-${r.category}`);
            return (
              <Row key={r.id} gap={space.sm}>
                <Text style={{ flex: 1 }} numberOfLines={1}>{r.category}</Text>
                <View style={{ width: 120, gap: 4 }}>
                  <Input
                    value={edits[r.category] !== undefined ? edits[r.category] : String(Number(r.price))}
                    onChangeText={(t) => setEdits((e) => ({ ...e, [r.category]: t.replace(/[^\d.]/g, "") }))}
                    onBlur={() => mark(`price-${r.category}`)}
                    invalid={!!rowError}
                    keyboardType="decimal-pad"
                    accessibilityLabel={`Price for ${r.category}`}
                  />
                  {rowError ? <FieldError>{rowError}</FieldError> : null}
                </View>
              </Row>
            );
          })
        )}
        <Row gap={space.sm} style={{ alignItems: "flex-start" }}>
          <View style={{ flex: 1 }}>
            <Field label="Add a treatment" required={startedNew} error={err("newName")}>
              <Input value={newName} onChangeText={setNewName} onBlur={() => mark("newName")} invalid={!!err("newName")} placeholder="Treatment name" />
            </Field>
          </View>
          <View style={{ width: 120 }}>
            <Field label="Price (₹)" required={startedNew} error={err("newPrice")}>
              <Input value={newPrice} onChangeText={(t) => setNewPrice(t.replace(/[^\d.]/g, ""))} onBlur={() => mark("newPrice")} invalid={!!err("newPrice")} placeholder="Price" keyboardType="decimal-pad" />
            </Field>
          </View>
        </Row>
        <ErrorBox error={save.error} />
        {save.isSuccess && !dirty ? <Text style={{ color: colors.success, fontSize: 13 }}>✓ Prices saved</Text> : null}
        <FormProblem show={v.showSummary} />
        <Button title="Save prices" icon="save-outline" onPress={() => v.attempt(() => save.mutate())} disabled={!dirty && !v.invalid} loading={save.isPending} />
      </Card>
    </>
  );
}

/** Name, address, phone, email and GSTIN shown in the header of every invoice and receipt. */
function ClinicDetails({ clinic }: { clinic: Clinic }) {
  const [draft, setDraft] = useState<ClinicForm | null>(null);
  const f = draft ?? toClinicForm(clinic);
  const set = (k: keyof ClinicForm, value: string) => setDraft({ ...f, [k]: value });
  // The form and branch id are passed in (not read from props here) — see the note on `save` above.
  const save = useAction(
    (body: { id: string; form: ClinicForm }) =>
      api.patch(`/branches/${body.id}`, {
        name: body.form.name.trim(),
        address: body.form.address.trim(),
        city: body.form.city.trim(),
        state: body.form.state.trim(),
        pincode: body.form.pincode.trim(),
        phone: body.form.phone.trim() || undefined,
        email: body.form.email.trim() || undefined,
        gstin: body.form.gstin.trim().toUpperCase() || undefined,
      }),
    { refresh: ["settings"], onSuccess: () => setDraft(null) },
  );
  // Required: name (2+ characters), address, city, state, 6-digit pincode. Email and GSTIN are checked only when filled in.
  const errors = {
    name: minLen(f.name, 2, "Clinic name"),
    address: need(f.address, "Address"),
    city: need(f.city, "City"),
    state: need(f.state, "State"),
    pincode: pincodeProblem(f.pincode),
    email: emailProblem(f.email),
    gstin: f.gstin.trim() && !/^[0-9A-Z]{15}$/i.test(f.gstin.trim()) ? "GSTIN must be 15 characters" : undefined,
  };
  const v = useValidation(errors, fieldErrors(save.error));
  const err = v.err;
  const mark = v.mark;

  return (
    <>
      <SectionTitle>Clinic details on bills</SectionTitle>
      <Card style={{ gap: space.md }}>
        <Muted style={{ fontSize: 12 }}>Printed with the Movement Hub logo at the top of every invoice and receipt.</Muted>
        <Field label="Clinic name" required error={err("name")}><Input value={f.name} onChangeText={(t) => set("name", t)} onBlur={() => mark("name")} invalid={!!err("name")} /></Field>
        <Field label="Address" required error={err("address")}><Input value={f.address} onChangeText={(t) => set("address", t)} onBlur={() => mark("address")} invalid={!!err("address")} placeholder="e.g. Plot 12, Road No. 3, Manikonda" multiline /></Field>
        <Row gap={space.sm} style={{ alignItems: "flex-start" }}>
          <View style={{ flex: 1 }}><Field label="City" required error={err("city")}><Input value={f.city} onChangeText={(t) => set("city", t)} onBlur={() => mark("city")} invalid={!!err("city")} /></Field></View>
          <View style={{ flex: 1 }}><Field label="State" required error={err("state")}><Input value={f.state} onChangeText={(t) => set("state", t)} onBlur={() => mark("state")} invalid={!!err("state")} /></Field></View>
        </Row>
        <Row gap={space.sm} style={{ alignItems: "flex-start" }}>
          <View style={{ flex: 1 }}><Field label="Pincode" required error={err("pincode")}><Input value={f.pincode} onChangeText={(t) => set("pincode", t.replace(/\D/g, "").slice(0, 6))} onBlur={() => mark("pincode")} invalid={!!err("pincode")} keyboardType="number-pad" /></Field></View>
          <View style={{ flex: 1 }}><Field label="Phone"><Input value={f.phone} onChangeText={(t) => set("phone", t)} keyboardType="phone-pad" /></Field></View>
        </Row>
        <Field label="Email" error={err("email")}><Input value={f.email} onChangeText={(t) => set("email", t)} onBlur={() => mark("email")} invalid={!!err("email")} keyboardType="email-address" autoCapitalize="none" /></Field>
        <Field label="GSTIN (optional)" error={err("gstin")}><Input value={f.gstin} onChangeText={(t) => set("gstin", t.toUpperCase())} onBlur={() => mark("gstin")} invalid={!!err("gstin")} autoCapitalize="characters" maxLength={15} /></Field>
        <ErrorBox error={save.error} />
        {save.isSuccess && !draft ? <Text style={{ color: colors.success, fontSize: 13 }}>✓ Clinic details saved</Text> : null}
        {draft ? (
          <>
            <FormProblem show={v.showSummary} />
            <Row>
              <Button title="Discard" variant="ghost" onPress={() => setDraft(null)} style={{ flex: 1 }} />
              <Button title="Save clinic details" icon="save-outline" onPress={() => v.attempt(() => save.mutate({ id: clinic.id, form: f }))} loading={save.isPending} style={{ flex: 1 }} />
            </Row>
          </>
        ) : null}
      </Card>
    </>
  );
}
