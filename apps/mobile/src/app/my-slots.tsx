import Ionicons from "@expo/vector-icons/Ionicons";
import { useQuery } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { clock } from "@/components/attendance-card";
import { DateField, goBack, RequireRole, SectionTitle, SelectField, Sheet, type Option } from "@/components/form";
import { Badge, Button, Card, Chips, Empty, ErrorBox, Loading, Muted, Row, Screen, Text, TopBar } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { confirm } from "@/lib/confirm";
import { addDays, date, dayParts, fullName, time, today } from "@/lib/format";
import { qk } from "@/lib/query-keys";
import { useAction } from "@/lib/refresh";
import { colors, radius, space } from "@/theme";

interface Slot {
  id: string;
  startAt: string;
  endAt: string;
  status: "AVAILABLE" | "BOOKED" | "BLOCKED";
  appointment: { id: string; status: string; type: string; patient: { id: string; firstName: string; lastName: string | null } } | null;
}
type AddResult = { created: number; skipped: { date: string; start: string; reason: string }[] };

/** Slots may only be from 6 AM to 9 PM (the server enforces this too). */
const FIRST = 6 * 60;
const LAST = 21 * 60;
const LENGTHS = [
  { value: "30", label: "30 min" },
  { value: "45", label: "45 min" },
  { value: "60", label: "1 hr" },
  { value: "90", label: "1.5 hr" },
];
const hhmm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
/** Clinic (IST) HH:mm of an instant. */
const clinicTime = (iso: string) => new Date(new Date(iso).getTime() + 330 * 60_000).toISOString().slice(11, 16);
const lengthOf = (s: Slot) => Math.round((new Date(s.endAt).getTime() - new Date(s.startAt).getTime()) / 60_000);
const lengthText = (m: number) => (m % 60 === 0 ? `${m / 60} hr` : m > 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m} min`);
const dayText = (d: string) => {
  const p = dayParts(d);
  return `${p.weekday} ${p.day} ${p.month}`;
};
/** Start times every 15 minutes, 6:00 AM to 8:30 PM. */
const STARTS: Option[] = Array.from({ length: (LAST - 30 - FIRST) / 15 + 1 }, (_, i) => {
  const t = hhmm(FIRST + i * 15);
  return { value: t, label: clock(t) };
});
const isSunday = (d: string) => new Date(`${d}T12:00:00Z`).getUTCDay() === 0;

/**
 * A physio's own slots, day by day: they add the times they're free (6 AM to 9 PM), remove free ones, and copy a day
 * to other dates. There is no weekly pattern. The owner/admin opens it for any physio with ?therapistId=.
 */
export default function MySlots() {
  return (
    <RequireRole roles={["ADMIN", "PHYSIOTHERAPIST"]} title="Slots">
      <SlotsScreen />
    </RequireRole>
  );
}

function SlotsScreen() {
  const params = useLocalSearchParams<{ therapistId?: string }>();
  const user = useAuth((s) => s.user);
  const ownId = user?.role === "PHYSIOTHERAPIST" ? (user.therapistId ?? "") : "";
  const isOwnerOrAdmin = user?.role === "SUPER_ADMIN" || user?.role === "ADMIN";
  const therapistId = (isOwnerOrAdmin ? params.therapistId : undefined) || ownId;
  const isOwn = !!ownId && therapistId === ownId;
  const canEdit = isOwn || isOwnerOrAdmin;

  const [day, setDay] = useState(today());
  const [adding, setAdding] = useState(false);
  const [copying, setCopying] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const who = useQuery({ queryKey: qk.therapist(therapistId), queryFn: () => api.get<{ user: { name: string } }>(`/therapists/${therapistId}`), enabled: !!therapistId && !isOwn });
  const q = useQuery({
    queryKey: qk.therapistSlots(therapistId, day),
    queryFn: () => api.get<Slot[]>(`/therapists/${therapistId}/slots`, { from: day }),
    enabled: !!therapistId,
  });
  const slots = q.data ?? [];
  const past = day < today();

  const remove = useAction(
    async (s: Slot) => {
      const ok = await confirm("Remove this slot?", `${dayText(day)}, ${time(s.startAt)} – ${time(s.endAt)}. Patients won't be able to book it.`, "Remove", true);
      if (!ok) return null;
      return api.del(`/slots/${s.id}`);
    },
    { refresh: ["schedule"], onSuccess: (r) => (r ? setNotice("Slot removed.") : undefined) },
  );

  if (!therapistId) {
    return (
      <Screen edges={["top", "bottom"]}>
        <TopBar title="Slots" onBack={() => goBack("/more")} />
        <Empty icon="calendar-outline" title="Pick a physio" message="Open a physio from Therapists to see their slots." />
      </Screen>
    );
  }

  const booked = slots.filter((s) => s.appointment).length;
  const free = slots.filter((s) => !s.appointment && s.status === "AVAILABLE").length;
  const title = isOwn ? "My slots" : who.data ? `${who.data.user.name.split(" ")[0]}'s slots` : "Slots";

  return (
    <Screen edges={["top", "bottom"]} refreshing={q.isRefetching} onRefresh={() => q.refetch()}>
      <TopBar title={title} onBack={() => goBack("/more")} />
      <Muted style={{ fontSize: 12 }}>Add the times you&apos;re free. Patients can only be booked into these. 6:00 AM – 9:00 PM.</Muted>

      <Card style={{ gap: space.sm }}>
        <Row gap={space.xs} style={{ alignItems: "flex-end" }}>
          <Pressable onPress={() => setDay(addDays(day, -1))} hitSlop={6} accessibilityRole="button" accessibilityLabel="Previous day" style={styles.arrow}>
            <Ionicons name="chevron-back" size={20} color={colors.navy700} />
          </Pressable>
          <View style={{ flex: 1 }}>
            <DateField label="Day" value={day} onChange={(v) => v && setDay(v)} />
          </View>
          <Pressable onPress={() => setDay(addDays(day, 1))} hitSlop={6} accessibilityRole="button" accessibilityLabel="Next day" style={styles.arrow}>
            <Ionicons name="chevron-forward" size={20} color={colors.navy700} />
          </Pressable>
        </Row>
        <Muted style={{ fontSize: 12 }}>
          {isSunday(day) ? "Sunday · clinic closed · " : ""}
          {slots.length ? `${slots.length} ${slots.length === 1 ? "slot" : "slots"} · ${booked} booked · ${free} free` : "No slots this day"}
        </Muted>
        {canEdit && !past ? (
          <Row gap={space.sm}>
            <Button title="Add slot" variant="gold" icon="add" small onPress={() => { setNotice(null); setAdding(true); }} style={{ flex: 1 }} />
            <Button title="Copy day" variant="ghost" icon="copy-outline" small disabled={!slots.length} onPress={() => { setNotice(null); setCopying(true); }} style={{ flex: 1 }} />
          </Row>
        ) : null}
      </Card>

      {notice ? (
        <Card style={{ backgroundColor: colors.successBg, borderColor: colors.success }}>
          <Text style={{ color: colors.success }}>{notice}</Text>
        </Card>
      ) : null}
      <ErrorBox error={remove.error} />

      <SectionTitle>{date(`${day}T06:00:00Z`)}</SectionTitle>
      {q.isLoading ? (
        <Loading />
      ) : q.error ? (
        <ErrorBox error={q.error} onRetry={() => q.refetch()} />
      ) : !slots.length ? (
        <Empty icon="time-outline" title="No slots" message={canEdit && !past ? "Tap Add slot to open times for this day." : undefined} />
      ) : (
        <Card style={{ gap: 0, paddingVertical: 4 }}>
          {slots.map((s, i) => (
            <SlotRow key={s.id} slot={s} last={i === slots.length - 1} canRemove={canEdit && !past && !s.appointment} onRemove={() => remove.mutate(s)} busy={remove.isPending} />
          ))}
        </Card>
      )}

      <AddSlotSheet
        open={adding}
        therapistId={therapistId}
        day={day}
        existing={slots}
        onClose={() => setAdding(false)}
        onDone={(n) => {
          setAdding(false);
          setNotice(`${n} ${n === 1 ? "slot" : "slots"} added.`);
        }}
      />
      <CopyDaySheet
        open={copying}
        therapistId={therapistId}
        day={day}
        slots={slots}
        onClose={() => setCopying(false)}
        onDone={(r) => {
          setCopying(false);
          setNotice(`${r.created} ${r.created === 1 ? "slot" : "slots"} copied.${r.skipped.length ? ` ${r.skipped.length} skipped (already there, overlapping or on leave).` : ""}`);
        }}
      />
    </Screen>
  );
}

