import Ionicons from "@expo/vector-icons/Ionicons";
import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { BADGE, clock, minutes, ROLE, Tally } from "@/components/attendance-card";
import { goBack } from "@/components/form";
import { PressScale, Reveal } from "@/components/motion";
import { Badge, Card, Empty, ErrorBox, Muted, Screen, SkeletonCards, Text, TopBar } from "@/components/ui";
import { today } from "@/lib/format";
import { useAttendanceHistory, type AttendanceDayRow } from "@/lib/queries";
import { colors, radius, space } from "@/theme";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAY: Record<string, string> = { MON: "Mon", TUE: "Tue", WED: "Wed", THU: "Thu", FRI: "Fri", SAT: "Sat", SUN: "Sun" };

function shiftMonth(month: string, by: number) {
  const [y, m] = month.split("-").map(Number);
  const i = y * 12 + (m - 1) + by;
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`;
}

/**
 * A month of attendance for one person: totals at the top, then each day. Staff open their own from the check-in card;
 * an admin opens anyone's from the Attendance register (`?userId=`).
 */
export default function AttendanceHistoryScreen() {
  const params = useLocalSearchParams<{ userId?: string }>();
  const userId = typeof params.userId === "string" && params.userId ? params.userId : undefined;
  const thisMonth = today().slice(0, 7);
  const [month, setMonth] = useState(thisMonth);
  const q = useAttendanceHistory(month, userId);
  const [y, m] = month.split("-").map(Number);
  const s = q.data ? q.data.summary : null;
  const title = userId && q.data ? q.data.user.name : "My attendance";

  return (
    <Screen edges={["top", "bottom"]} refreshing={q.isRefetching} onRefresh={() => q.refetch()}>
      <TopBar title={title} onBack={() => goBack("/")} />

      <View style={styles.monthNav}>
        <PressScale onPress={() => setMonth(shiftMonth(month, -1))} scaleTo={0.9} accessibilityRole="button" accessibilityLabel="Previous month" style={styles.arrow}>
          <Ionicons name="chevron-back" size={20} color={colors.navy700} />
        </PressScale>
        <PressScale onPress={() => setMonth(thisMonth)} scaleTo={0.97} accessibilityRole="button" style={{ flex: 1, alignItems: "center" }}>
          <Text weight="bold" style={{ fontSize: 16, color: colors.navy900 }}>{`${MONTHS[m - 1]} ${y}`}</Text>
          <Muted style={{ fontSize: 12 }}>{month === thisMonth ? "This month" : "Tap for this month"}</Muted>
        </PressScale>
        <PressScale onPress={() => setMonth(shiftMonth(month, 1))} disabled={month === thisMonth} scaleTo={0.9} accessibilityRole="button" accessibilityLabel="Next month" style={[styles.arrow, month === thisMonth && { opacity: 0.3 }]}>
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

      {s && s.present ? (
        <Card style={styles.totals}>
          <View style={styles.total}>
            <Ionicons name="time-outline" size={20} color={colors.gold700} />
            <View style={{ flex: 1 }}>
              <Text weight="bold" numberOfLines={1} style={{ fontSize: 16 }}>{minutes(s.workedMinutes)}</Text>
              <Muted numberOfLines={1} style={{ fontSize: 11 }}>Time worked</Muted>
            </View>
          </View>
          <View style={styles.totalDivider} />
          <View style={styles.total}>
            <Ionicons name="log-in-outline" size={20} color={colors.gold700} />
            <View style={{ flex: 1 }}>
              <Text weight="bold" numberOfLines={1} style={{ fontSize: 16 }}>{s.averageCheckIn ? clock(s.averageCheckIn) : "—"}</Text>
              <Muted numberOfLines={1} style={{ fontSize: 11 }}>Usual check-in</Muted>
            </View>
          </View>
        </Card>
      ) : null}

      {q.data && !q.data.days.length ? <Empty icon="calendar-outline" title="Nothing recorded" message="Days before attendance started aren't counted." /> : null}
      {q.data && q.data.days.length ? (
        <Card style={styles.list}>
          {q.data.days.map((d, i) => (
            <Reveal key={d.date} index={Math.min(i, 8)}>
              <DayRow d={d} first={i === 0} />
            </Reveal>
          ))}
        </Card>
      ) : null}
      {q.data && userId ? <Muted style={{ fontSize: 12, textAlign: "center" }}>{ROLE[q.data.user.role] ?? q.data.user.role}</Muted> : null}
    </Screen>
  );
}

function DayRow({ d, first }: { d: AttendanceDayRow; first: boolean }) {
  const r = d.record;
  const isToday = d.date === today();
  const quiet = d.status === "OFF";
  let line: string;
  if (r && r.checkOut) line = `${clock(r.checkIn)} – ${clock(r.checkOut)}`;
  else if (r) line = isToday ? `In since ${clock(r.checkIn)}` : `In ${clock(r.checkIn)} · no check-out`;
  else if (d.status === "ON_LEAVE") line = "On leave";
  else if (d.status === "OFF") line = "Day off";
  else if (d.status === "NOT_YET") line = d.expectedStart ? `Starts ${clock(d.expectedStart)}` : "Not in yet";
  else line = "Not checked in";

  return (
    <View style={[styles.row, !first && styles.rowDivider, quiet && { opacity: 0.55 }]}>
      <View style={[styles.date, isToday && styles.dateToday]}>
        <Text weight="bold" style={{ fontSize: 17, color: isToday ? colors.white : colors.navy900 }}>{Number(d.date.slice(8))}</Text>
        <Text weight="semibold" style={{ fontSize: 10, color: isToday ? colors.gold300 : colors.muted }}>{DAY[d.dayCode] ?? d.dayCode}</Text>
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text weight="semibold" numberOfLines={1} style={{ fontSize: 14 }}>{line}</Text>
        {d.workedMinutes ? <Muted numberOfLines={1} style={{ fontSize: 12 }}>{`Worked ${minutes(d.workedMinutes)}`}</Muted> : null}
      </View>
      {quiet ? null : <Badge status={BADGE[d.status].key} text={d.status === "LATE" ? `Late ${d.lateBy}m` : BADGE[d.status].text} />}
    </View>
  );
}

const styles = StyleSheet.create({
  monthNav: { flexDirection: "row", alignItems: "center", backgroundColor: colors.white, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: 6 },
  arrow: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center", backgroundColor: colors.navy50 },
  summary: { flexDirection: "row", gap: space.sm },
  totals: { flexDirection: "row", alignItems: "center", paddingVertical: 12 },
  total: { flex: 1, flexDirection: "row", alignItems: "center", gap: space.sm },
  totalDivider: { width: 1, alignSelf: "stretch", backgroundColor: colors.divider, marginHorizontal: space.md },
  list: { paddingVertical: 4, gap: 0 },
  row: { flexDirection: "row", alignItems: "center", gap: space.md, paddingVertical: 10 },
  rowDivider: { borderTopWidth: 1, borderTopColor: colors.divider },
  date: { width: 44, height: 44, borderRadius: 12, backgroundColor: colors.navy50, alignItems: "center", justifyContent: "center" },
  dateToday: { backgroundColor: colors.navy800 },
});
