import { router } from "expo-router";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Muted, Text } from "@/components/ui";
import { shortDate, time } from "@/lib/format";
import type { PlanVisit } from "@/lib/types";
import { colors } from "@/theme";

const VISIT_TYPE: Record<string, string> = { THERAPY_SESSION: "In Hub", HOME_VISIT: "Home visit", INITIAL_CONSULTATION: "Consultation", FOLLOW_UP_CONSULTATION: "Follow up" };

const COLS = [
  { key: "day", label: "Day", width: 44 },
  { key: "session", label: "Session", width: 150 },
  { key: "therapist", label: "Therapist", width: 110 },
  { key: "slot", label: "Time slot", width: 118 },
  { key: "type", label: "Visit type", width: 84 },
  { key: "pain", label: "Pain", width: 50 },
] as const;

const cell = (v: PlanVisit, key: (typeof COLS)[number]["key"]) => {
  switch (key) {
    case "day":
      return v.dayNo ? String(v.dayNo) : "—";
    case "session":
      return v.sessionName;
    case "therapist":
      return v.therapistName;
    case "slot":
      return `${shortDate(v.startAt)}, ${time(v.startAt)}`;
    case "type":
      return VISIT_TYPE[v.type] ?? v.type;
    case "pain":
      return v.painScore == null ? "—" : `${v.painScore}/10`;
  }
};

/**
 * A plan's sessions as a table: Day no. · Session · Therapist · Time slot · Visit type · Pain. Scrolls sideways on a
 * phone. Tapping a row opens the session (pain score and the day's assessment are recorded there).
 */
export function SessionsTable({ visits }: { visits: PlanVisit[] }) {
  if (!visits.length) return <Muted>No sessions booked yet.</Muted>;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false}>
      <View>
        <View style={[styles.row, styles.head]}>
          {COLS.map((c) => (
            <Text key={c.key} weight="semibold" style={[styles.cell, styles.headText, { width: c.width }]}>{c.label}</Text>
          ))}
        </View>
        {visits.map((v) => {
          const missed = v.status === "NO_SHOW";
          return (
            <Pressable
              key={v.id}
              onPress={() => (v.therapySessionId ? router.push({ pathname: "/session/[id]", params: { id: v.therapySessionId } }) : router.push({ pathname: "/appointment/[id]", params: { id: v.id } }))}
              accessibilityRole="button"
              accessibilityLabel={`Day ${v.dayNo ?? "missed"}, ${v.sessionName}`}
              style={styles.row}
            >
              {COLS.map((c) => (
                <Text key={c.key} numberOfLines={2} style={[styles.cell, { width: c.width }, missed && { color: colors.muted }]}>
                  {c.key === "day" && missed ? "Absent" : cell(v, c.key)}
                </Text>
              ))}
            </Pressable>
          );
        })}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: colors.navy50, paddingVertical: 8 },
  head: { backgroundColor: colors.navy50, borderRadius: 6, paddingVertical: 6 },
  cell: { fontSize: 13, paddingHorizontal: 4 },
  headText: { color: colors.navy700, fontSize: 12 },
});
