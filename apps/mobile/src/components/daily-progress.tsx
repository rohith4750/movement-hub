/**
 * Daily progress for a treatment plan: the plan's ledger, newest first, one row per treatment day. A recorded day is
 * "Day 1", "Day 2", …; a day with a visit booked but no session recorded shows Missed (or Not recorded when the patient
 * came, Due today for today) and can be tapped to record it later. Days with no visit and nothing recorded aren't listed.
 */
import { useQuery } from "@tanstack/react-query";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { PainScale } from "@/components/clinical-plan-form";
import { Sheet } from "@/components/form";
import { PressScale, Reveal } from "@/components/motion";
import { Badge, Button, Card, ErrorBox, Field, FormProblem, H2, Input, Loading, Muted, Row, Text } from "@/components/ui";
import { api, fieldErrors } from "@/lib/api";
import { dayParts, today } from "@/lib/format";
import { qk } from "@/lib/query-keys";
import { useAction } from "@/lib/refresh";
import { PROGRESS_STATUS_LABEL, type ProgressDay, type ProgressLog, type ProgressStatus } from "@/lib/types";
import { useValidation } from "@/lib/validation";
import { colors, space } from "@/theme";

const VISIBLE = 14;

const dayLabel = (d: string) => {
  const x = dayParts(d);
  return `${x.weekday} ${x.day} ${x.month}`;
};
const shortDay = (d: string) => {
  const x = dayParts(d);
  return `${x.day} ${x.month}`;
};
const STATUS_BADGE: Record<ProgressStatus, string> = { IMPROVED: "COMPLETED", SAME: "SCHEDULED", WORSE: "CANCELLED" };

type DayState = NonNullable<ProgressDay["state"]>;
/** A day's place in the ledger. An older server sends no state: a day with its own entry is done, the rest aren't listed. */
const stateOf = (d: ProgressDay): DayState => d.state ?? (d.entryId ? "DONE" : "NONE");
/** A treatment day with no session recorded: its badge and the reason under the date. */
const OPEN_DAY: Partial<Record<DayState, { badge: string; text: string; reason: string }>> = {
  MISSED: { badge: "MISSED", text: "Missed", reason: "No session recorded" },
  NOT_RECORDED: { badge: "PENDING", text: "Not recorded", reason: "Visit done, session not recorded" },
  DUE: { badge: "SCHEDULED", text: "Due today", reason: "Not recorded yet" },
};

/** A therapy of the plan, and how many days it was prescribed for (null = every day). */
export interface PlanTherapy {
  id: string;
  name: string;
  category: string;
  days?: number | null;
}

/** How many sessions (days with their own entry, other than `except`) each therapy was done in. */
const doneCounts = (days: ProgressDay[], except: string) => {
  const out = new Map<string, number>();
  for (const d of days) {
    if (d.carriedForward || d.date === except || d.recordedOn !== d.date) continue;
    for (const i of d.items ?? []) if (i.status === "DONE" && i.itemId && !i.carriedForward) out.set(i.itemId, (out.get(i.itemId) ?? 0) + 1);
  }
  return out;
};

