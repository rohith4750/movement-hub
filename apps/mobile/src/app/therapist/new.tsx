import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { Alert, Pressable, StyleSheet, Switch, View } from "react-native";
import { PinFields, pinErrors } from "@/components/admin-pin";
import { RequireRole, SectionTitle, goBack } from "@/components/form";
import { Button, Card, Chips, ErrorBox, Field, FormProblem, Input, Muted, Row, Screen, Text, TopBar } from "@/components/ui";
import { api, fieldErrors } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { label } from "@/lib/format";
import { qk } from "@/lib/query-keys";
import { useAction } from "@/lib/refresh";
import { minLen, phoneProblem, requiredEmailProblem, useValidation } from "@/lib/validation";
import { colors, radius, space } from "@/theme";

const SWATCHES = ["#1b2160", "#b45309", "#047857", "#7c3aed", "#be123c", "#0e7490", "#c9a14a", "#4d7c0f"];

export default function NewTherapistScreen() {
  return (
    <RequireRole roles={["ADMIN"]} title="Add physiotherapist">
      <NewTherapist />
    </RequireRole>
  );
}

function NewTherapist() {
  const specs = useQuery({ queryKey: qk.specializations(), queryFn: () => api.get<{ id: string; name: string }[]>("/specializations") });
  const [f, setF] = useState({ name: "", email: "", phone: "", qualification: "BPT", experienceYears: "0", colorTag: SWATCHES[0], isAvailableForHomeVisit: false });
  const [specIds, setSpecIds] = useState<string[]>([]);
  const [pin, setPin] = useState("");
  const [confirm, setConfirm] = useState("");
  // Junior physio, or an MH Admin (founder) who also treats patients. Only an MH Admin may create another.
  const myRole = useAuth((s) => (s.user ? s.user.role : ""));
  const canMakeAdmin = myRole === "SUPER_ADMIN";
  const [access, setAccess] = useState<"PHYSIOTHERAPIST" | "SUPER_ADMIN">("PHYSIOTHERAPIST");

  const create = useAction(
    () =>
      api.post<{ id: string; emailed?: boolean; tempPassword?: string }>("/therapists", {
        name: f.name.trim(),
        email: f.email.trim(),
        phone: f.phone.trim(),
        qualification: f.qualification.trim(),
        experienceYears: Number(f.experienceYears) || 0,
        colorTag: f.colorTag,
        isAvailableForHomeVisit: f.isAvailableForHomeVisit,
        specializationIds: specIds,
        pin,
        access,
      }),
    {
      refresh: ["staff", "schedule"],
      confirm: () => ({ title: access === "SUPER_ADMIN" ? "Add MH Admin (founder)?" : "Add physiotherapist?", message: `${f.name.trim()} · ${f.phone.trim()}${access === "SUPER_ADMIN" ? " · full control of the clinic and treats patients" : ""}. Their web password is made automatically and emailed to ${f.email.trim()}.`, ok: "Add" }),
      onSuccess: (t) => {
        const sentTo = f.email.trim();
        if (t.tempPassword) Alert.alert("Email could not be sent", `Give this web password to ${f.name.trim()} yourself:\n\n${t.tempPassword}\n\nIt is shown only now.`);
        else if (t.emailed) Alert.alert("Physiotherapist added", `Their web password was emailed to ${sentTo}.`);
        router.replace({ pathname: "/therapist/[id]", params: { id: t.id } });
      },
    },
  );

  // What the API requires: name and qualification of 2+ characters, an email, a mobile number and the app PIN. The web
  // password is made by the system and emailed to the physio. Experience is digits only and optional (it counts as 0 when empty).
  // Qualification sits in a narrower cell than the others, so its message is a little shorter.
  const qualification = f.qualification.trim();
  const errors = {
    name: minLen(f.name, 2, "Name"),
    email: requiredEmailProblem(f.email),
    phone: phoneProblem(f.phone),
    qualification: !qualification ? "Qualification is required" : qualification.length < 2 ? "At least 2 characters" : undefined,
    ...pinErrors(pin, confirm),
  };
  // Also shows what the server rejected, e.g. "This email address is already in use".
  const v = useValidation(errors, fieldErrors(create.error));
  const err = v.err;
  const mark = v.mark;

  return (
    <Screen edges={["top", "bottom"]}>
      <TopBar title="Add physiotherapist" onBack={() => goBack("/therapists")} />
      {canMakeAdmin ? (
        <Card style={{ gap: space.sm }}>
          <Text weight="semibold">Access</Text>
          <Chips<"PHYSIOTHERAPIST" | "SUPER_ADMIN">
            value={access}
            onChange={setAccess}
            options={[{ value: "PHYSIOTHERAPIST", label: "Physio (junior)" }, { value: "SUPER_ADMIN", label: "MH Admin (founder)" }]}
          />
          <Muted style={{ fontSize: 12 }}>
            {access === "SUPER_ADMIN" ? "Treats patients like a physio and has full control: staff, juniors' slots and leave, salaries, settings, reports." : "Sees and treats their own patients, adds their own free time. No control over others."}
          </Muted>
        </Card>
      ) : (
        <Muted style={{ fontSize: 12 }}>Signed in as {label(myRole)}. To add an MH Admin (founder), sign in with an MH Admin account.</Muted>
      )}

      <Card style={{ gap: space.md }}>
        <Field label="Full name" required error={err("name")}><Input value={f.name} onChangeText={(t) => setF({ ...f, name: t })} onBlur={() => mark("name")} invalid={!!err("name")} autoCapitalize="words" /></Field>
        <Field label="Email" required error={err("email")}><Input value={f.email} onChangeText={(t) => setF({ ...f, email: t })} onBlur={() => mark("email")} invalid={!!err("email")} keyboardType="email-address" autoCapitalize="none" autoComplete="email" /></Field>
        <Field label="Mobile number" required error={err("phone")}><Input value={f.phone} onChangeText={(t) => setF({ ...f, phone: t })} onBlur={() => mark("phone")} invalid={!!err("phone")} keyboardType="phone-pad" placeholder="98765 43210" /></Field>
        <Row gap={space.sm} style={{ alignItems: "flex-start" }}>
          <View style={{ flex: 2 }}><Field label="Qualification" required error={err("qualification")}><Input value={f.qualification} onChangeText={(t) => setF({ ...f, qualification: t })} onBlur={() => mark("qualification")} invalid={!!err("qualification")} /></Field></View>
          <View style={{ flex: 1 }}><Field label="Experience (yrs)"><Input value={f.experienceYears} onChangeText={(t) => setF({ ...f, experienceYears: t.replace(/\D/g, "").slice(0, 2) })} keyboardType="number-pad" /></Field></View>
        </Row>
        <Field label="Calendar colour">
          <View style={styles.swatches}>
            {SWATCHES.map((c) => (
              <Pressable key={c} onPress={() => setF({ ...f, colorTag: c })} accessibilityRole="button" accessibilityLabel={`Colour ${c}`} accessibilityState={{ selected: f.colorTag === c }} style={[styles.swatch, { backgroundColor: c }, f.colorTag === c && styles.swatchOn]} />
            ))}
          </View>
        </Field>
        <Row style={{ justifyContent: "space-between" }}>
          <Text>Does home visits</Text>
          <Switch value={f.isAvailableForHomeVisit} onValueChange={(on) => setF({ ...f, isAvailableForHomeVisit: on })} trackColor={{ true: colors.gold500, false: colors.navy100 }} thumbColor={colors.white} />
        </Row>
        <Field label="Specializations">
          <View style={styles.swatches}>
            {(specs.data ?? []).map((s) => {
              const on = specIds.includes(s.id);
              return (
                <Pressable key={s.id} onPress={() => setSpecIds(on ? specIds.filter((x) => x !== s.id) : [...specIds, s.id])} accessibilityRole="button" accessibilityState={{ selected: on }} style={[styles.chip, on && styles.chipOn]}>
                  <Text weight={on ? "semibold" : "regular"} style={{ fontSize: 13 }}>{s.name}</Text>
                </Pressable>
              );
            })}
            {specs.data?.length === 0 ? <Muted style={{ fontSize: 12 }}>No specializations defined.</Muted> : null}
          </View>
        </Field>
      </Card>

      <SectionTitle>Web portal sign-in</SectionTitle>
      <Card>
        <Muted>The web password is made automatically and emailed to the address above.</Muted>
      </Card>

      <SectionTitle>Mobile app sign-in</SectionTitle>
      <Card gold>
        <PinFields pin={pin} confirm={confirm} onPin={setPin} onConfirm={setConfirm} error={err} mark={mark} />
      </Card>

      <ErrorBox error={create.error} />
      <FormProblem show={v.showSummary} />
      <Button title={create.isPending ? "Creating…" : "Create physiotherapist"} icon="checkmark-circle-outline" onPress={() => v.attempt(() => create.mutate())} loading={create.isPending} />
      <Muted style={{ fontSize: 12 }}>After creating, they add their own slots (More → My slots) so patients can be booked with them.</Muted>
    </Screen>
  );
}

const styles = StyleSheet.create({
  swatches: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  swatch: { width: 34, height: 34, borderRadius: 17, borderWidth: 2, borderColor: "transparent" },
  swatchOn: { borderColor: colors.gold500, transform: [{ scale: 1.1 }] },
  chip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white },
  chipOn: { backgroundColor: colors.gold100, borderColor: colors.gold500 },
});
