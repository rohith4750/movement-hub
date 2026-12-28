import { useEffect, useState } from "react";
import { Switch, View } from "react-native";
import { PinInput, PIN_LENGTH } from "@/components/pin-input";
import { Avatar, TopBar, Button, Card, ErrorBox, Field, FormProblem, H2, KeyValue, Loading, Muted, Row, Screen, Text } from "@/components/ui";
import { api, fieldErrors } from "@/lib/api";
import { useAuth, type Session } from "@/lib/auth";
import { unregisterPush } from "@/lib/push";
import { confirm } from "@/lib/confirm";
import { fingerprintSupported, saveFingerprint, savedAccounts, wantFingerprint, wantOf } from "@/lib/fingerprint";
import { label } from "@/lib/format";
import { useMe, useNotificationPrefs } from "@/lib/queries";
import { useAction } from "@/lib/refresh";
import { useValidation } from "@/lib/validation";
import { goBack, ListRow } from "@/components/form";
import { router } from "expo-router";
import { colors, space } from "@/theme";

/** Same weak-PIN rule as the API, for instant feedback. */
function pinProblem(pin: string) {
  if (pin.length !== PIN_LENGTH) return null;
  if (/^(\d)\1+$/.test(pin)) return "Too easy to guess (repeated digits)";
  const d = pin.split("").map(Number);
  if (d.every((x, i) => i === 0 || x === (d[i - 1] + 1) % 10) || d.every((x, i) => i === 0 || x === (d[i - 1] + 9) % 10)) return "Too easy to guess (sequential digits)";
  if (/^(\d\d)\1\1$/.test(pin) || /^(\d\d\d)\1$/.test(pin)) return "Too easy to guess (repeating pattern)";
  return null;
}

/**
 * The change-PIN form: the current PIN, a new 6-digit PIN that is not too easy to guess, and its confirmation, all required.
 * It is mounted only while it is open, so the boxes and the validation state start clean every time.
 * The PIN boxes have no blur event, so a box's message appears when its 6th digit is typed (as the weak-PIN and
 * mismatch notes always did) or when Save PIN is pressed.
 */
function ChangePinForm({ onCancel, onChanged }: { onCancel: () => void; onChanged: (session: Session, newPin: string) => void }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");

  // Nothing cached depends on the PIN, so no refresh group: the parent keeps this device's fresh session.
  const change = useAction(() => api.post<Session>("/auth/pin/change", { currentPin: current, newPin: next }), { onSuccess: (session) => onChanged(session, next) });

  const errors = {
    currentPin: !current ? "Current PIN is required" : current.length < PIN_LENGTH ? "Enter all 6 digits" : undefined,
    newPin: !next ? "New PIN is required" : next.length < PIN_LENGTH ? "Enter all 6 digits" : pinProblem(next) ?? undefined,
    again: !again ? "Confirm the new PIN" : again.length < PIN_LENGTH ? "Enter all 6 digits" : again !== next ? "The two PINs do not match" : undefined,
  };
  const v = useValidation(errors, fieldErrors(change.error));
  const err = v.err;
  const mark = v.mark;

  return (
    <View style={{ gap: space.md }}>
      <Field label="Current PIN" required error={err("currentPin")}>
        <PinInput value={current} onChange={setCurrent} onComplete={() => mark("currentPin")} error={!!err("currentPin")} autoFocus accessibilityLabel="Current PIN" />
      </Field>
      <Field label="New PIN" required error={err("newPin")}>
        <PinInput value={next} onChange={setNext} onComplete={() => mark("newPin")} error={!!err("newPin")} accessibilityLabel="New PIN" />
      </Field>
      <Field label="Confirm new PIN" required error={err("again")}>
        <PinInput value={again} onChange={setAgain} onComplete={() => mark("again")} error={!!err("again")} accessibilityLabel="Confirm new PIN" />
      </Field>
      <ErrorBox error={change.error} />
      <FormProblem show={v.showSummary} />
      <Row>
        <Button title="Cancel" variant="ghost" onPress={onCancel} style={{ flex: 1 }} />
        <Button title="Save PIN" onPress={() => v.attempt(() => change.mutate())} loading={change.isPending} style={{ flex: 1 }} />
      </Row>
    </View>
  );
}

/** One switch: alerts on this phone for visit changes and package reminders. Delivery itself is set up in lib/push.ts. */
function PushSwitch() {
  const prefs = useNotificationPrefs();
  const save = useAction((push: boolean) => api.put("/notifications/preferences", { push }), { refresh: ["preferences"] });
  const on = prefs.data ? prefs.data.push : true;
  return (
    <Card style={{ gap: space.sm }}>
      <Row style={{ justifyContent: "space-between" }}>
        <View style={{ flex: 1 }}>
          <H2>Notifications</H2>
          <Muted style={{ fontSize: 12 }}>New, moved or cancelled visits, and packages running out.</Muted>
        </View>
        <Switch value={on} onValueChange={(v) => save.mutate(v)} disabled={prefs.isLoading || save.isPending} trackColor={{ true: colors.gold600 }} accessibilityLabel="Notifications" />
      </Row>
      <ErrorBox error={save.error} />
    </Card>
  );
}

