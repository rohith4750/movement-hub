import Ionicons from "@expo/vector-icons/Ionicons";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { api, fieldErrors } from "@/lib/api";
import { useAction } from "@/lib/refresh";
import { pinPairProblems, useValidation } from "@/lib/validation";
import { colors, space } from "@/theme";
import { Sheet } from "./form";
import { Button, ErrorBox, Field, FieldError, FormProblem, Input, Muted, Row, Text } from "./ui";

export const PIN_LENGTH = 6;

/** The weak-PIN rules, mirroring the API / web ones. Returns the reason a 6-digit PIN is too easy to guess, else null. */
function weakPinProblem(pin: string): string | null {
  if (/^(\d)\1+$/.test(pin)) return "Too easy to guess (repeated digits)";
  const d = pin.split("").map(Number);
  const up = d.every((x, i) => i === 0 || x === (d[i - 1] + 1) % 10);
  const down = d.every((x, i) => i === 0 || x === (d[i - 1] + 9) % 10);
  if (up || down) return "Too easy to guess (sequential digits)";
  if (/^(\d\d)\1\1$/.test(pin) || /^(\d\d\d)\1$/.test(pin)) return "Too easy to guess (repeating pattern)";
  if (["112233", "102030", "147258", "159753", "123321", "696969"].includes(pin)) return "Too easy to guess";
  return null;
}

/** Mirrors the API / web weak-PIN rules so admins get instant feedback. */
export function pinProblem(pin: string, confirm: string): string | null {
  if (!pin) return "Enter a 6-digit PIN";
  if (!/^\d{6}$/.test(pin)) return "PIN must be exactly 6 digits";
  const weak = weakPinProblem(pin);
  if (weak) return weak;
  if (pin !== confirm) return "PINs don't match";
  return null;
}

/**
 * Per-field messages for a new-PIN form, for `useValidation`: keys "pin" and "confirm", the ones PinFields asks its
 * `error` / `mark` for. The PIN box also gets the weak-PIN reason once it is 6 digits.
 */
export function pinErrors(pin: string, confirm: string): { pin?: string; confirm?: string } {
  const pair = pinPairProblems(pin, confirm);
  return { pin: pair.pin ?? weakPinProblem(pin) ?? undefined, confirm: pair.confirm };
}

const clean = (v: string) => v.replace(/\D/g, "").slice(0, PIN_LENGTH);

/**
 * PIN + confirm (masked, numeric) with show/hide. Both boxes are required (red asterisk). `error(key)` / `mark(key)`
 * (keys "pin" and "confirm") are the screen's useValidation `err` / `mark`. The two boxes sit side by side, so their
 * message is one full-width line under the pair (the PIN's first, then the confirmation's) instead of two narrow ones
 * that would wrap; the box in trouble gets the red border. With no problem to show, the line is the usual hint.
 */
