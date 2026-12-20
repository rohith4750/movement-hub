import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { PinBadge, SetPinSheet } from "@/components/admin-pin";
import { RequireRole, Sheet, goBack } from "@/components/form";
import { Button, Card, Empty, ErrorBox, Field, FormProblem, Input, Loading, Muted, Row, Screen, Text, TopBar } from "@/components/ui";
import { api, fieldErrors } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { confirm } from "@/lib/confirm";
import { dateTime, label } from "@/lib/format";
import { qk } from "@/lib/query-keys";
import { useAction } from "@/lib/refresh";
import { minLen, phoneProblem, requiredEmailProblem, useValidation } from "@/lib/validation";
import { colors, radius, space } from "@/theme";

interface Staff { id: string; name: string; email: string | null; phone: string; role: string; isActive: boolean; lastLoginAt: string | null; hasPin: boolean }

export default function StaffScreen() {
  return (
    <RequireRole roles={["ADMIN"]} title="Staff">
      <StaffList />
    </RequireRole>
  );
}

function StaffList() {
  const me = useAuth((s) => s.user);
  const isSuper = me?.role === "SUPER_ADMIN";
  const [pinFor, setPinFor] = useState<Staff | null>(null);
  const [editing, setEditing] = useState<Staff | null>(null);
  const q = useQuery({ queryKey: qk.users(), queryFn: () => api.page<Staff>("/users", { limit: 100 }) });

  const remove = useAction(
    async (u: Staff) => {
      if (!(await confirm(`Delete ${u.name}?`, `${u.name} (${label(u.role)}) will be signed out of the web and app and can no longer sign in. Past records stay for history.`, "Delete", true))) return null;
      return api.del(`/users/${u.id}`);
    },
    { refresh: ["staff"] },
  );

  const rows = q.data?.data ?? [];
  const withoutPin = rows.filter((u) => !u.hasPin).length;

  return (
    <Screen
      edges={["top", "bottom"]}
      refreshing={q.isRefetching}
      onRefresh={() => q.refetch()}
      footer={<Button title="Add Super Admin" variant="gold" icon="person-add-outline" onPress={() => router.push("/staff/new")} />}
    >
      <TopBar title="Staff accounts" onBack={() => goBack("/more")} />
      <Muted style={{ fontSize: 12 }}>Web: email/phone + password · App: personal 6-digit PIN. Add physiotherapists from Therapists so their schedule is created.</Muted>
      {withoutPin > 0 ? (
        <View style={styles.banner}>
          <Text style={{ color: colors.warning, fontSize: 13 }}>{withoutPin} staff member{withoutPin > 1 ? "s" : ""} can&apos;t use the mobile app yet. Tap Set PIN to give access.</Text>
        </View>
      ) : null}
      <ErrorBox error={remove.error} />
      {q.isLoading ? (
        <Loading />
      ) : q.error && !q.data ? (
        <ErrorBox error={q.error} onRetry={() => q.refetch()} />
      ) : rows.length === 0 ? (
        <Empty icon="people-outline" title="No staff" />
      ) : (
        <View style={{ gap: space.sm }}>
          {rows.map((u) => {
            const canPin = u.role !== "SUPER_ADMIN" || isSuper;
            const self = u.id === me?.id;
            return (
              <Card key={u.id}>
                <Row style={{ justifyContent: "space-between" }}>
                  <Text weight="bold" style={{ fontSize: 15, flex: 1 }} numberOfLines={2}>{u.name}{self ? " (you)" : ""}</Text>
                  <Muted style={{ fontSize: 12 }}>{label(u.role)}</Muted>
                </Row>
                <Muted style={{ fontSize: 12 }}>{u.phone}{u.email ? ` · ${u.email}` : ""}</Muted>
                <Row style={{ justifyContent: "space-between" }}>
                  <PinBadge hasPin={u.hasPin} />
                  <Muted style={{ fontSize: 11 }}>Last login: {dateTime(u.lastLoginAt)}</Muted>
                </Row>
                <Row style={{ marginTop: 4 }}>
                  {canPin ? <Button title="Edit" variant="ghost" small icon="create-outline" onPress={() => setEditing(u)} style={{ flex: 1 }} /> : null}
                  {canPin ? <Button title={u.hasPin ? "Reset PIN" : "Set PIN"} variant="ghost" small icon="key-outline" onPress={() => setPinFor(u)} style={{ flex: 1 }} /> : null}
                  {!self ? <Button title="Delete" variant="danger" small icon="trash-outline" onPress={() => remove.mutate(u)} disabled={remove.isPending} style={{ flex: 1 }} /> : null}
                </Row>
                {!canPin ? <Muted style={{ fontSize: 11 }}>Only a Super Admin can change a Super Admin&apos;s details or PIN.</Muted> : null}
              </Card>
            );
          })}
        </View>
      )}
      <SetPinSheet user={pinFor} onClose={() => setPinFor(null)} />
      <EditStaffSheet key={editing ? editing.id : "closed"} user={editing} onClose={() => setEditing(null)} />
    </Screen>
  );
}