/**
 * Fingerprint sign-in on this phone (lib/fingerprint). On = the fingerprint unlocks this person's saved PIN. Turning it
 * on here can't save the PIN (the app doesn't keep it), so it is saved at the next PIN sign-in, without asking again.
 */
function FingerprintSwitch({ userId }: { userId: string }) {
  const [state, setState] = useState<"on" | "next" | "off" | null>(null);
  useEffect(() => {
    void Promise.all([savedAccounts(), wantOf(userId)]).then(([list, want]) =>
      setState(list.some((a) => a.id === userId) ? "on" : want === "yes" ? "next" : "off"),
    );
  }, [userId]);
  if (!fingerprintSupported() || state === null) return null;
  const change = async (on: boolean) => {
    await wantFingerprint(userId, on);
    setState(on ? "next" : "off");
  };
  return (
    <Card style={{ gap: space.sm }}>
      <Row style={{ justifyContent: "space-between" }}>
        <View style={{ flex: 1 }}>
          <H2>Fingerprint sign-in</H2>
          <Muted style={{ fontSize: 12 }}>
            {state === "on"
              ? "Touch the sensor instead of typing your PIN."
              : state === "next"
                ? "Sign in with your PIN once more to finish turning it on."
                : "Use your fingerprint instead of your PIN."}
          </Muted>
        </View>
        <Switch value={state !== "off"} onValueChange={(v) => void change(v)} trackColor={{ true: colors.gold600 }} accessibilityLabel="Fingerprint sign-in" />
      </Row>
    </Card>
  );
}

export default function Profile() {
  const signIn = useAuth((s) => s.signIn);
  const signOut = useAuth((s) => s.signOut);
  const refreshToken = useAuth((s) => s.refreshToken);
  const me = useMe();

  const [changing, setChanging] = useState(false);
  const [done, setDone] = useState(false);

  const logout = async () => {
    if (!(await confirm("Sign out?", "You'll need your PIN to sign in again.", "Sign out", true))) return;
    await unregisterPush(); // before the session ends, so this phone stops getting the previous person's alerts
    try {
      await api.post("/auth/logout", { refreshToken });
    } catch {
      /* signing out locally is enough if the server is unreachable */
    }
    await signOut();
  };

  return (
    <Screen edges={["top", "bottom"]} refreshing={me.isRefetching} onRefresh={() => me.refetch()}>
      <TopBar title="My account" onBack={() => goBack("/more")} />
      {me.data ? (
        <Card>
          <Row gap={space.md}>
            <Avatar name={me.data.name} size={60} tint={colors.gold100} />
            <View style={{ flex: 1 }}>
              <Text weight="bold" style={{ fontSize: 18 }} numberOfLines={1}>{me.data.name}</Text>
              <Muted>{label(me.data.role)}</Muted>
            </View>
          </Row>
        </Card>
      ) : null}

      {me.isLoading ? (
        <Loading />
      ) : me.error && !me.data ? (
        <ErrorBox error={me.error} onRetry={() => me.refetch()} />
      ) : me.data ? (
        <Card>
          <H2>Account</H2>
          <KeyValue k="Role" v={label(me.data.role)} />
          <KeyValue k="Mobile" v={me.data.phone} />
          {me.data.email ? <KeyValue k="Email" v={me.data.email} /> : null}
          <Muted style={{ fontSize: 12, marginTop: space.xs }}>To change your name, number or role, ask your admin.</Muted>
        </Card>
      ) : null}

      {me.data?.therapist ? (
        <ListRow
          icon="calendar-number-outline"
          title="My schedule & leave"
          subtitle="Working hours, request time off"
          onPress={() => router.push({ pathname: "/therapist/[id]", params: { id: me.data!.therapist!.id } })}
        />
      ) : null}

      <PushSwitch />

      {me.data ? <FingerprintSwitch userId={me.data.id} /> : null}

      <Card style={{ gap: space.md }}>
        <Row style={{ justifyContent: "space-between" }}>
          <H2>App PIN</H2>
          {!changing ? (
            <Button
              title="Change PIN"
              variant="ghost"
              small
              icon="key-outline"
              onPress={() => {
                setDone(false);
                setChanging(true);
              }}
            />
          ) : null}
        </Row>
        {done ? <Text style={{ color: colors.success }}>✓ PIN changed. Other devices have been signed out.</Text> : null}
        {changing ? (
          <ChangePinForm
            onCancel={() => setChanging(false)}
            onChanged={(session, newPin) => {
              void signIn(session); // other devices are signed out; this one keeps a fresh session
              // Keep fingerprint sign-in working: save the new PIN behind the fingerprint (the phone asks for it).
              const user = { id: session.user.id, name: session.user.name };
              void savedAccounts().then((list) => {
                if (list.some((a) => a.id === user.id)) void saveFingerprint(newPin, user);
              });
              setChanging(false);
              setDone(true);
            }}
          />
        ) : (
          <Muted style={{ fontSize: 12 }}>Forgot your PIN? An admin can reset it in More → Staff.</Muted>
        )}
      </Card>

      <Button title="Sign out" variant="danger" icon="log-out-outline" onPress={logout} />
      <Muted style={{ textAlign: "center", fontSize: 12 }}>Movement Hub – Physiotherapy &amp; Rehab · Staff app</Muted>
    </Screen>
  );
}
