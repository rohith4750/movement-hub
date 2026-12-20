import Ionicons from "@expo/vector-icons/Ionicons";
import { useEffect, useState, type ComponentProps } from "react";
import { StyleSheet, View } from "react-native";
import { router } from "expo-router";
import * as Location from "expo-location";
import { ListRow } from "@/components/form";
import { Animated, pop, PressScale } from "@/components/motion";
import { Button, Card, ErrorBox, Muted, Skeleton, Text } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { time, today } from "@/lib/format";
import { useAttendanceDay, useMyAttendance, type AttendanceStatus } from "@/lib/queries";
import { useAction } from "@/lib/refresh";
import { colors, radius, space } from "@/theme";

/** "9:00 AM" from "09:00". */
export function clock(hhmm: string) {
  const [h, m] = hhmm.split(":").map(Number);
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

/** "8h 05m" / "45m". */
export function minutes(total: number) {
  const m = Math.max(0, Math.round(total));
  const h = Math.floor(m / 60);
  return h ? `${h}h ${String(m % 60).padStart(2, "0")}m` : `${m}m`;
}

/** Time between two instants, as minutes() text. `to` may be a timestamp (Date.now()). */
export function span(from: string, to: string | number) {
  return minutes(((typeof to === "number" ? to : new Date(to).getTime()) - new Date(from).getTime()) / 60_000);
}

/** The current time, refreshed every minute (for "on duty 2h 14m"). */
function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);
  return now;
}

/**
 * The phone's position for check-in. The server only accepts a check-in from the clinic, so this throws a message the
 * card shows when there is no position to send (permission refused, location off, no GPS fix in time).
 */
async function clinicPosition() {
  const perm = await Location.requestForegroundPermissionsAsync();
  if (!perm.granted) throw new Error("Allow location to check in. It is used only to confirm you're at the clinic.");
  if (!(await Location.hasServicesEnabledAsync())) throw new Error("Turn on location (GPS) to check in.");
  const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), 15_000));
  const pos = await Promise.race([Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }), timeout]);
  if (!pos) throw new Error("Couldn't find your location. Move near a window and try again.");
  return { latitude: pos.coords.latitude, longitude: pos.coords.longitude, accuracy: pos.coords.accuracy ?? undefined, mocked: pos.mocked ?? false };
}

type Look = { icon: ComponentProps<typeof Ionicons>["name"]; tint: string; fg: string; title: string; line: string; lineColor?: string };

/**
 * Check in / check out for today, at the top of the home screen. One tap each; the admin sees the result on the
 * Attendance screen. Late is judged against the physio's schedule (or the clinic opening time for other staff).
 */