/**
 * Change a staff member's name, email or mobile number (PATCH /users/:id). Only changed fields are sent. The email is
 * where their web sign-in codes and leave emails go. Keyed by the user, so the form starts fresh each time it opens.
 */
function EditStaffSheet({ user, onClose }: { user: Staff | null; onClose: () => void }) {
  const [f, setF] = useState({ name: user ? user.name : "", email: user ? user.email ?? "" : "", phone: user ? user.phone : "" });
  // Plain values, not user!.x inside callbacks (React Compiler optional-chain crash while closed).
  const userId = user ? user.id : "";
  const before = { name: user ? user.name : "", email: user ? (user.email ?? "").toLowerCase() : "", phone: user ? user.phone : "" };
  const changes = {
    ...(f.name.trim() !== before.name ? { name: f.name.trim() } : {}),
    ...(f.email.trim().toLowerCase() !== before.email ? { email: f.email.trim().toLowerCase() } : {}),
    ...(f.phone.trim() !== before.phone ? { phone: f.phone.trim() } : {}),
  };
  const nothingChanged = Object.keys(changes).length === 0;
  const save = useAction(() => (nothingChanged ? Promise.resolve(null) : api.patch(`/users/${userId}`, changes)), { refresh: ["staff"], onSuccess: () => onClose() });
  // What the API requires: name 2+ characters, a valid email, a mobile number.
  const v = useValidation(
    { name: minLen(f.name, 2, "Name"), email: requiredEmailProblem(f.email), phone: phoneProblem(f.phone) },
    fieldErrors(save.error),
  );
  return (
    <Sheet
      open={!!user}
      onClose={onClose}
      title="Edit staff details"
      footer={
        <View style={{ gap: space.sm }}>
          <FormProblem show={v.showSummary} />
          <Button title={save.isPending ? "Saving…" : "Save"} icon="checkmark-circle-outline" onPress={() => v.attempt(() => save.mutate())} loading={save.isPending} />
        </View>
      }
    >
      <Field label="Name" required error={v.err("name")}>
        <Input value={f.name} onChangeText={(t) => setF({ ...f, name: t })} onBlur={() => v.mark("name")} invalid={!!v.err("name")} autoCapitalize="words" />
      </Field>
      <Field label="Email" required error={v.err("email")} hint="Web sign-in codes and leave emails go here.">
        <Input value={f.email} onChangeText={(t) => setF({ ...f, email: t })} onBlur={() => v.mark("email")} invalid={!!v.err("email")} keyboardType="email-address" autoCapitalize="none" autoComplete="email" />
      </Field>
      <Field label="Mobile number" required error={v.err("phone")}>
        <Input value={f.phone} onChangeText={(t) => setF({ ...f, phone: t })} onBlur={() => v.mark("phone")} invalid={!!v.err("phone")} keyboardType="phone-pad" />
      </Field>
      <ErrorBox error={save.error} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  banner: { backgroundColor: colors.warningBg, borderRadius: radius.md, padding: space.md, borderWidth: 1, borderColor: "#C98A12" },
});
