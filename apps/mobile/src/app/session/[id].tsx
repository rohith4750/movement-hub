import Ionicons from "@expo/vector-icons/Ionicons";
import { VisitChargeCard } from "@/components/visit-charge";
import { useQuery } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Badge, Button, Card, Caption, ErrorBox, Field, FieldError, FormProblem, H2, Input, KeyValue, Loading, Muted, Row, Screen, Text, TopBar } from "@/components/ui";
import { api, fieldErrors } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { confirm } from "@/lib/confirm";
import { fullName, time } from "@/lib/format";
import { sessionOptions } from "@/lib/queries";
import { useAction } from "@/lib/refresh";
import { minLen, useValidation } from "@/lib/validation";
import { colors, control, radius, space } from "@/theme";

type Exercise = { name: string; sets: string; reps: string };

/** Physio flow: start session (pain before) → treat → complete (pain after, notes, exercises). */
export default function SessionScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const user = useAuth((s) => s.user);
  const q = useQuery({ ...sessionOptions(id), enabled: !!id });
  const s = q.data;

  // Form state (null = use the value already saved on the session)
  const [painBefore, setPainBefore] = useState<number | null>(null);
  const [painAfter, setPainAfter] = useState(3);
  const [rating, setRating] = useState(3);
  const [notes, setNotes] = useState("");
  const [advice, setAdvice] = useState("");
  const [coverReason, setCoverReason] = useState("");
  const [exercises, setExercises] = useState<Exercise[] | null>(null);

  const before = painBefore ?? s?.painBefore ?? 5;
  const exList: Exercise[] =
    exercises ??
    (s?.treatmentPlan?.items.filter((i) => i.category === "Exercise Therapy").map((i) => ({ name: i.name, sets: i.sets ? String(i.sets) : "", reps: i.reps ? String(i.reps) : "" })) ?? []);

  const start = useAction(() => api.post(`/therapy-sessions/${id}/start`, { painBefore: before, coverReason: coverReason.trim() || undefined }), { refresh: ["clinical", "appointments"] });
  const complete = useAction(
    () =>
      api.post<{ package: { remainingSessions: number } | null; plan: { id: string; planNo: string; prescribedSessions: number; readyToComplete: boolean } | null }>(`/therapy-sessions/${id}/complete`, {
        painBefore: before,
        coverReason: coverReason.trim() || undefined,
        painAfter,
        progressRating: rating,
        notes: notes.trim() || undefined,
        homeAdvice: advice.trim() || undefined,
        exercises: exList
          .filter((e) => e.name.trim())
          .map((e) => ({ name: e.name.trim(), sets: e.sets ? Number(e.sets) : undefined, reps: e.reps ? Number(e.reps) : undefined })),
      }),
    {
      refresh: ["clinical", "appointments"],
      onSuccess: async (r) => {
        if (r.plan?.readyToComplete) {
          // Last prescribed session done — offer to complete the treatment right away.
          const open = await confirm(
            "All sessions done",
            `All ${r.plan.prescribedSessions} prescribed sessions of plan ${r.plan.planNo} are complete. Open the plan to record the outcome and complete the treatment?`,
            "Open plan",
          );
          if (open) {
            router.replace({ pathname: "/plan/[id]", params: { id: r.plan.id, complete: "1" } });
            return;
          }
        }
        router.back();
      },
    },
  );

  // Any physiotherapist (or Super Admin) can run a session; if it isn't theirs they must say why.
  // The server decides by comparing the signed-in user's therapist profile with the session's therapist, so we do the same:
  // a Super Admin has no therapist profile, which means they are covering and must give a reason too.
  const canAct = user?.role === "SUPER_ADMIN" || user?.role === "PHYSIOTHERAPIST";
  const myTherapistId = user ? user.therapistId : null;
  const isOwner = !!s && !!myTherapistId && myTherapistId === s.therapist.id;
  const needsReason = canAct && !isOwner && !s?.coverReason;

  // Required: the cover reason (3+ characters) when this session is taken over. Exercises are optional, but a row that has
  // a name must pass what the API checks: a name of 2+ characters and, when typed, sets / reps of at least 1.
  // A row left without a name is dropped when saving, as before.
  const inProgress = !!s && s.status === "IN_PROGRESS";
  const errors: Record<string, string | undefined> = { coverReason: needsReason ? minLen(coverReason, 3, "Reason") : undefined };
  if (inProgress) {
    for (let i = 0; i < exList.length; i++) {
      const row = exList[i];
      const name = row.name.trim();
      if (!name) continue;
      errors[`row-${i}-name`] = name.length < 2 ? "Min 2 characters" : undefined;
      errors[`row-${i}-sets`] = row.sets && Number(row.sets) < 1 ? "Min 1" : undefined;
      errors[`row-${i}-reps`] = row.reps && Number(row.reps) < 1 ? "Min 1" : undefined;
    }
  }
  const v = useValidation(errors, { ...fieldErrors(start.error), ...fieldErrors(complete.error) });

  const reasonField = needsReason ? (
    <Field label={`Reason for taking this session from ${s?.therapist.user.name ?? "the assigned physio"}`} required error={v.err("coverReason")}>
      <Input multiline value={coverReason} onChangeText={setCoverReason} onBlur={() => v.mark("coverReason")} invalid={!!v.err("coverReason")} maxLength={500} placeholder="e.g. Assigned physio is on leave / running late" />
    </Field>
  ) : null;
  // Opened without history (e.g. after a restart): physiotherapists land on My day, everyone else on the sessions list.
  const homeRoute = user && user.role === "PHYSIOTHERAPIST" ? "/" : "/sessions";
  const back = () => (router.canGoBack() ? router.back() : router.replace(homeRoute));

  // The one main action for the session's state sits in the pinned footer.
  const sessionFooter =
    canAct && s ? (
      s.status === "SCHEDULED" ? (
        <>
          <FormProblem show={v.showSummary} />
          <Button title="Start session" icon="play-circle-outline" onPress={() => v.attempt(() => start.mutate())} loading={start.isPending} />
        </>
      ) : s.status === "IN_PROGRESS" ? (
        <>
          <FormProblem show={v.showSummary} />
          <Button title="Complete session" variant="gold" icon="checkmark-done-outline" onPress={() => v.attempt(() => complete.mutate())} loading={complete.isPending} />
        </>
      ) : undefined
    ) : undefined;

  return (
    <Screen edges={["top", "bottom"]} refreshing={q.isRefetching} onRefresh={() => q.refetch()} footer={sessionFooter}>
      <TopBar title="Therapy session" onBack={back} />
      {q.isLoading ? (
        <Loading />
      ) : q.error && !q.data ? (
        <ErrorBox error={q.error} onRetry={() => q.refetch()} />
      ) : s ? (
        <>
          <Card style={{ backgroundColor: colors.navy700, borderColor: colors.navy700 }}>
            <Row style={{ justifyContent: "space-between" }}>
              <Text weight="bold" style={{ color: colors.white, fontSize: 18, flex: 1 }}>{fullName(s.patient)}</Text>
              <Badge status={s.status} />
            </Row>
            <Text style={{ color: colors.gold300 }}>
              {time(s.appointment.startAt)} · Session {s.sessionNumber ?? "–"}
              {s.treatmentPlan ? ` of ${s.treatmentPlan.prescribedSessions}` : ""}
            </Text>
            <Text style={{ color: colors.navy100, fontSize: 12 }}>{s.patient.patientCode} · {s.therapist.user.name}</Text>
          </Card>

          {s.treatmentPlan ? (
            <Card>
              <H2>{s.treatmentPlan.title}</H2>
              {s.treatmentPlan.items.map((i) => (
                <Row key={i.id} style={{ justifyContent: "space-between" }}>
                  <Text style={{ flex: 1 }}>{i.name}</Text>
                  <Muted style={{ fontSize: 12 }}>{[i.category, i.sets && `${i.sets}×${i.reps ?? ""}`].filter(Boolean).join(" · ")}</Muted>
                </Row>
              ))}
            </Card>
          ) : null}

          {s.patientPackage ? (
            <Card gold>
              <KeyValue k="Package" v={s.patientPackage.package.name} />
              <KeyValue k="Sessions left" v={`${s.patientPackage.remainingSessions}`} />
              {s.status !== "COMPLETED" ? <Muted style={{ fontSize: 12 }}>Completing this session uses 1 package session.</Muted> : null}
            </Card>
          ) : null}

          <VisitChargeCard appointmentId={s.appointment.id} />

          {s.coverReason ? (
            <Card><Muted>Taken over by {s.coveredByName ?? "another physiotherapist"} instead of {s.therapist.user.name}: {s.coverReason}</Muted></Card>
          ) : null}

          {!canAct ? (
            <Card><Muted>Only physiotherapists can start or complete a session.</Muted></Card>
          ) : s.status === "SCHEDULED" ? (
            <Card>
              <H2>Start session</H2>
              <PainScale label="VAS pain before treatment" value={before} onChange={setPainBefore} />
              {reasonField}
              <ErrorBox error={start.error} />
            </Card>
          ) : s.status === "IN_PROGRESS" ? (
            <Card style={{ gap: space.md }}>
              <H2>Complete session</H2>
              <PainScale label={`VAS pain after (was ${before})`} value={painAfter} onChange={setPainAfter} />
              <Field label={`Progress: ${rating}/5`}>
                <Row gap={space.sm}>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <Pressable key={n} onPress={() => setRating(n)} accessibilityLabel={`Progress ${n} of 5`} hitSlop={6}>
                      <Ionicons name={n <= rating ? "star" : "star-outline"} size={28} color={colors.gold500} />
                    </Pressable>
                  ))}
                </Row>
              </Field>

              <View style={{ gap: space.sm }}>
                <Caption>Exercises done</Caption>
                {exList.map((e, i) => {
                  const nameError = v.err(`row-${i}-name`);
                  const setsError = v.err(`row-${i}-sets`);
                  const repsError = v.err(`row-${i}-reps`);
                  return (
                    // Top-aligned, so a message under one box never moves the others; the remove button is centred on the box height.
                    <Row key={i} gap={space.sm} style={{ alignItems: "flex-start" }}>
                      <View style={{ flex: 1, gap: 4 }}>
                        <Input placeholder="Exercise" value={e.name} onChangeText={(t) => setExercises(exList.map((x, j) => (j === i ? { ...x, name: t } : x)))} onBlur={() => v.mark(`row-${i}-name`)} invalid={!!nameError} />
                        {nameError ? <FieldError>{nameError}</FieldError> : null}
                      </View>
                      <View style={{ width: 56, gap: 4 }}>
                        <Input placeholder="Sets" keyboardType="number-pad" value={e.sets} onChangeText={(t) => setExercises(exList.map((x, j) => (j === i ? { ...x, sets: t.replace(/\D/g, "") } : x)))} onBlur={() => v.mark(`row-${i}-sets`)} invalid={!!setsError} />
                        {setsError ? <FieldError>{setsError}</FieldError> : null}
                      </View>
                      <View style={{ width: 56, gap: 4 }}>
                        <Input placeholder="Reps" keyboardType="number-pad" value={e.reps} onChangeText={(t) => setExercises(exList.map((x, j) => (j === i ? { ...x, reps: t.replace(/\D/g, "") } : x)))} onBlur={() => v.mark(`row-${i}-reps`)} invalid={!!repsError} />
                        {repsError ? <FieldError>{repsError}</FieldError> : null}
                      </View>
                      <View style={{ minHeight: control.minHeight, justifyContent: "center" }}>
                        <Pressable onPress={() => setExercises(exList.filter((_, j) => j !== i))} accessibilityLabel="Remove exercise" hitSlop={8}>
                          <Ionicons name="close-circle" size={22} color={colors.danger} />
                        </Pressable>
                      </View>
                    </Row>
                  );
                })}
                <Button title="Add exercise" variant="ghost" small icon="add" onPress={() => setExercises([...exList, { name: "", sets: "", reps: "" }])} style={{ alignSelf: "flex-start" }} />
              </View>

              <Field label="Assessment for the day"><Input multiline value={notes} onChangeText={setNotes} placeholder="How the patient is today and how they responded" /></Field>
              <Field label="Home advice"><Input multiline value={advice} onChangeText={setAdvice} placeholder="Exercises to do at home" /></Field>
              {reasonField}
              <ErrorBox error={complete.error} />
            </Card>
          ) : (
            <Card>
              <H2>Session summary</H2>
              <KeyValue k="Pain (VAS)" v={`${s.painBefore ?? "–"} → ${s.painAfter ?? "–"}`} />
              {s.progressRating ? <KeyValue k="Progress" v={`${s.progressRating}/5`} /> : null}
              {s.notes ? (
                <View style={{ gap: 2 }}>
                  <Muted style={{ fontSize: 12 }}>Assessment for the day</Muted>
                  <Text>{s.notes}</Text>
                </View>
              ) : null}
              {s.exercises.map((e) => (
                <Muted key={e.id}>• {e.name}{e.sets ? ` ${e.sets}×${e.reps ?? ""}` : ""}</Muted>
              ))}
            </Card>
          )}
        </>
      ) : null}
    </Screen>
  );
}