export function DailyProgressCard({ planId, canRecord, therapies = [], title = "Daily progress" }: { planId: string; canRecord: boolean; therapies?: PlanTherapy[]; title?: string }) {
  const q = useQuery({ queryKey: qk.progressLog(planId), queryFn: () => api.get<ProgressLog>(`/treatment-plans/${planId}/progress-log`) });
  const [showAll, setShowAll] = useState(false);
  // The record-progress sheet is its own component (own form state and checks). It gets a new key each time it opens,
  // so it always starts fresh: prefilled from that day, with no old messages or half-typed text.
  const [sheet, setSheet] = useState<{ key: number; date: string; day: ProgressDay | undefined } | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);

  const log = q.data;
  const recordable = canRecord && !!log?.editable;
  const todayYmd = today();

  const openSheet = (day: ProgressDay | undefined, date: string) => {
    setSheet((s) => ({ key: (s ? s.key : 0) + 1, date, day }));
    setSheetOpen(true);
  };

  const days = log?.days ?? [];
  // The ledger lists treatment days only: recorded, missed, not recorded, or due today.
  const ledger = days.filter((d) => stateOf(d) !== "NONE");
  const shown = showAll ? ledger : ledger.slice(0, VISIBLE);
  const todayRow = days.find((d) => d.date === todayYmd);
  const doneToday = !!todayRow && stateOf(todayRow) === "DONE";
  const missed = ledger.filter((d) => stateOf(d) === "MISSED").length;

  return (
    <Card>
      <Row style={{ justifyContent: "space-between" }}>
        <H2>{title}</H2>
        {log ? <Muted style={{ fontSize: 12 }}>{log.entries} done{missed ? ` · ${missed} missed` : ""}</Muted> : null}
      </Row>

      {recordable ? (
        <Button title={doneToday ? "Update today's session" : "Record today's session"} icon="create-outline" variant="ghost" onPress={() => openSheet(todayRow, todayYmd)} />
      ) : null}

      {q.isLoading ? (
        <Loading />
      ) : q.error && !q.data ? (
        <ErrorBox error={q.error} onRetry={() => q.refetch()} />
      ) : ledger.length === 0 ? (
        <Muted>No sessions yet.</Muted>
      ) : (
        <>
          {shown.map((d, i) => {
            const openDay = OPEN_DAY[stateOf(d)]; // set when no session is recorded for this treatment day
            const when = d.date === todayYmd ? `Today · ${shortDay(d.date)}` : dayLabel(d.date);
            // Recorded after the day itself (a missed day filled in later): the ledger says so.
            const late = !openDay && !!d.recordedAt && d.recordedAt > d.date ? shortDay(d.recordedAt) : "";
            const reason = openDay ? (d.visitStatus === "NO_SHOW" ? "Didn't come" : openDay.reason) : "";
            return (
              <Reveal key={d.date} index={Math.min(i, 6)}>
              <PressScale
                scaleTo={0.985}
                dim
                disabled={!recordable}
                onPress={() => openSheet(d, d.date)}
                accessibilityRole={recordable ? "button" : undefined}
                accessibilityLabel={`${dayLabel(d.date)}, ${openDay ? `${openDay.text}${recordable ? ", tap to record it" : ""}` : `Day ${d.dayNo ?? ""}`}`}
                style={{ paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.navy50 }}
              >
                <Row style={{ justifyContent: "space-between" }}>
                  <Text weight="semibold">{d.dayNo ? `Day ${d.dayNo} · ${when}` : when}</Text>
                  {openDay ? (
                    <Badge status={openDay.badge} text={openDay.text} />
                  ) : (
                    <Row gap={6}>
                      {d.painScore != null ? <Text weight="semibold" style={{ color: colors.navy700 }}>Pain {d.painScore}/10</Text> : null}
                      {d.status ? <Badge status={STATUS_BADGE[d.status]} text={PROGRESS_STATUS_LABEL[d.status]} /> : null}
                    </Row>
                  )}
                </Row>
                {openDay ? (
                  <Muted style={{ fontSize: 12 }}>
                    {reason}
                    {recordable ? <Text weight="semibold" style={{ fontSize: 12, color: colors.gold700 }}> · Tap to record it</Text> : null}
                  </Muted>
                ) : (
                  <>
                    {d.notes ? <Muted numberOfLines={2}>{d.notes}</Muted> : null}
                    {d.items && d.items.length ? (
                      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 4 }}>
                        {d.items.map((it) => (
                          <View key={it.name} style={{ opacity: it.carriedForward ? 0.6 : 1 }}>
                            <Badge status={it.status === "DONE" ? "COMPLETED" : STATUS_BADGE[it.status]} text={it.status === "DONE" ? `✓ ${it.name}` : `${it.name}: ${PROGRESS_STATUS_LABEL[it.status]}`} />
                          </View>
                        ))}
                      </View>
                    ) : null}
                    {d.items && d.items.some((it) => it.note) ? <Muted style={{ fontSize: 12 }} numberOfLines={2}>{d.items.filter((it) => it.note).map((it) => `${it.name}: ${it.note}`).join(" · ")}</Muted> : null}
                    {d.recordedBy || late ? (
                      <Muted style={{ fontSize: 12 }}>
                        {d.recordedBy ? `By ${d.recordedBy}` : ""}
                        {d.recordedBy && late ? " · " : ""}
                        {late ? `added later, on ${late}` : ""}
                      </Muted>
                    ) : null}
                  </>
                )}
              </PressScale>
              </Reveal>
            );
          })}
          {ledger.length > VISIBLE ? (
            <Button title={showAll ? "Show less" : `Show all ${ledger.length} days`} variant="ghost" small onPress={() => setShowAll((v) => !v)} style={{ alignSelf: "flex-start" }} />
          ) : null}
        </>
      )}

      {sheet ? <ProgressSheet key={sheet.key} open={sheetOpen} onClose={() => setSheetOpen(false)} planId={planId} date={sheet.date} day={sheet.day} therapies={therapies} counts={doneCounts(days, sheet.date)} /> : null}
    </Card>
  );
}


