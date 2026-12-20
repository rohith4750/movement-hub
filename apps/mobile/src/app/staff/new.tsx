import { router } from "expo-router";
import { useState } from "react";
import { PinFields, pinErrors } from "@/components/admin-pin";
import { RequireRole, SectionTitle, goBack } from "@/components/form";
import { Button, Card, ErrorBox, Field, FormProblem, Input, Muted, Screen, TopBar } from "@/components/ui";
import { api, fieldErrors } from "@/lib/api";
import { useAction } from "@/lib/refresh";
import { minLen, phoneProblem, requiredEmailProblem, useValidation } from "@/lib/validation";
import { space } from "@/theme";


export default function NewStaffScreen() {
  return (
    <RequireRole roles={["SUPER_ADMIN"]} title="Add Super Admin">
      <NewStaff />
    </RequireRole>
  );
}

function NewStaff() {
  const [f, setF] = useState({ name: "", email: "", phone: "", password: "" });
  const [pin, setPin] = useState("");
  const [confirm, setConfirm] = useState("");

  const create = useAction(() => api.post("/users", { name: f.name.trim(), email: f.email.trim(), phone: f.phone.trim(), role: "SUPER_ADMIN", password: f.password, pin }), {
    refresh: ["staff"],
    confirm: () => ({ title: "Add Super Admin?", message: `${f.name.trim()} gets full access to everything in the clinic's app.`, ok: "Add" }),
    onSuccess: () => router.replace("/staff"),
  });

  // What the API requires: a name of 2+ characters, an email, a mobile number, a temporary web password of 8+ characters, and the app PIN.
  const errors = {
    name: minLen(f.name, 2, "Name"),
    email: requiredEmailProblem(f.email),
    phone: phoneProblem(f.phone),
    password: !f.password ? "Password is required" : f.password.length < 8 ? "Password must be at least 8 characters" : undefined,
    ...pinErrors(pin, confirm),
  };
  // Also shows what the server rejected, e.g. "This email address is already in use".
  const v = useValidation(errors, fieldErrors(create.error));
  const err = v.err;
  const mark = v.mark;

  return (
    <Screen edges={["top", "bottom"]}>
      <TopBar title="Add Super Admin" onBack={() => goBack("/staff")} />
      <Card style={{ gap: space.md }}>
        <Field label="Name" required error={err("name")}><Input value={f.name} onChangeText={(t) => setF({ ...f, name: t })} onBlur={() => mark("name")} invalid={!!err("name")} autoCapitalize="words" /></Field>
        <Field label="Email" required error={err("email")}><Input value={f.email} onChangeText={(t) => setF({ ...f, email: t })} onBlur={() => mark("email")} invalid={!!err("email")} keyboardType="email-address" autoCapitalize="none" autoComplete="email" /></Field>
        <Field label="Mobile number" required error={err("phone")}><Input value={f.phone} onChangeText={(t) => setF({ ...f, phone: t })} onBlur={() => mark("phone")} invalid={!!err("phone")} keyboardType="phone-pad" placeholder="98765 43210" /></Field>
        <Muted style={{ fontSize: 12 }}>Creates a Super Admin (full access). Add physiotherapists from Therapists so their schedule is set up.</Muted>
      </Card>

      <SectionTitle>Web portal sign-in</SectionTitle>
      <Card>
        <Field label="Temporary password (min 8 characters)" required error={err("password")}><Input value={f.password} onChangeText={(t) => setF({ ...f, password: t })} onBlur={() => mark("password")} invalid={!!err("password")} secureTextEntry autoComplete="new-password" /></Field>
      </Card>

      <SectionTitle>Mobile app sign-in</SectionTitle>
      <Card gold>
        <PinFields pin={pin} confirm={confirm} onPin={setPin} onConfirm={setConfirm} error={err} mark={mark} />
      </Card>

      <ErrorBox error={create.error} />
      <FormProblem show={v.showSummary} />
      <Button title={create.isPending ? "Creating…" : "Create Super Admin"} icon="checkmark-circle-outline" onPress={() => v.attempt(() => create.mutate())} loading={create.isPending} />
    </Screen>
  );
}
