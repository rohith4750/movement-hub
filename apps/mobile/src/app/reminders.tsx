import Ionicons from "@expo/vector-icons/Ionicons";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Linking, Pressable, StyleSheet, View } from "react-native";
import { goBack, RequireRole } from "@/components/form";
import { Button, Card, Chips, Empty, ErrorBox, Muted, Row, Screen, SkeletonCards, Text, TopBar } from "@/components/ui";
import { api } from "@/lib/api";
import { addDays, time, today } from "@/lib/format";
import { qk } from "@/lib/query-keys";
import { useAction } from "@/lib/refresh";
import { colors, radius, space } from "@/theme";

type Day = "tomorrow" | "today";
type Reminder = { how: "auto" | "manual"; status: "QUEUED" | "SENT" | "DELIVERED" | "FAILED"; at: string; by: string | null; error: string | null };
interface Item {
  appointmentId: string;
  appointmentNo: string;
  time: string;
  typeLabel: string;
  home: boolean;
  patient: { id: string; name: string; phone: string };
  therapist: string;
  reminder: Reminder | null;
  message: string;
  whatsappUrl: string;
}
interface Res {
  date: string;
  autoEnabled: boolean;
  items: Item[];
}

/** Front desk: remind patients about their visits on WhatsApp, the evening before (or the same morning). */
export default function RemindersScreen() {
  return (
    <RequireRole roles={["ADMIN", "RECEPTIONIST"]} title="Visit reminders">
      <Reminders />
    </RequireRole>
  );
}

const done = (r: Reminder | null) => !!r && r.status !== "FAILED";

function Reminders() {
  const [day, setDay] = useState<Day>("tomorrow");
  const date = day === "today" ? today() : addDays(today(), 1);
  const q = useQuery({ queryKey: qk.reminders(date), queryFn: () => api.get<Res>("/reminders", { date }) });
  const items = q.data ? q.data.items : [];
  const autoEnabled = q.data ? q.data.autoEnabled : false;
  const sent = items.filter((i) => done(i.reminder)).length;

  // Which card's WhatsApp button is busy (plain state, not mutation variables, for the React Compiler).
  const [busyId, setBusyId] = useState("");
  const send = useAction(
    async (item: Item) => {
      setBusyId(item.appointmentId);
      try {
        await Linking.openURL(item.whatsappUrl);
      } catch {
        throw new Error("Couldn't open WhatsApp on this phone.");
      }
      // Opened WhatsApp with the message filled in: record who sent it (the person taps Send in WhatsApp).
      return api.post(`/reminders/${item.appointmentId}/sent`);
    },
    { refresh: ["reminders"], onSuccess: () => setBusyId(""), onError: () => setBusyId("") },
  );
  const undo = useAction((appointmentId: string) => api.del(`/reminders/${appointmentId}/sent`), { refresh: ["reminders"] });

  return (
    <Screen edges={["top", "bottom"]} refreshing={q.isRefetching} onRefresh={() => q.refetch()}>
      <TopBar title="Visit reminders" onBack={() => goBack("/more")} />
      <Chips<Day> value={day} onChange={setDay} options={[{ value: "tomorrow", label: "Tomorrow" }, { value: "today", label: "Today" }]} />

      <Card style={{ gap: 6 }}>
        <Row gap={6} style={{ alignItems: "flex-start" }}>
          <Ionicons name={autoEnabled ? "checkmark-circle" : "logo-whatsapp"} size={18} color={autoEnabled ? colors.success : colors.gold700} style={{ marginTop: 1 }} />
          <Text style={{ flex: 1, fontSize: 13, color: colors.navy800 }}>
            {autoEnabled
              ? "WhatsApp reminders go out automatically around 6 PM the evening before. Visits booked later show here as not sent."
              : "Tap WhatsApp on each visit: it opens WhatsApp with the reminder already written. Just press Send."}
          </Text>
        </Row>
        {items.length ? (
          <Text weight="semibold" style={{ fontSize: 13, color: colors.navy900 }}>
            {items.length} visit{items.length === 1 ? "" : "s"} · {sent} reminded · {items.length - sent} left
          </Text>
        ) : null}
      </Card>

      {/* Only when there is one: Screen gives every child a slot, so an empty ErrorBox would leave a double gap. */}
      {send.error || undo.error ? <ErrorBox error={send.error ?? undo.error} /> : null}
      {q.isLoading ? (
        <SkeletonCards count={4} />
      ) : q.error && !q.data ? (
        <ErrorBox error={q.error} onRetry={() => q.refetch()} />
      ) : items.length === 0 ? (
        <Empty icon="calendar-outline" title={`No visits ${day}`} message="Nothing to remind." />
      ) : (
        <View style={{ gap: space.sm }}>
          {items.map((item) => (
            <VisitCard
              key={item.appointmentId}
              item={item}
              busy={busyId === item.appointmentId}
              onSend={() => send.mutate(item)}
              onUndo={() => undo.mutate(item.appointmentId)}
              undoing={undo.isPending}
            />
          ))}
        </View>
      )}
    </Screen>
  );
}

