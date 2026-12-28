import Ionicons from "@expo/vector-icons/Ionicons";
import { router } from "expo-router";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { BADGE, clock, ROLE, span, Tally } from "@/components/attendance-card";
import { RequireRole, SelectField, Sheet, goBack, type Option } from "@/components/form";
import { PressScale, Reveal } from "@/components/motion";
import { Avatar, Badge, Button, Card, Empty, ErrorBox, FormProblem, Muted, Row, Screen, SkeletonCards, Text, TopBar } from "@/components/ui";
import { api, fieldErrors } from "@/lib/api";
import { addDays, shortDate, today } from "@/lib/format";
import { useAttendanceDay, type AttendanceRow } from "@/lib/queries";
import { useAction } from "@/lib/refresh";
import { useValidation } from "@/lib/validation";
import { colors, radius, space } from "@/theme";

const NONE = "none";
const TIMES: Option[] = Array.from({ length: 18 * 4 }, (_, i) => {
  const m = 6 * 60 + i * 15; // 6:00 AM – 11:45 PM
  const v = `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  return { value: v, label: clock(v) };
});

/** Admin: who came in today (or any past day), who was late, who is missing. Tap a person to fix their times. */
export default function AttendanceScreen() {
  return (
    <RequireRole roles={["ADMIN"]} title="Attendance">
      <Register />
    </RequireRole>
  );
}

function Register() {
  const [day, setDay] = useState(today());
  const [fixing, setFixing] = useState<AttendanceRow | null>(null);
  const [fixKey, setFixKey] = useState(0);
  const q = useAttendanceDay(day);
  const isToday = day === today();
  const s = q.data ? q.data.summary : null;

  return (
    <Screen edges={["top", "bottom"]} refreshing={q.isRefetching} onRefresh={() => q.refetch()}>
      <TopBar title="Attendance" onBack={() => goBack("/more")} />

      <View style={styles.dayNav}>
        <PressScale onPress={() => setDay(addDays(day, -1))} scaleTo={0.9} accessibilityRole="button" accessibilityLabel="Previous day" style={styles.dayArrow}>
          <Ionicons name="chevron-back" size={20} color={colors.navy700} />
        </PressScale>
        <PressScale onPress={() => setDay(today())} scaleTo={0.97} accessibilityRole="button" style={{ flex: 1, alignItems: "center" }}>
          <Text weight="bold" style={{ fontSize: 16, color: colors.navy900 }}>{isToday ? "Today" : day === addDays(today(), -1) ? "Yesterday" : shortDate(`${day}T12:00:00Z`)}</Text>
          <Muted style={{ fontSize: 12 }}>{isToday ? shortDate(`${day}T12:00:00Z`) : "Tap for today"}</Muted>
        </PressScale>
        <PressScale onPress={() => setDay(addDays(day, 1))} disabled={isToday} scaleTo={0.9} accessibilityRole="button" accessibilityLabel="Next day" style={[styles.dayArrow, isToday && { opacity: 0.3 }]}>
          <Ionicons name="chevron-forward" size={20} color={colors.navy700} />
        </PressScale>
      </View>

      {q.isLoading ? <SkeletonCards count={2} /> : null}
      {q.error && !q.data ? <ErrorBox error={q.error} onRetry={() => q.refetch()} /> : null}

      {s ? (
        <View style={styles.summary}>
          <Tally n={s.present} label="Present" fg={colors.success} bg={colors.successBg} />
          <Tally n={s.late} label="Late" fg={colors.warning} bg={colors.warningBg} />
          <Tally n={s.absent} label="Absent" fg={colors.danger} bg={colors.dangerBg} />
          <Tally n={s.onLeave} label="On leave" fg={colors.navy700} bg={colors.navy50} />
        </View>
      ) : null}
      {s && s.notYet ? <Muted style={{ fontSize: 12, textAlign: "center" }}>{s.notYet} not in yet — their start time hasn&apos;t passed.</Muted> : null}

      {q.data && !q.data.staff.length ? <Empty icon="people-outline" title="No staff yet" message="Add physios and staff under More → Staff." /> : null}
      {q.data && q.data.staff.length ? (
        <Card style={styles.list}>
          {q.data.staff.map((p, i) => (
            <Reveal key={p.userId} index={i}>
              <PressScale
                onPress={() => {
                  setFixing(p);
                  setFixKey((k) => k + 1);
                }}
                scaleTo={0.98}
                dim
                accessibilityRole="button"
                style={[styles.row, i > 0 && styles.rowDivider]}
              >
                <Avatar name={p.name} size={40} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text weight="semibold" numberOfLines={1} style={{ fontSize: 15 }}>{p.name}</Text>
                  <Muted numberOfLines={1} style={{ fontSize: 12 }}>{detail(p)}</Muted>
                </View>
                <Badge status={BADGE[p.status].key} text={p.status === "LATE" ? `Late ${p.lateBy}m` : BADGE[p.status].text} />
              </PressScale>
            </Reveal>
          ))}
        </Card>
      ) : null}
      {q.data && q.data.staff.length ? <Muted style={{ fontSize: 12, textAlign: "center" }}>Tap a person to fix a missed check-in or check-out.</Muted> : null}

      {fixing ? <FixSheet key={`fix-${fixKey}`} row={fixing} date={day} onClose={() => setFixing(null)} /> : null}
    </Screen>
  );
}

/** "Physio · In 9:02 AM · Out 6:10 PM" — one short line. */
function detail(p: AttendanceRow) {
  const role = ROLE[p.role] ?? p.role;
  const r = p.record;
  const where = r?.note && /home visit/i.test(r.note) ? " · Home visit" : "";
  if (r && r.checkOutAt) return `${role} · ${clock(r.checkIn)} – ${clock(r.checkOut ?? r.checkIn)}${where}`;
  if (r) return `${role} · In ${clock(r.checkIn)}${where}`;
  if (p.status === "ON_LEAVE" || p.status === "OFF" || !p.expectedStart) return role;
  return `${role} · starts ${clock(p.expectedStart)}`;
}

/** Record or correct one person's times for the day (forgot to check in or out), or remove a mistaken check-in. */
function FixSheet({ row, date, onClose }: { row: AttendanceRow; date: string; onClose: () => void }) {
  const r = row.record;
  const [checkIn, setCheckIn] = useState(r ? r.checkIn : row.expectedStart ?? "");
  const [checkOut, setCheckOut] = useState(r && r.checkOut ? r.checkOut : NONE);
  const save = useAction(() => api.put("/attendance", { userId: row.userId, date, checkIn, checkOut: checkOut === NONE ? null : checkOut }), { refresh: ["attendance"], onSuccess: onClose });
  const clear = useAction(() => api.post("/attendance/clear", { userId: row.userId, date }), { refresh: ["attendance"], onSuccess: onClose });
  const errors = {
    checkIn: checkIn ? undefined : "Choose the check-in time",
    checkOut: checkOut !== NONE && checkIn && checkOut <= checkIn ? "Must be after check-in" : undefined,
  };
  const v = useValidation(errors, fieldErrors(save.error));

  return (
    <Sheet
      open
      onClose={onClose}
      title={row.name}
      footer={
        <View style={{ gap: space.sm }}>
          <FormProblem show={v.showSummary} />
          <Button title={r ? "Save times" : "Mark present"} icon="checkmark" loading={save.isPending} onPress={() => v.attempt(() => save.mutate())} />
          <Button
            title="See their month"
            variant="ghost"
            icon="calendar-outline"
            onPress={() => {
              onClose();
              router.push({ pathname: "/attendance-history", params: { userId: row.userId } });
            }}
          />
          {r ? <Button title="Remove check-in" variant="danger" icon="trash-outline" loading={clear.isPending} onPress={() => clear.mutate()} /> : null}
        </View>
      }
    >
      <Muted style={{ fontSize: 13 }}>{`${ROLE[row.role] ?? row.role} · ${shortDate(`${date}T12:00:00Z`)}${row.expectedStart ? ` · starts ${clock(row.expectedStart)}` : ""}`}</Muted>
      {r ? <Muted style={{ fontSize: 13 }}>{`${r.checkOutAt ? `Worked ${span(r.checkInAt, r.checkOutAt)}` : "Still checked in"}${r.markedByAdmin ? " · times set by an admin" : ""}${r.note ? ` · ${r.note}` : ""}`}</Muted> : null}
      <Row gap={space.sm} style={{ alignItems: "flex-start" }}>
        <View style={{ flex: 1 }}>
          <SelectField label="Checked in" required error={v.err("checkIn")} value={checkIn} options={TIMES} onChange={setCheckIn} />
        </View>
        <View style={{ flex: 1 }}>
          <SelectField label="Checked out" error={v.err("checkOut")} value={checkOut} options={[{ value: NONE, label: "Not yet" }, ...TIMES]} onChange={setCheckOut} />
        </View>
      </Row>
      <ErrorBox error={save.error ?? clear.error} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  dayNav: { flexDirection: "row", alignItems: "center", backgroundColor: colors.white, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: 6 },
  dayArrow: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center", backgroundColor: colors.navy50 },
  summary: { flexDirection: "row", gap: space.sm },
  list: { paddingVertical: 4, gap: 0 },
  row: { flexDirection: "row", alignItems: "center", gap: space.md, paddingVertical: 12 },
  rowDivider: { borderTopWidth: 1, borderTopColor: colors.divider },
});