export function PinFields({
  pin,
  confirm,
  onPin,
  onConfirm,
  error,
  mark,
}: {
  pin: string;
  confirm: string;
  onPin: (v: string) => void;
  onConfirm: (v: string) => void;
  error?: (key: string) => string | undefined;
  mark?: (key: string) => void;
}) {
  const [show, setShow] = useState(false);
  // Plain values, computed here rather than inside the handlers below.
  const pinError = error ? error("pin") : undefined;
  const confirmError = error ? error("confirm") : undefined;
  const shown = pinError ?? confirmError;
  const good = !!pin && !pinProblem(pin, confirm);
  const touch = (key: string) => {
    if (mark) mark(key);
  };
  return (
    <View style={{ gap: space.sm }}>
      <Row gap={space.sm} style={{ alignItems: "flex-start" }}>
        <View style={{ flex: 1 }}>
          <Field label="App PIN" required>
            <Input value={pin} onChangeText={(t) => onPin(clean(t))} onBlur={() => touch("pin")} invalid={!!pinError} keyboardType="number-pad" secureTextEntry={!show} maxLength={6} placeholder="••••••" autoComplete="off" style={{ letterSpacing: 4 }} />
          </Field>
        </View>
        <View style={{ flex: 1 }}>
          <Field label="Confirm PIN" required>
            <Input value={confirm} onChangeText={(t) => onConfirm(clean(t))} onBlur={() => touch("confirm")} invalid={!!confirmError} keyboardType="number-pad" secureTextEntry={!show} maxLength={6} placeholder="••••••" autoComplete="off" style={{ letterSpacing: 4 }} />
          </Field>
        </View>
      </Row>
      <Row style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
        <View style={{ flex: 1 }}>
          {shown ? (
            <FieldError>{shown}</FieldError>
          ) : (
            <Text style={{ fontSize: 12, color: good ? colors.success : colors.muted }}>
              {good ? "✓ PIN looks good" : "6 digits, different for every staff member. This PIN alone signs them in to the app."}
            </Text>
          )}
        </View>
        <Pressable onPress={() => setShow((s) => !s)} hitSlop={8} accessibilityRole="button" accessibilityLabel={show ? "Hide PIN" : "Show PIN"}>
          <Row gap={4}>
            <Ionicons name={show ? "eye-off-outline" : "eye-outline"} size={16} color={colors.muted} />
            <Muted style={{ fontSize: 12 }}>{show ? "Hide" : "Show"}</Muted>
          </Row>
        </Pressable>
      </Row>
    </View>
  );
}

/** Small PIN status pill. */
export function PinBadge({ hasPin }: { hasPin?: boolean }) {
  return (
    <View style={{ alignSelf: "flex-start", paddingHorizontal: 10, paddingVertical: 3, borderRadius: 12, borderWidth: 1, borderColor: hasPin ? colors.success : colors.warning, backgroundColor: hasPin ? colors.successBg : colors.warningBg }}>
      <Text weight="semibold" style={{ fontSize: 11, color: hasPin ? colors.success : colors.warning }}>{hasPin ? "App PIN ✓" : "No app PIN"}</Text>
    </View>
  );
}

type PinUser = { id: string; name: string; hasPin?: boolean };

/**
 * Admin sheet to set / reset someone's app PIN (POST /users/:id/pin). Open by passing a user; null closes.
 * The form is keyed by the user (and "closed" while no one is chosen), so it is mounted fresh each time the sheet
 * opens: the PIN boxes and the touched / submitted validation state always start clean.
 */
export function SetPinSheet({ user, onClose }: { user: PinUser | null; onClose: () => void }) {
  return <SetPinForm key={user ? user.id : "closed"} user={user} onClose={onClose} />;
}

function SetPinForm({ user, onClose }: { user: PinUser | null; onClose: () => void }) {
  const [pin, setPin] = useState("");
  const [confirm, setConfirm] = useState("");
  const close = () => {
    setPin("");
    setConfirm("");
    save.reset();
    onClose();
  };
  // Plain id, not user!.id inside the callback: the React Compiler would turn that into a
  // change-check that crashes while the sheet is closed (user = null).
  const userId = user ? user.id : "";
  const save = useAction(() => api.post(`/users/${userId}/pin`, { pin }), { refresh: ["staff"], onSuccess: () => close() });
  // Required: 6 digits, not a weak one, and the confirmation must match.
  const v = useValidation(pinErrors(pin, confirm), fieldErrors(save.error));
  return (
    <Sheet
      open={!!user}
      onClose={close}
      title={`${user?.hasPin ? "Reset" : "Set"} app PIN`}
      footer={
        <View style={{ gap: space.sm }}>
          <FormProblem show={v.showSummary} />
          <Button title={save.isPending ? "Saving…" : "Save PIN"} icon="key-outline" onPress={() => v.attempt(() => save.mutate())} loading={save.isPending} />
        </View>
      }
    >
      <Muted>
        {user?.name} signs in to the mobile app with this PIN only, so it must be different from everyone else&apos;s. Saving signs them out of the app on all devices and unlocks the account if it was locked.
      </Muted>
      <PinFields pin={pin} confirm={confirm} onPin={setPin} onConfirm={setConfirm} error={v.err} mark={v.mark} />
      <ErrorBox error={save.error} />
    </Sheet>
  );
}