/* ───────────────────────── Record progress sheet ───────────────────────── */

/**
 * One day = one session: the pain score (VAS), the plan's therapies given in it, and the assessment for the day.
 * New days start with the therapies that still have days left ticked; a day already recorded opens as it was saved.
 * Prefilled when it mounts; the card gives it a new key every time it opens.
 */
function ProgressSheet({ open, onClose, planId, date, day, therapies, counts }: { open: boolean; onClose: () => void; planId: string; date: string; day: ProgressDay | undefined; therapies: PlanTherapy[]; counts: Map<string, number> }) {
  const own = !!day && !day.carriedForward && day.recordedOn === day.date;
  const [pain, setPain] = useState(day && day.painScore != null ? day.painScore : 5);
  const [notes, setNotes] = useState(own && day ? day.notes ?? "" : "");
  const [done, setDone] = useState<string[]>(() => {
    if (own && day) {
      const saved = (day.items ?? []).filter((i) => i.status === "DONE" && !i.carriedForward && i.itemId).map((i) => i.itemId as string);
      if (saved.length) return saved;
    }
    // A new session: every therapy that still has days left.
    return therapies.filter((t) => !t.days || (counts.get(t.id) ?? 0) < t.days).map((t) => t.id);
  });
  const toggle = (id: string) => setDone((d) => (d.includes(id) ? d.filter((x) => x !== id) : [...d, id]));

  const save = useAction(
    () =>
      api.put(`/treatment-plans/${planId}/progress-log/${date}`, {
        painScore: pain,
        // The overall rating is no longer asked; a day that already had one keeps it.
        status: own && day ? day.status : null,
        notes: notes.trim() || null,
        ...(therapies.length ? { items: done.map((id) => ({ itemId: id, status: "DONE" as const })) } : {}),
      }),
    { refresh: ["clinical"], onSuccess: onClose },
  );
  const v = useValidation({ therapies: therapies.length && !done.length ? "Tick the therapies given in this session" : undefined }, fieldErrors(save.error));

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={`Session · ${date === today() ? "Today" : dayLabel(date)}`}
      footer={
        <View style={{ gap: space.sm }}>
          <FormProblem show={v.showSummary} />
          <Button title="Save session" icon="save-outline" onPress={() => v.attempt(() => save.mutate())} loading={save.isPending} />
        </View>
      }
    >
      <PainScale label="Pain score (VAS)" value={pain} onChange={setPain} />
      {therapies.length ? (
        <Field label={date === today() ? "Therapies given today" : "Therapies given that day"} required error={v.err("therapies")} hint="One session a day. Tick what was done.">
          <View style={{ gap: 6 }}>
            {therapies.map((t) => {
              const on = done.includes(t.id);
              const used = counts.get(t.id) ?? 0;
              const over = !!t.days && used >= t.days;
              return (
                <Pressable
                  key={t.id}
                  onPress={() => toggle(t.id)}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on }}
                  style={{ flexDirection: "row", alignItems: "center", gap: space.sm, paddingVertical: 10, paddingHorizontal: space.md, borderRadius: 10, borderWidth: 1, borderColor: on ? colors.gold500 : colors.navy100, backgroundColor: on ? colors.navy50 : colors.white }}
                >
                  <Ionicons name={on ? "checkbox" : "square-outline"} size={22} color={on ? colors.gold700 : colors.navy500} />
                  <Text weight="semibold" style={{ flex: 1 }} numberOfLines={1}>{t.name}</Text>
                  <Muted style={{ fontSize: 12, color: over ? colors.warning : colors.muted }}>{t.days ? `${used}/${t.days} days` : `${used} done`}</Muted>
                </Pressable>
              );
            })}
          </View>
        </Field>
      ) : null}
      <Field label="Assessment for the day">
        <Input value={notes} onChangeText={setNotes} multiline maxLength={2000} placeholder="How the patient is today and how they responded" />
      </Field>
      <ErrorBox error={save.error} />
    </Sheet>
  );
}