/** 0–10 in two even rows (0–5 and 6–10) of big buttons; eleven in one row wrapped and left "9, 10" alone on a second line. */
function PainScale({ label, value, onChange }: { label: string; value: number; onChange: (n: number) => void }) {
  const rows = [[0, 1, 2, 3, 4, 5], [6, 7, 8, 9, 10]];
  return (
    <Field label={`${label}: ${value}/10`} hint="0 = no pain · 10 = worst pain">
      <View style={styles.scale}>
        {rows.map((row, r) => (
          <View key={r} style={styles.scaleRow}>
            {row.map((n) => {
              const on = n === value;
              const hue = n <= 3 ? colors.success : n <= 6 ? colors.warning : colors.danger;
              return (
                <Pressable key={n} onPress={() => onChange(n)} accessibilityLabel={`Pain ${n}`} style={[styles.scaleBtn, on && { backgroundColor: hue, borderColor: hue }]}>
                  <Text weight="bold" style={{ fontSize: 16, color: on ? colors.white : colors.navy700 }}>{n}</Text>
                </Pressable>
              );
            })}
            {row.length < 6 ? <View style={{ flex: 1 }} /> : null}
          </View>
        ))}
      </View>
    </Field>
  );
}

const styles = StyleSheet.create({
  scale: { gap: 6 },
  scaleRow: { flexDirection: "row", gap: 6 },
  scaleBtn: { flex: 1, height: 46, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.border, alignItems: "center", justifyContent: "center", backgroundColor: colors.white },
});
