import Ionicons from "@expo/vector-icons/Ionicons";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Linking, StyleSheet, View } from "react-native";
import { Tally } from "@/components/attendance-card";
import { goBack } from "@/components/form";
import { PressScale, Reveal } from "@/components/motion";
import { Badge, Button, Card, Chips, Empty, ErrorBox, Muted, Screen, SkeletonCards, Text, TopBar } from "@/components/ui";
import { fullName, label, shortDate, time, today, weekday } from "@/lib/format";
import { usePatient, usePatientAttendance, type PatientAttendanceVisit, type SessionMark } from "@/lib/queries";
import { colors, compact, radius, space } from "@/theme";

/** Badge colour key (from the shared status colours) and words for each mark. */
const MARK: Record<SessionMark, { key: string; text: string }> = {
  PRESENT: { key: "COMPLETED", text: "Present" },
  ABSENT: { key: "NO_SHOW", text: "Absent" },
  CANCELLED: { key: "CANCELLED", text: "Cancelled" },
  NOT_MARKED: { key: "CHECKED_IN", text: "Not marked" },
  UPCOMING: { key: "SCHEDULED", text: "Booked" },
};

/**
 * Did the patient come to their regular sessions (therapy sessions and home visits)? The rate and totals on top,
 * a warning after two absences in a row, then every session newest first; tap one to mark or correct it.
 * Opened from the patient file.
 */
export default function PatientAttendanceScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const patient = usePatient(id);
  const q = usePatientAttendance(id);
  const d = q.data;
  const [scope, setScope] = useState<"plan" | "all">("plan");
  const usePlan = scope === "plan" && !!d && !!d.plan;
  const totals = d ? (usePlan && d.plan ? d.plan : d.overall) : null;
  const visits = d ? (usePlan ? d.visits.filter((v) => v.inActivePlan) : d.visits) : [];
  const name = patient.data ? fullName(patient.data) : "";
  const phone = patient.data ? patient.data.phone : "";
  const rateColor = !totals || totals.rate === null ? colors.navy700 : totals.rate >= 80 ? colors.success : totals.rate >= 60 ? colors.warning : colors.danger;

  return (
    <Screen edges={["top", "bottom"]} refreshing={q.isRefetching} onRefresh={() => q.refetch()}>
      <TopBar title="Attendance" onBack={() => goBack({ pathname: "/patient/[id]", params: { id } })} />
      {name ? <Text weight="bold" style={{ fontSize: 18 }} numberOfLines={2}>{name}</Text> : null}

      {q.isLoading ? <SkeletonCards count={2} /> : null}
      {q.error && !d ? <ErrorBox error={q.error} onRetry={() => q.refetch()} /> : null}

      {d && d.absentInARow >= 2 ? (
        <View style={styles.warn}>
          <Ionicons name="alert-circle" size={22} color={colors.danger} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text weight="bold" style={{ color: colors.danger, fontSize: 14 }}>{`Missed the last ${d.absentInARow} sessions`}</Text>
            <Muted style={{ fontSize: 12 }}>{d.lastPresent ? `Last came ${shortDate(d.lastPresent)}` : "Has not come to a session yet"}</Muted>
          </View>
          {phone ? <Button title="Call" small variant="ghost" icon="call" onPress={() => Linking.openURL(`tel:${phone}`)} /> : null}
        </View>
      ) : null}

      {d && d.plan ? (
        <Chips<"plan" | "all"> value={scope} onChange={setScope} options={[{ value: "plan", label: "Current plan" }, { value: "all", label: "All sessions" }]} />
      ) : null}

      {totals ? (
        <Card style={styles.rateCard}>
          <View style={{ alignItems: "center", minWidth: compact ? 78 : 88 }}>
            <Text weight="bold" style={{ fontSize: compact ? 30 : 34, color: rateColor, letterSpacing: -0.8 }}>{totals.rate === null ? "—" : `${totals.rate}%`}</Text>
            <Muted style={{ fontSize: 11 }}>attended</Muted>
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text weight="semibold" style={{ fontSize: 14 }}>
              {totals.present + totals.absent ? `Came ${totals.present} of ${totals.present + totals.absent}` : "No sessions marked yet"}
            </Text>
            {usePlan && d && d.plan ? <Muted style={{ fontSize: 12 }}>{`${d.plan.present} of ${d.plan.prescribedSessions} planned sessions attended`}</Muted> : null}
            {d && d.lastPresent ? <Muted style={{ fontSize: 12 }}>{`Last came ${d.lastPresent === today() ? "today" : shortDate(d.lastPresent)}`}</Muted> : null}
            {totals.upcoming ? <Muted style={{ fontSize: 12 }}>{`${totals.upcoming} more booked`}</Muted> : null}
          </View>
        </Card>
      ) : null}

      {totals ? (
        <View style={styles.tallies}>
          <Tally n={totals.present} label="Present" fg={colors.success} bg={colors.successBg} />
          <Tally n={totals.absent} label="Absent" fg={colors.danger} bg={colors.dangerBg} />
          <Tally n={totals.cancelled} label="Cancelled" fg={colors.navy700} bg={colors.navy50} />
        </View>
      ) : null}

      {totals && totals.notMarked ? (
        <Muted style={{ fontSize: 12 }}>{`${totals.notMarked} past session${totals.notMarked === 1 ? " is" : "s are"} not marked. Open ${totals.notMarked === 1 ? "it" : "each"} to mark present or absent.`}</Muted>
      ) : null}

      {d && !visits.length ? (
        <Card>
          <Empty icon="calendar-outline" title="No sessions yet" message="Therapy sessions and home visits show here once booked." />
        </Card>
      ) : null}
      {visits.length ? (
        <Card style={styles.list}>
          {visits.map((v, i) => (
            <Reveal key={v.id} index={Math.min(i, 8)}>
              <VisitRow v={v} first={i === 0} />
            </Reveal>
          ))}
        </Card>
      ) : null}
    </Screen>
  );
}