function SlotRow({ slot: s, last, canRemove, onRemove, busy }: { slot: Slot; last: boolean; canRemove: boolean; onRemove: () => void; busy: boolean }) {
  const patient = s.appointment ? fullName(s.appointment.patient) : null;
  const body = (
    <Row gap={space.sm} style={[styles.slot, last ? null : styles.slotLine]}>
      <View style={{ width: 4, alignSelf: "stretch", borderRadius: 2, backgroundColor: s.appointment ? colors.navy600 : s.status === "BLOCKED" ? colors.muted : colors.success }} />
      <View style={{ flex: 1, gap: 1 }}>
        <Text weight="bold" numberOfLines={1} style={{ fontSize: 14 }}>{time(s.startAt)} – {time(s.endAt)}</Text>
        <Muted numberOfLines={1} style={{ fontSize: 12 }}>{lengthText(lengthOf(s))}{patient ? ` · ${patient}` : ""}</Muted>
      </View>
      {s.appointment ? <Badge status="CONFIRMED" text="Booked" /> : s.status === "BLOCKED" ? <Badge status="DRAFT" text="Blocked" /> : <Badge status="COMPLETED" text="Free" />}
      {canRemove ? (
        <Pressable onPress={onRemove} disabled={busy} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Remove ${time(s.startAt)} slot`} style={styles.trash}>
          <Ionicons name="trash-outline" size={18} color={colors.danger} />
        </Pressable>
      ) : null}
    </Row>
  );
  const appt = s.appointment;
  return appt ? (
    <Pressable onPress={() => router.push({ pathname: "/appointment/[id]", params: { id: appt.id } })} accessibilityRole="button">
      {body}
    </Pressable>
  ) : (
    body
  );
}

/** Add one slot, or several back to back (e.g. 6:00 AM, four 1-hour slots → 6, 7, 8, 9 AM). */
function AddSlotSheet({ open, therapistId, day, existing, onClose, onDone }: { open: boolean; therapistId: string; day: string; existing: Slot[]; onClose: () => void; onDone: (n: number) => void }) {
  // Start after the day's last slot, so adding the next one is one tap.
  const lastEnd = existing.length ? clinicTime(existing[existing.length - 1].endAt) : "";
  const suggested = lastEnd && toMin(lastEnd) <= LAST - 30 && toMin(lastEnd) % 15 === 0 ? lastEnd : "09:00";
  const [start, setStart] = useState("");
  const [minutes, setMinutes] = useState("60");
  const [count, setCount] = useState("1");
  const begin = start || suggested;
  const len = Number(minutes);
  const n = Number(count);
  const endMin = toMin(begin) + len * n;
  const tooLate = endMin > LAST;
  const maxCount = Math.max(1, Math.floor((LAST - toMin(begin)) / len));
  const counts: Option[] = Array.from({ length: Math.min(maxCount, 12) }, (_, i) => ({ value: String(i + 1), label: i === 0 ? "Just one" : `${i + 1} in a row` }));

  const save = useAction(
    async () => {
      const what = n === 1 ? `${clock(begin)} – ${clock(hhmm(endMin))}` : `${n} slots of ${lengthText(len)}, ${clock(begin)} – ${clock(hhmm(endMin))}`;
      if (!(await confirm("Add slots?", `${dayText(day)}: ${what}.`, "Add"))) return null;
      const list = Array.from({ length: n }, (_, i) => ({ date: day, start: hhmm(toMin(begin) + i * len), minutes: len }));
      return api.post<AddResult>(`/therapists/${therapistId}/slots`, { slots: list });
    },
    {
      refresh: ["schedule"],
      onSuccess: (r) => {
        if (!r) return;
        setStart("");
        setCount("1");
        onDone(r.created);
      },
    },
  );

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={`Add slot · ${dayText(day)}`}
      footer={<Button title="Add" variant="gold" icon="add" onPress={() => save.mutate()} loading={save.isPending} disabled={tooLate} />}
    >
      <SelectField label="Start time" value={begin} options={STARTS} onChange={setStart} required />
      <View style={{ gap: 6 }}>
        <Text weight="semibold" style={{ fontSize: 13, color: colors.navy700 }}>Length</Text>
        <Chips value={minutes} onChange={(v) => { setMinutes(v); setCount("1"); }} options={LENGTHS} />
      </View>
      <SelectField label="How many" value={count} options={counts} onChange={setCount} />
      <Muted style={{ fontSize: 12, color: tooLate ? colors.danger : colors.muted }}>
        {tooLate ? "That runs past 9:00 PM. Pick an earlier start or fewer slots." : `${clock(begin)} – ${clock(hhmm(endMin))}${n > 1 ? ` · ${n} slots` : ""}`}
      </Muted>
      <ErrorBox error={save.error} />
    </Sheet>
  );
}

/** Copy this day's slots (times and lengths) to other dates in the next two weeks. Clashes are skipped and counted. */
function CopyDaySheet({ open, therapistId, day, slots, onClose, onDone }: { open: boolean; therapistId: string; day: string; slots: Slot[]; onClose: () => void; onDone: (r: AddResult) => void }) {
  const [picked, setPicked] = useState<string[]>([]);
  const first = day < today() ? today() : addDays(day, 1);
  const dates = Array.from({ length: 21 }, (_, i) => addDays(first, i)).filter((d) => d !== day && !isSunday(d)).slice(0, 14);
  const toggle = (d: string) => setPicked((p) => (p.includes(d) ? p.filter((x) => x !== d) : [...p, d]));
  const times = slots.map((s) => ({ start: clinicTime(s.startAt), minutes: lengthOf(s) }));

  const copy = useAction(
    async () => {
      const list = picked.slice().sort();
      if (!(await confirm("Copy slots?", `${times.length} ${times.length === 1 ? "slot" : "slots"} from ${dayText(day)} to ${list.length} ${list.length === 1 ? "day" : "days"}: ${list.map(dayText).join(", ")}.`, "Copy"))) return null;
      return api.post<AddResult>(`/therapists/${therapistId}/slots`, { slots: list.flatMap((d) => times.map((t) => ({ date: d, ...t }))), skipClashes: true });
    },
    {
      refresh: ["schedule"],
      onSuccess: (r) => {
        if (!r) return;
        setPicked([]);
        onDone(r);
      },
    },
  );

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={`Copy ${dayText(day)}`}
      footer={<Button title={picked.length ? `Copy to ${picked.length} ${picked.length === 1 ? "day" : "days"}` : "Pick days"} variant="gold" icon="copy-outline" onPress={() => copy.mutate()} loading={copy.isPending} disabled={!picked.length} />}
    >
      <Muted style={{ fontSize: 12 }}>
        {times.map((t) => clock(t.start)).join(", ")}. Times that are already taken on a day are skipped.
      </Muted>
      <View style={styles.days}>
        {dates.map((d) => {
          const on = picked.includes(d);
          const p = dayParts(d);
          return (
            <Pressable key={d} onPress={() => toggle(d)} accessibilityRole="checkbox" accessibilityState={{ checked: on }} style={[styles.dayChip, on ? styles.dayOn : null]}>
              <Text weight="semibold" style={{ fontSize: 11, color: on ? colors.white : colors.muted }}>{p.weekday}</Text>
              <Text weight="bold" style={{ fontSize: 15, color: on ? colors.white : colors.navy900 }}>{p.day}</Text>
              <Text style={{ fontSize: 10, color: on ? colors.white : colors.muted }}>{p.month}</Text>
            </Pressable>
          );
        })}
      </View>
      <ErrorBox error={copy.error} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  slot: { paddingVertical: 10, alignItems: "center" },
  slotLine: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.divider },
  trash: { padding: 4 },
  arrow: { width: 40, height: 44, alignItems: "center", justifyContent: "center", borderRadius: radius.md, borderWidth: 1, borderColor: colors.divider },
  days: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  dayChip: { width: 56, alignItems: "center", paddingVertical: 6, borderRadius: radius.md, borderWidth: 1, borderColor: colors.divider, backgroundColor: colors.white },
  dayOn: { backgroundColor: colors.navy700, borderColor: colors.navy700 },
});
