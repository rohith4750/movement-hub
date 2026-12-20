import Ionicons from "@expo/vector-icons/Ionicons";
import { useQuery } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { clock } from "@/components/attendance-card";
import { DateField, goBack, RequireRole, SectionTitle, SelectField, Sheet, type Option } from "@/components/form";
import { Badge, Button, Card, Empty, ErrorBox, Loading, Muted, Row, Screen, Text, TopBar } from "@/components/ui";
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
const hhmm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
/** Clinic (IST) HH:mm of an instant. */
const clinicTime = (iso: string) => new Date(new Date(iso).getTime() + 330 * 60_000).toISOString().slice(11, 16);
const lengthOf = (s: { startAt: string; endAt: string }) => Math.round((new Date(s.endAt).getTime() - new Date(s.startAt).getTime()) / 60_000);
const lengthText = (m: number) => (m % 60 === 0 ? `${m / 60} hr` : m > 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m} min`);
const dayText = (d: string) => {
  const p = dayParts(d);
  return `${p.weekday} ${p.day} ${p.month}`;
};
/** "From" times every 15 minutes, 6:00 AM to 8:45 PM (any time the physio wishes, e.g. 10:30 to 10:45). */
const STARTS: Option[] = Array.from({ length: (LAST - 15 - FIRST) / 15 + 1 }, (_, i) => {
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
  // A physio, or an MH Admin (founder) who also treats patients, manages their own free time here.
  const ownId = user && (user.role === "PHYSIOTHERAPIST" || user.role === "SUPER_ADMIN") ? (user.therapistId ?? "") : "";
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

  // Free time shows as one block (e.g. 9:00 AM – 1:00 PM) even though it is kept as 30-minute pieces.
  const blocks = blocksOf(slots);
  const remove = useAction(
    async (b: Block) => {
      const ok = await confirm("Remove this free time?", `${dayText(day)}, ${time(b.startAt)} – ${time(b.endAt)}. Patients won't be able to book it.`, "Remove", true);
      if (!ok) return null;
      for (const id of b.ids) await api.del(`/slots/${id}`);
      return true;
    },
    { refresh: ["schedule"], onSuccess: (r) => (r ? setNotice("Free time removed.") : undefined) },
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
  const freeMinutes = slots.filter((s) => !s.appointment && s.status === "AVAILABLE").reduce((m, s) => m + lengthOf(s), 0);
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
          {slots.length ? `${booked} ${booked === 1 ? "visit" : "visits"} booked · ${freeMinutes ? `${lengthText(freeMinutes)} free` : "no free time left"}` : "No free time this day"}
        </Muted>
        {canEdit && !past ? (
          <Row gap={space.sm}>
            <Button title="Add free time" variant="gold" icon="add" small onPress={() => { setNotice(null); setAdding(true); }} style={{ flex: 1 }} />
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
      ) : q.error && !q.data ? (
        <ErrorBox error={q.error} onRetry={() => q.refetch()} />
      ) : !slots.length ? (
        <Empty icon="time-outline" title="No free time" message={canEdit && !past ? "Tap Add free time, e.g. 9:00 AM to 1:00 PM." : undefined} />
      ) : (
        <Card style={{ gap: 0, paddingVertical: 4 }}>
          {blocks.map((b, i) => (
            <SlotRow key={b.ids[0]} block={b} last={i === blocks.length - 1} canRemove={canEdit && !past && !b.appointment} onRemove={() => remove.mutate(b)} busy={remove.isPending} />
          ))}
        </Card>
      )}

      <AddSlotSheet
        open={adding}
        therapistId={therapistId}
        day={day}
        existing={slots}
        onClose={() => setAdding(false)}
        onDone={(r) => {
          setAdding(false);
          const n = r.created;
          const k = r.skipped.length;
          setNotice(n ? `Free time added.${k ? " Times already taken were left as they are." : ""}` : "That time was already added.");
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

/** A row of the day: a booked visit, a blocked slot, or a stretch of free time (back-to-back free pieces joined). */
type Block = { ids: string[]; startAt: string; endAt: string; status: string; appointment: Slot["appointment"] };

function blocksOf(slots: Slot[]): Block[] {
  const out: Block[] = [];
  for (const s of slots) {
    const prev = out[out.length - 1];
    const joins = prev && !prev.appointment && !s.appointment && prev.status === "AVAILABLE" && s.status === "AVAILABLE" && new Date(prev.endAt).getTime() === new Date(s.startAt).getTime();
    if (joins) {
      prev.ids.push(s.id);
      prev.endAt = s.endAt;
    } else out.push({ ids: [s.id], startAt: s.startAt, endAt: s.endAt, status: s.status, appointment: s.appointment });
  }
  return out;
}

function SlotRow({ block: s, last, canRemove, onRemove, busy }: { block: Block; last: boolean; canRemove: boolean; onRemove: () => void; busy: boolean }) {
  const patient = s.appointment ? fullName(s.appointment.patient) : null;
  const body = (
    <Row gap={space.sm} style={[styles.slot, last ? null : styles.slotLine]}>
      <View style={{ width: 4, alignSelf: "stretch", borderRadius: 2, backgroundColor: s.appointment ? colors.navy600 : s.status === "BLOCKED" ? colors.muted : colors.success }} />
      <View style={{ flex: 1, gap: 1 }}>
        <Text weight="bold" numberOfLines={1} style={{ fontSize: 14 }}>{time(s.startAt)} – {time(s.endAt)}</Text>
        <Muted numberOfLines={1} style={{ fontSize: 12 }}>{lengthText(lengthOf(s))}{patient ? ` · ${patient}` : s.appointment ? "" : " · open for booking"}</Muted>
      </View>
      {s.appointment ? <Badge status="CONFIRMED" text="Booked" /> : s.status === "BLOCKED" ? <Badge status="DRAFT" text="Blocked" /> : <Badge status="COMPLETED" text="Free" />}
      {canRemove ? (
        <Pressable onPress={onRemove} disabled={busy} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Remove free time from ${time(s.startAt)}`} style={styles.trash}>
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

/**
 * The physio says when they are free: From → To (e.g. 6:00 AM to 1:00 PM). No fixed length: the front desk picks each
 * visit's length when booking, and the visit takes that much of this time. Breaks are simply the gaps between the
 * free times (add the morning, then the evening). Inside, the time is kept as 30-minute pieces.
 */
function AddSlotSheet({ open, therapistId, day, existing, onClose, onDone }: { open: boolean; therapistId: string; day: string; existing: Slot[]; onClose: () => void; onDone: (r: AddResult) => void }) {
  // Start after the day's last free time, so adding the evening after the morning is quick.
  const lastEnd = existing.length ? clinicTime(existing[existing.length - 1].endAt) : "";
  const suggested = lastEnd && toMin(lastEnd) <= LAST - 15 && toMin(lastEnd) % 15 === 0 ? lastEnd : "09:00";
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const begin = from || suggested;
  // "To" times: every 15 minutes after From, up to 9:00 PM. Default: 4 hours later (or 9 PM).
  const ends: Option[] = Array.from({ length: (LAST - toMin(begin)) / 15 }, (_, i) => {
    const t = hhmm(toMin(begin) + (i + 1) * 15);
    return { value: t, label: clock(t) };
  });
  const finish = to && toMin(to) > toMin(begin) ? to : hhmm(Math.min(LAST, toMin(begin) + 240));
  const span = toMin(finish) - toMin(begin);
  // 30-minute pieces, and a 15-minute one at the end when the window ends on a quarter hour.
  const pieces = Array.from({ length: Math.ceil(span / 30) }, (_, i) => ({ start: hhmm(toMin(begin) + i * 30), minutes: Math.min(30, span - i * 30) }));

  const save = useAction(
    async () => {
      if (!(await confirm("Add free time?", `${dayText(day)}: ${clock(begin)} – ${clock(finish)} (${lengthText(span)}).`, "Add"))) return null;
      return api.post<AddResult>(`/therapists/${therapistId}/slots`, { slots: pieces.map((p) => ({ date: day, start: p.start, minutes: p.minutes })), skipClashes: true });
    },
    {
      refresh: ["schedule"],
      onSuccess: (r) => {
        if (!r) return;
        setFrom("");
        setTo("");
        onDone(r);
      },
    },
  );

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={`Free time · ${dayText(day)}`}
      footer={<Button title="Add free time" variant="gold" icon="add" onPress={() => save.mutate()} loading={save.isPending} disabled={span < 15} />}
    >
      <Muted style={{ fontSize: 12 }}>When are you free? Any time you like, e.g. 9:00 to 9:30 or 10:30 to 10:45. Visits are booked inside it, each as long as needed. Breaks are the gaps between your free times.</Muted>
      <Row gap={space.sm} style={{ alignItems: "flex-start" }}>
        <View style={{ flex: 1 }}>
          <SelectField label="From" value={begin} options={STARTS} onChange={(v) => { setFrom(v); if (to && toMin(to) <= toMin(v)) setTo(""); }} required />
        </View>
        <View style={{ flex: 1 }}>
          <SelectField label="To" value={finish} options={ends} onChange={setTo} required />
        </View>
      </Row>
      <Muted style={{ fontSize: 12 }}>Free {clock(begin)} – {clock(finish)} · {lengthText(span)}</Muted>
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