export function AttendanceCard() {
  const q = useMyAttendance();
  const now = useNow();
  const isPhysio = useAuth((st) => st.user?.role === "PHYSIOTHERAPIST");
  const checkIn = useAction(async () => api.post("/attendance/check-in", await clinicPosition()), { refresh: ["attendance"] });
  const checkOut = useAction(() => api.post("/attendance/check-out"), { refresh: ["attendance"] });

  if (q.isLoading) return <Card style={styles.card}><Skeleton height={44} /></Card>;
  if (!q.data) return null; // offline or failed: the home screen still works; the card comes back on refresh
  const a = q.data;
  const rec = a.record;

  let look: Look;
  let action: { title: string; run: () => void; busy: boolean; ghost?: boolean } | null = null;
  if (rec && rec.checkOutAt) {
    look = { icon: "checkmark-done", tint: colors.navy50, fg: colors.navy700, title: `Day done · ${span(rec.checkInAt, rec.checkOutAt)}`, line: `${time(rec.checkInAt)} – ${time(rec.checkOutAt)}` };
  } else if (rec) {
    const late = a.status === "LATE";
    look = {
      icon: "checkmark",
      tint: late ? colors.warningBg : colors.successBg,
      fg: late ? colors.warning : colors.success,
      title: `In since ${time(rec.checkInAt)}`,
      // Short enough to fit beside the button on a 360 dp phone.
      line: late ? `${minutes(a.lateBy)} late · ${span(rec.checkInAt, now)} in` : `On time · ${span(rec.checkInAt, now)} in`,
      lineColor: late ? colors.warning : colors.success,
    };
    action = { title: "Check out", run: () => checkOut.mutate(), busy: checkOut.isPending, ghost: true };
  } else {
    const why = a.onLeave ? "You're on leave today" : a.off || !a.expectedStart ? "Day off today" : a.status === "ABSENT" ? `Expected at ${clock(a.expectedStart)}` : `Starts at ${clock(a.expectedStart)}`;
    look = { icon: "finger-print", tint: colors.gold100, fg: colors.gold700, title: "Not checked in", line: why, lineColor: a.status === "ABSENT" ? colors.danger : undefined };
    action = { title: "Check in", run: () => checkIn.mutate(), busy: checkIn.isPending, ghost: a.onLeave || a.off };
  }

  const error = checkIn.error ?? checkOut.error;
  return (
    <Card style={styles.card}>
      <View style={styles.row}>
        {/* Keyed on the state so the icon pops each time it changes (checked in → checked out). */}
        <Animated.View key={look.icon} entering={pop(0)} style={[styles.icon, { backgroundColor: look.tint }]}>
          <Ionicons name={look.icon} size={22} color={look.fg} />
        </Animated.View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text weight="bold" numberOfLines={1} style={{ fontSize: 15, color: colors.navy900 }}>{look.title}</Text>
          <Muted numberOfLines={1} style={{ fontSize: 12, color: look.lineColor ?? colors.muted }}>{look.line}</Muted>
        </View>
        {action ? <Button small title={action.title} variant={action.ghost ? "ghost" : "primary"} icon={action.ghost ? "log-out-outline" : "log-in-outline"} loading={action.busy} onPress={action.run} /> : null}
      </View>
      {error ? <ErrorBox error={error} /> : null}
      <View style={styles.links}>
        <PressScale onPress={() => router.push("/attendance-history")} scaleTo={0.95} accessibilityRole="button" style={styles.link}>
          <Ionicons name="calendar-outline" size={14} color={colors.gold700} />
          <Text weight="semibold" numberOfLines={1} style={{ fontSize: 12, color: colors.gold700 }}>My attendance</Text>
        </PressScale>
        {isPhysio ? (
          <>
            <View style={styles.linkDivider} />
            <PressScale onPress={() => router.push("/my-leave")} scaleTo={0.95} accessibilityRole="button" style={styles.link}>
              <Ionicons name="airplane-outline" size={14} color={colors.gold700} />
              <Text weight="semibold" numberOfLines={1} style={{ fontSize: 12, color: colors.gold700 }}>My leave</Text>
            </PressScale>
          </>
        ) : null}
      </View>
    </Card>
  );
}

export const ROLE: Record<string, string> = { PHYSIOTHERAPIST: "Physio", RECEPTIONIST: "Front desk", ADMIN: "Admin", ACCOUNTANT: "Accounts", SUPER_ADMIN: "MH Admin" };

/** Badge colour key (theme statusColors) and text for each attendance status. */
export const BADGE: Record<AttendanceStatus, { key: string; text: string }> = {
  PRESENT: { key: "COMPLETED", text: "Present" },
  LATE: { key: "CHECKED_IN", text: "Late" },
  ABSENT: { key: "NO_SHOW", text: "Absent" },
  NOT_YET: { key: "SCHEDULED", text: "Not in yet" },
  ON_LEAVE: { key: "RESCHEDULED", text: "On leave" },
  OFF: { key: "DRAFT", text: "Day off" },
};

/** A coloured count box (Present 4, Late 1, …). */
export function Tally({ n, label, fg, bg }: { n: number; label: string; fg: string; bg: string }) {
  return (
    <View style={[styles.tally, { backgroundColor: bg }]}>
      <Text weight="bold" style={{ fontSize: 24, color: fg, letterSpacing: -0.5 }}>{n}</Text>
      <Text weight="semibold" numberOfLines={1} style={{ fontSize: 11, color: fg }}>{label}</Text>
    </View>
  );
}

/** Admin home: today's attendance in one line, opening the full register. */
export function StaffTodayRow() {
  const q = useAttendanceDay(today());
  const s = q.data ? q.data.summary : null;
  const parts = s ? [`${s.present} in`, s.late ? `${s.late} late` : "", s.absent ? `${s.absent} absent` : "", s.onLeave ? `${s.onLeave} on leave` : ""].filter(Boolean) : [];
  return <ListRow icon="finger-print-outline" title="Staff attendance" subtitle={s ? parts.join(" · ") : "Who's in today"} onPress={() => router.push("/attendance")} />;
}

const styles = StyleSheet.create({
  card: { paddingVertical: 12 },
  row: { flexDirection: "row", alignItems: "center", gap: space.md },
  tally: { flex: 1, alignItems: "center", paddingVertical: 10, borderRadius: radius.md, gap: 1 },
  links: { flexDirection: "row", alignItems: "center", borderTopWidth: 1, borderTopColor: colors.divider, paddingTop: 8 },
  link: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4, paddingVertical: 2 },
  linkDivider: { width: 1, height: 16, backgroundColor: colors.divider },
  icon: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
});