function VisitCard({ item, busy, onSend, onUndo, undoing }: { item: Item; busy: boolean; onSend: () => void; onUndo: () => void; undoing: boolean }) {
  // Plain values worked out here (React Compiler: no `x?.y` inside callbacks).
  const r = item.reminder;
  const isDone = done(r);
  const failed = !!r && r.status === "FAILED";
  const manual = !!r && r.how === "manual" && isDone;
  const pill = isDone ? { text: "Reminded", fg: colors.success, bg: colors.successBg } : failed ? { text: "Failed", fg: colors.danger, bg: colors.dangerBg } : { text: "Not sent", fg: colors.warning, bg: colors.warningBg };
  const detail = !r
    ? ""
    : failed
      ? "Automatic WhatsApp failed. Send it yourself."
      : r.how === "auto"
        ? r.status === "QUEUED"
          ? "Sending automatically…"
          : `Sent automatically at ${time(r.at)}`
        : `Sent by ${r.by ?? "staff"} at ${time(r.at)}`;
  const phone = item.patient.phone;

  return (
    <Card style={{ gap: 6 }}>
      <Row style={{ justifyContent: "space-between" }}>
        <Text weight="bold" style={{ fontSize: 15, color: colors.gold700 }}>{item.time}</Text>
        <View style={[styles.pill, { backgroundColor: pill.bg }]}>
          <Text weight="semibold" style={{ fontSize: 11, color: pill.fg }}>{pill.text}</Text>
        </View>
      </Row>
      <Text weight="bold" style={{ fontSize: 15, color: colors.navy900 }} numberOfLines={2}>{item.patient.name}</Text>
      <Muted style={{ fontSize: 12 }} numberOfLines={2}>
        {item.home ? "Home visit" : item.typeLabel.charAt(0).toUpperCase() + item.typeLabel.slice(1)} · {item.therapist}
      </Muted>
      {detail ? (
        <Row gap={6}>
          <Muted style={{ fontSize: 12, flex: 1, color: failed ? colors.danger : colors.muted }} numberOfLines={2}>{detail}</Muted>
          {manual ? (
            <Pressable onPress={onUndo} disabled={undoing} hitSlop={8} accessibilityRole="button" accessibilityLabel="Undo: mark as not sent">
              <Text weight="semibold" style={{ fontSize: 12, color: colors.navy600 }}>Undo</Text>
            </Pressable>
          ) : null}
        </Row>
      ) : null}
      <Row style={{ marginTop: 2 }}>
        <Button title="WhatsApp" small variant={isDone ? "ghost" : "gold"} icon="logo-whatsapp" onPress={onSend} loading={busy} style={{ flex: 1 }} />
        <Button title="Call" small variant="ghost" icon="call-outline" onPress={() => Linking.openURL(`tel:${phone}`).catch(() => {})} style={{ flex: 1 }} />
      </Row>
    </Card>
  );
}

const styles = StyleSheet.create({
  pill: { paddingHorizontal: 10, paddingVertical: 3, borderRadius: radius.pill },
});