function VisitRow({ v, first }: { v: PatientAttendanceVisit; first: boolean }) {
  const isToday = v.date === today();
  const quiet = v.mark === "CANCELLED";
  const what = `${v.type === "HOME_VISIT" ? "Home visit" : "Session"}${v.sessionNumber ? ` ${v.sessionNumber}` : ""} · ${time(v.startAt)}`;
  return (
    <PressScale
      onPress={() => router.push({ pathname: "/appointment/[id]", params: { id: v.id } })}
      scaleTo={0.98}
      dim
      accessibilityRole="button"
      accessibilityLabel={`${shortDate(v.date)}, ${what}, ${MARK[v.mark].text}`}
      style={[styles.row, !first && styles.rowDivider, quiet && { opacity: 0.55 }]}
    >
      <View style={[styles.date, isToday && styles.dateToday]}>
        <Text weight="bold" style={{ fontSize: 16, color: isToday ? colors.white : colors.navy900 }}>{Number(v.date.slice(8))}</Text>
        <Text weight="semibold" style={{ fontSize: 10, color: isToday ? colors.gold300 : colors.muted }}>{shortDate(v.date).split(" ")[1] ?? weekday(v.date)}</Text>
      </View>
      <View style={{ flex: 1, gap: 1 }}>
        <Text weight="semibold" style={{ fontSize: 14 }}>{what}</Text>
        <Muted style={{ fontSize: 12 }} numberOfLines={1}>{`${weekday(v.date)} · ${v.therapist}${v.status === "CHECKED_IN" || v.status === "IN_PROGRESS" ? ` · ${label(v.status)}` : ""}`}</Muted>
      </View>
      <Badge status={MARK[v.mark].key} text={MARK[v.mark].text} />
    </PressScale>
  );
}

const styles = StyleSheet.create({
  warn: { flexDirection: "row", alignItems: "center", gap: space.md, backgroundColor: colors.dangerBg, borderRadius: radius.lg, borderWidth: 1, borderColor: "#FECDD3", paddingHorizontal: space.md, paddingVertical: space.sm + 2 },
  rateCard: { flexDirection: "row", alignItems: "center", gap: space.md },
  tallies: { flexDirection: "row", gap: space.sm },
  list: { paddingVertical: 4, gap: 0 },
  row: { flexDirection: "row", alignItems: "center", gap: space.md, paddingVertical: 10 },
  rowDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.divider },
  date: { width: 44, height: 44, borderRadius: 12, backgroundColor: colors.navy50, alignItems: "center", justifyContent: "center" },
  dateToday: { backgroundColor: colors.navy800 },
});
