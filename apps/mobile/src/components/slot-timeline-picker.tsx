import Ionicons from "@expo/vector-icons/Ionicons";
import { type ComponentRef, useEffect, useMemo, useRef } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { clock12 } from "@/components/form";
import { Text } from "@/components/ui";
import { dayParts, hhmm, today } from "@/lib/format";
import type { AvailabilityRow } from "@/lib/types";
import { colors, radius, shadow, space } from "@/theme";

const DAY_START_MIN = 6 * 60; // 06:00 AM
const DAY_END_MIN = 21 * 60; // 09:00 PM
const STEP = 30;
const TICK_W = 68; // crisp 30-min spacing so "6:30 AM" never crowds
const DURATIONS = [30, 60, 90, 120] as const;

const toMin = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));
const fromMin = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

const TICKS: number[] = [];
for (let m = DAY_START_MIN; m <= DAY_END_MIN; m += STEP) TICKS.push(m);

const MONTH_SHORT = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
export const isSundayDate = (ymd: string) => new Date(`${ymd}T12:00:00Z`).getUTCDay() === 0;

/** 1. Horizontal Date Strip with vertical month pills (Movement Hub cream + navy + gold style). */
export function MonthDateStrip({
  days,
  selected,
  onSelect,
}: {
  days: { date: string; free: number; holiday?: string | null }[];
  selected: string;
  onSelect: (date: string) => void;
}) {
  const items = useMemo(() => {
    const out: ({ kind: "month"; key: string; label: string } | { kind: "day"; key: string; date: string; free: number; holiday?: string | null })[] = [];
    let lastMonth = -1;
    for (const d of days) {
      const m = Number(d.date.slice(5, 7)) - 1;
      if (m !== lastMonth) {
        out.push({ kind: "month", key: `m-${d.date}`, label: MONTH_SHORT[m] ?? "" });
        lastMonth = m;
      }
      out.push({ kind: "day", key: d.date, date: d.date, free: d.free, holiday: d.holiday });
    }
    return out;
  }, [days]);

  return (
    <View style={styles.dateCard}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.dateScroll}>
        {items.map((it) => {
          if (it.kind === "month") {
            return (
              <View key={it.key} style={styles.monthPill}>
                <Text weight="bold" style={styles.monthPillText}>
                  {it.label}
                </Text>
              </View>
            );
          }
          const active = it.date === selected;
          const p = dayParts(it.date);
          const sun = isSundayDate(it.date);
          const closed = sun || !!it.holiday;
          const hasFree = !closed && it.free > 0;
          return (
            <Pressable
              key={it.key}
              onPress={() => onSelect(it.date)}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              accessibilityLabel={`${p.weekday} ${p.day} ${p.month}, ${it.holiday ? `holiday ${it.holiday}` : sun ? "Sunday closed" : `${it.free} free`}`}
              style={[styles.dayItem, closed && { opacity: active ? 1 : 0.65 }]}
            >
              <Text weight="semibold" style={[styles.dayWeekday, active && { color: colors.navy900 }, closed && !active && { color: colors.danger }]}>
                {p.weekday}
              </Text>
              <View style={[styles.dayCircle, active && styles.dayCircleActive]}>
                <Text weight="bold" style={[styles.dayNum, active && { color: colors.white }]}>
                  {p.day}
                </Text>
              </View>
              <View
                style={[
                  styles.dayDot,
                  { backgroundColor: active ? colors.gold500 : hasFree ? colors.success : colors.border },
                ]}
              />
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

type SegmentState = "free" | "booked" | "blocked" | "past";

function getSegmentStates(row: AvailabilityRow | undefined, day: string): Map<number, SegmentState> {
  const map = new Map<number, SegmentState>();
  const nowHm = hhmm(new Date());
  const isToday = day === today();
  const nowMin = toMin(nowHm);

  if (isSundayDate(day) || row?.holiday || row?.onLeave) {
    for (let m = DAY_START_MIN; m < DAY_END_MIN; m += STEP) map.set(m, "blocked");
    return map;
  }

  // Default all 30-min intervals to "free" (unless already passed) Mon–Sat 6:00 AM – 9:00 PM
  for (let m = DAY_START_MIN; m < DAY_END_MIN; m += STEP) {
    if (isToday && m < nowMin) map.set(m, "past");
    else map.set(m, "free");
  }

  if (!row) return map;

  // Mark booked & blocked intervals returned from backend
  for (const t of row.taken ?? []) {
    const start = toMin(hhmm(t.startAt));
    const end = toMin(hhmm(t.endAt));
    const state: SegmentState = t.status === "BOOKED" ? "booked" : "blocked";
    for (let m = DAY_START_MIN; m < DAY_END_MIN; m += STEP) {
      if (m < end && m + STEP > start) {
        map.set(m, state);
      }
    }
  }

  return map;
}

/** 2. Interactive Horizontal Timeline Slider with `− 60 Mins +` stepper & overlap-aware `▲ ─── ▲` bracket. */
export function SlotTimelinePicker({
  day,
  fromTime,
  duration,
  availabilityRow,
  onChangeFrom,
  onChangeDuration,
}: {
  day: string;
  fromTime: string;
  duration: number;
  availabilityRow?: AvailabilityRow;
  onChangeFrom: (from: string) => void;
  onChangeDuration: (mins: number) => void;
}) {
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const segStates = useMemo(() => getSegmentStates(availabilityRow, day), [availabilityRow, day]);

  const startMin = fromTime ? toMin(fromTime) : DAY_START_MIN;
  const endMin = Math.min(DAY_END_MIN, startMin + duration);
  const clampedDurationIdx = Math.max(0, DURATIONS.indexOf(duration as (typeof DURATIONS)[number]));
  const canDec = duration > DURATIONS[0];
  const canInc = duration < DURATIONS[DURATIONS.length - 1];

  // Determine whether the currently selected [startMin, endMin) collides with booked/blocked/past/after-9PM
  const sunday = isSundayDate(day);
  const holidayName = availabilityRow?.holiday ?? null;
  const selectionStatus = useMemo<"free" | "overlap" | "past" | "outside">(() => {
    if (sunday || holidayName) return "overlap";
    if (!fromTime) return "free";
    if (availabilityRow?.onLeave) return "overlap";
    if (startMin < DAY_START_MIN || startMin + duration > DAY_END_MIN) return "outside";
    for (let m = startMin; m < startMin + duration; m += STEP) {
      const s = segStates.get(m);
      if (s === "booked" || s === "blocked") return "overlap";
      if (s === "past") return "past";
    }
    return "free";
  }, [sunday, holidayName, fromTime, startMin, duration, segStates, availabilityRow?.onLeave]);

  // Smoothly scroll timeline near selected start when it changes externally (e.g. picking a physio or first open slot)
  useEffect(() => {
    const idx = Math.max(0, (startMin - DAY_START_MIN) / STEP);
    const x = Math.max(0, idx * TICK_W - 84);
    scrollRef.current?.scrollTo({ x, animated: true });
  }, [startMin]);

  const decDuration = () => {
    const next = clampedDurationIdx > 0 ? DURATIONS[clampedDurationIdx - 1] : Math.max(30, duration - 30);
    onChangeDuration(next);
  };
  const incDuration = () => {
    const next = clampedDurationIdx < DURATIONS.length - 1 ? DURATIONS[clampedDurationIdx + 1] : Math.min(120, duration + 30);
    const maxAllowedStart = DAY_END_MIN - next;
    if (startMin > maxAllowedStart) onChangeFrom(fromMin(Math.max(DAY_START_MIN, maxAllowedStart)));
    onChangeDuration(next);
  };

  const validStartOffset = Math.max(0, (startMin - DAY_START_MIN) / STEP) * TICK_W;
  const bracketWidth = (duration / STEP) * TICK_W;
  const isOk = selectionStatus === "free";

  const statusText =
    holidayName
      ? `Closed · ${holidayName}`
      : sunday
        ? "Closed · Sunday"
        : selectionStatus === "free"
          ? "Available"
          : availabilityRow?.onLeave
            ? "On leave today"
            : selectionStatus === "overlap"
              ? "Blocked · Overlaps"
              : selectionStatus === "outside"
                ? "Ends after 9:00 PM"
                : "Time passed";

  return (
    <View style={styles.timelineCard}>
      {/* Time summary + (−) 60 Mins (+) stepper */}
      <View style={styles.timeTop}>
        <View style={styles.timeSummary}>
          <Text weight="bold" style={styles.timeEyebrow}>
            TIME
          </Text>
          <Text weight="bold" style={styles.timeRange}>
            {fromTime ? `${clock12(fromTime)} – ${clock12(fromMin(endMin))}` : "Tap a start time"}
          </Text>
          <View
            style={[
              styles.statusPill,
              isOk ? { backgroundColor: colors.successBg } : { backgroundColor: colors.dangerBg },
            ]}
          >
            <View style={[styles.statusDot, { backgroundColor: isOk ? colors.success : colors.danger }]} />
            <Text weight="semibold" style={{ fontSize: 12, color: isOk ? colors.success : colors.danger }}>
              {statusText}
            </Text>
          </View>
        </View>

        <View style={styles.stepper}>
          <Pressable
            onPress={decDuration}
            disabled={!canDec}
            accessibilityRole="button"
            accessibilityLabel="Decrease duration by 30 minutes"
            style={[styles.stepBtn, !canDec && styles.stepBtnOff]}
          >
            <Ionicons name="remove" size={18} color={canDec ? colors.navy900 : colors.muted} />
          </Pressable>
          <View style={styles.stepValBox}>
            <Text weight="bold" style={styles.stepVal}>
              {duration}
            </Text>
            <Text style={styles.stepUnit}>Mins</Text>
          </View>
          <Pressable
            onPress={incDuration}
            disabled={!canInc}
            accessibilityRole="button"
            accessibilityLabel="Increase duration by 30 minutes"
            style={[styles.stepBtn, !canInc && styles.stepBtnOff]}
          >
            <Ionicons name="add" size={18} color={canInc ? colors.navy900 : colors.muted} />
          </Pressable>
        </View>
      </View>

      {/* Scrollable Horizontal Ruler */}
      <ScrollView
        ref={scrollRef}
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.rulerScroll}
      >
        <View style={{ width: (TICKS.length - 1) * TICK_W + TICK_W, paddingHorizontal: TICK_W / 2 }}>
          {/* Time labels + tap targets */}
          <View style={styles.tickLabelsRow}>
            {TICKS.map((m) => {
              const disabled = m + duration > DAY_END_MIN;
              const isStart = m === startMin;
              const isEnd = m === endMin;
              const s = segStates.get(m);
              const blocked = s === "booked" || s === "blocked" || s === "past";
              return (
                <Pressable
                  key={m}
                  disabled={disabled}
                  onPress={() => onChangeFrom(fromMin(m))}
                  accessibilityRole="button"
                  accessibilityLabel={`Start at ${clock12(fromMin(m))}`}
                  style={[styles.tickHit, { left: ((m - DAY_START_MIN) / STEP) * TICK_W }]}
                >
                  <Text
                    weight={isStart || isEnd ? "bold" : "medium"}
                    style={[
                      styles.tickText,
                      (isStart || isEnd) && { color: isOk ? colors.navy900 : colors.danger },
                      (disabled || blocked) && !(isStart || isEnd) && { color: "#94A3B8" },
                    ]}
                  >
                    {clock12(fromMin(m))}
                  </Text>
                  <View
                    style={[
                      styles.tickMark,
                      (isStart || isEnd) && { height: 10, backgroundColor: isOk ? colors.gold500 : colors.danger },
                    ]}
                  />
                </Pressable>
              );
            })}
          </View>

          {/* Colored 30-min Availability Strip */}
          <View style={styles.barRow}>
            {TICKS.slice(0, -1).map((m) => {
              const st = segStates.get(m) ?? "free";
              const barColor =
                st === "free"
                  ? colors.success
                  : st === "booked"
                    ? colors.danger
                    : "#CBD5E1";
              const canStart = m + duration <= DAY_END_MIN;
              return (
                <Pressable
                  key={m}
                  disabled={!canStart}
                  onPress={() => onChangeFrom(fromMin(m))}
                  style={[styles.barSeg, { width: TICK_W, backgroundColor: barColor, opacity: st === "past" ? 0.45 : 0.9 }]}
                />
              );
            })}
          </View>

          {/* Playo-style Sliding Pointer Bracket (▲ ───────── ▲) */}
          <View style={styles.bracketTrack}>
            <View
              style={[
                styles.bracketWrap,
                { left: validStartOffset, width: bracketWidth },
              ]}
            >
              <View style={[styles.pointer, { left: -6 }]}>
                <Ionicons name="caret-up" size={14} color={isOk ? colors.navy900 : colors.danger} />
              </View>
              <View style={[styles.bracketLine, { backgroundColor: isOk ? colors.navy900 : colors.danger }]}>
                <Text weight="bold" style={styles.bracketBadge}>
                  {duration}m
                </Text>
              </View>
              <View style={[styles.pointer, { right: -6 }]}>
                <Ionicons name="caret-up" size={14} color={isOk ? colors.navy900 : colors.danger} />
              </View>
            </View>
          </View>
        </View>
      </ScrollView>

      {/* Compact Legend */}
      <View style={styles.legendRow}>
        <LegendDot color={colors.success} text="Free" />
        <LegendDot color={colors.danger} text="Booked" />
        <LegendDot color="#CBD5E1" text="Blocked / Past" />
        <Text style={styles.legendHint}>Tap any 30-min mark</Text>
      </View>
    </View>
  );
}

function LegendDot({ color, text }: { color: string; text: string }) {
  return (
    <View style={styles.legendItem}>
      <View style={[styles.legendDot, { backgroundColor: color }]} />
      <Text style={styles.legendText}>{text}</Text>
    </View>
  );
}

/** 3. Selectable Physiotherapist Card Grid (Playo "Turf 1" style, Movement Hub navy + gold branding). */
export function PhysioPickCard({
  name,
  colorTag,
  isPlanPhysio,
  selected,
  status,
  freeCount,
  onPress,
}: {
  name: string;
  colorTag?: string | null;
  isPlanPhysio?: boolean;
  selected: boolean;
  status: "free" | "busy" | "leave";
  freeCount?: number;
  onPress: () => void;
}) {
  const cleanInitial = name.replace(/^(Dr\.?|Dr\s+)/i, "").trim().charAt(0).toUpperCase() || "P";
  const badgeBg = status === "free" ? colors.successBg : status === "leave" ? "#F1F5F9" : colors.dangerBg;
  const badgeFg = status === "free" ? colors.success : status === "leave" ? colors.muted : colors.danger;
  const badgeLabel = status === "free" ? "Free" : status === "leave" ? "On leave" : "Booked";

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      style={[styles.physioCard, selected && styles.physioCardOn]}
    >
      <View style={[styles.physioStripe, { backgroundColor: colorTag ?? colors.gold500 }]} />
      <View style={[styles.physioAvatar, { backgroundColor: selected ? colors.navy900 : colors.navy50 }]}>
        <Text weight="bold" style={{ fontSize: 17, color: selected ? colors.gold300 : colors.navy800 }}>
          {cleanInitial}
        </Text>
      </View>
      <Text weight="bold" numberOfLines={1} style={styles.physioName}>
        {name}
      </Text>
      {isPlanPhysio ? (
        <Text weight="bold" style={styles.planTag}>
          PLAN PHYSIO
        </Text>
      ) : freeCount !== undefined ? (
        <Text style={styles.freeHint}>{freeCount} open</Text>
      ) : null}
      <View style={[styles.physioBadge, { backgroundColor: badgeBg }]}>
        <Text weight="semibold" style={{ fontSize: 12, color: badgeFg }}>
          {badgeLabel}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  dateCard: {
    backgroundColor: colors.white,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: space.sm,
    ...shadow,
  },
  dateScroll: {
    paddingHorizontal: space.sm,
    gap: 6,
    alignItems: "center",
  },
  monthPill: {
    backgroundColor: colors.gold100,
    borderWidth: 1,
    borderColor: colors.creamBorder,
    borderRadius: radius.md,
    width: 30,
    height: 64,
    alignItems: "center",
    justifyContent: "center",
    marginHorizontal: 2,
  },
  monthPillText: {
    fontSize: 12,
    color: colors.gold700,
    transform: [{ rotate: "-90deg" }],
    width: 48,
    textAlign: "center",
  },
  dayItem: {
    width: 48,
    alignItems: "center",
    gap: 5,
    paddingVertical: 4,
  },
  dayWeekday: {
    fontSize: 12,
    color: colors.muted,
  },
  dayCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
  dayCircleActive: {
    backgroundColor: colors.navy900,
  },
  dayNum: {
    fontSize: 15,
    color: colors.navy900,
  },
  dayDot: {
    width: 5,
    height: 5,
    borderRadius: 3,
  },

  timelineCard: {
    backgroundColor: colors.white,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: "hidden",
    ...shadow,
  },
  timeTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.sm,
    padding: space.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
    backgroundColor: colors.cream,
  },
  timeSummary: {
    flex: 1,
    gap: 3,
  },
  timeEyebrow: {
    fontSize: 12,
    color: colors.gold700,
    letterSpacing: 0.8,
  },
  timeRange: {
    fontSize: 17,
    color: colors.navy900,
  },
  statusPill: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.pill,
    marginTop: 2,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  stepper: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: colors.white,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.creamBorder,
    padding: 4,
  },
  stepBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.navy50,
  },
  stepBtnOff: {
    opacity: 0.4,
  },
  stepValBox: {
    minWidth: 44,
    alignItems: "center",
  },
  stepVal: {
    fontSize: 15,
    color: colors.navy900,
  },
  stepUnit: {
    fontSize: 12,
    color: colors.muted,
    marginTop: -2,
  },

  rulerScroll: {
    paddingTop: space.md,
    paddingBottom: space.sm,
  },
  tickLabelsRow: {
    position: "relative",
    height: 32,
  },
  tickHit: {
    position: "absolute",
    width: TICK_W,
    marginLeft: -TICK_W / 2,
    alignItems: "center",
    justifyContent: "flex-end",
    height: 32,
  },
  tickText: {
    fontSize: 12,
    color: colors.muted,
    marginBottom: 4,
  },
  tickMark: {
    width: 1.5,
    height: 6,
    backgroundColor: colors.border,
  },
  barRow: {
    flexDirection: "row",
    height: 8,
    borderRadius: 4,
    overflow: "hidden",
    backgroundColor: colors.divider,
  },
  barSeg: {
    height: 8,
    borderRightWidth: 1,
    borderRightColor: colors.white,
  },
  bracketTrack: {
    position: "relative",
    height: 30,
    marginTop: 2,
  },
  bracketWrap: {
    position: "absolute",
    top: 0,
    height: 28,
    justifyContent: "center",
  },
  bracketLine: {
    height: 3,
    borderRadius: 2,
    alignItems: "center",
    justifyContent: "center",
    marginHorizontal: 2,
  },
  bracketBadge: {
    position: "absolute",
    fontSize: 12,
    color: colors.white,
    backgroundColor: colors.navy900,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: radius.pill,
    overflow: "hidden",
  },
  pointer: {
    position: "absolute",
    top: -3,
  },

  legendRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 10,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
    backgroundColor: colors.bg,
  },
  legendItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  legendDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  legendText: {
    fontSize: 12,
    color: colors.muted,
  },
  legendHint: {
    marginLeft: "auto",
    fontSize: 12,
    color: colors.muted,
  },

  physioCard: {
    width: 144,
    alignItems: "center",
    gap: 6,
    paddingVertical: space.md,
    paddingHorizontal: space.sm,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    overflow: "hidden",
    ...shadow,
  },
  physioCardOn: {
    borderColor: colors.gold500,
    borderWidth: 2,
    backgroundColor: colors.cream,
  },
  physioStripe: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: 4,
  },
  physioAvatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 2,
  },
  physioName: {
    fontSize: 13,
    color: colors.navy900,
    textAlign: "center",
  },
  planTag: {
    fontSize: 12,
    color: colors.gold700,
  },
  freeHint: {
    fontSize: 12,
    color: colors.muted,
  },
  physioBadge: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: radius.pill,
  },
});
