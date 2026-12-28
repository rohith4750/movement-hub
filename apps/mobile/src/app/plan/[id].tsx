import { useQuery, useQueryClient } from "@tanstack/react-query";
import { PlanReplaceCancelled, withActivePlanCheck } from "@/lib/plan-activation";
import { qk } from "@/lib/query-keys";
import { forget, refresh, useAction } from "@/lib/refresh";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { goBack, ListRow, Sheet, StatTile } from "@/components/form";
import { PriceTable } from "@/components/price-table";
import { SessionsTable } from "@/components/sessions-table";
import { Badge, Button, Card, Chips, ErrorBox, Field, FormProblem, H2, Input, KeyValue, Loading, Muted, ProgressBar, Row, Screen, Text, TopBar } from "@/components/ui";
import { api, fieldErrors } from "@/lib/api";
import { hasRole, useAuth } from "@/lib/auth";
import { confirm } from "@/lib/confirm";
import { date, fullName, inr } from "@/lib/format";
import { useTreatmentPrices } from "@/lib/queries";
import { OUTCOME_LABEL, type PlanDetail, type TreatmentOutcome } from "@/lib/types";
import { minLen, useValidation, wholeBetween } from "@/lib/validation";
import { colors, space } from "@/theme";

type Detail = PlanDetail & {
  patient: { id: string; patientCode: string; firstName: string; lastName: string | null };
  patientPackages: { id: string; remainingSessions: number; status: string; expiryDate: string }[];
  consultation: { chiefComplaint: string | null; clinicalImpression: string | null; assessment: { painScore: number; painLocation: string | null; diagnosis?: string | null } | null } | null;
};

export default function PlanScreen() {
  const { id, complete: openComplete } = useLocalSearchParams<{ id: string; complete?: string }>();
  const qc = useQueryClient();
  const user = useAuth((s) => s.user);
  const q = useQuery({ queryKey: qk.plan(id), queryFn: () => api.get<Detail>(`/treatment-plans/${id}`), enabled: !!id });
  const prices = useTreatmentPrices();
  const priceOf = new Map((prices.data ?? []).filter((x) => x.isActive).map((x) => [x.category, Number(x.price)]));
  const p = q.data;
  // Each sheet lives in its own component (own form state and checks). Its key changes every time it is opened, so it
  // starts fresh: prefilled again, with no old error messages or half-typed text.
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelKey, setCancelKey] = useState(0);
  const [completeOpen, setCompleteOpen] = useState(false);
  const [completeKey, setCompleteKey] = useState(0);

  // Same rules as the API: the whole physio team (and the Super Admin) manages plans.
  const canManage = hasRole(user, "PHYSIOTHERAPIST", "ADMIN");
  const open = !!p && ["DRAFT", "ACTIVE"].includes(p.status);
  const canEdit = canManage && open;
  const canPrice = hasRole(user, "PHYSIOTHERAPIST", "ADMIN", "RECEPTIONIST") && open;
  const canActivate = canManage && p?.status === "DRAFT";
  const canComplete = canManage && p?.status === "ACTIVE";
  const canCancel = canManage && open;
  const canDelete = canManage && !!p && p.progress.completedSessions === 0 && p.progress.upcomingSessions === 0;

  // Activating while the patient has another active plan asks to replace it (one active plan per patient).
  const act = useAction(
    () => withActivePlanCheck((replaceActive) => api.post(`/treatment-plans/${id}/activate`, { replaceActive })),
    { refresh: ["clinical", "appointments"] },
  );
  const actError = act.error instanceof PlanReplaceCancelled ? null : act.error;

  /** Show the discharge form (it prefills itself from the plan when it mounts). */
  const openDischarge = () => {
    setCompleteKey((k) => k + 1);
    setCompleteOpen(true);
  };

  // Opened from "All sessions done" after the last session: go straight to the discharge form,
  // once, as soon as the plan has loaded (state adjusted during render — no effect needed).
  const [autoOpened, setAutoOpened] = useState(false);
  if (openComplete === "1" && !autoOpened && p?.status === "ACTIVE" && canManage) {
    setAutoOpened(true);
    openDischarge();
  }
  const remove = useAction(
    async () => {
      const nothingDone = p && p.progress.completedSessions === 0 && p.progress.upcomingSessions === 0;
      const msg = nothingDone
        ? "This removes the plan. Use it for plans created by mistake."
        : "This plan has sessions done or booked, so the server will refuse; use Cancel plan instead. Try anyway?";
      if (!(await confirm(`Delete ${p?.title ?? "plan"}?`, msg, "Delete", true))) return null;
      return api.del(`/treatment-plans/${id}`);
    },
    {
      onSuccess: (r) => {
        if (!r) return;
        forget(qc, qk.plan(id));
        void refresh(qc, "clinical");
        goBack("/treatment-plans");
      },
    },
  );

  return (
    <Screen edges={["top", "bottom"]} refreshing={q.isRefetching} onRefresh={() => q.refetch()}>
      <TopBar title="Treatment plan" onBack={() => goBack("/treatment-plans")} />
      {q.isLoading ? (
        <Loading />
      ) : q.error && !q.data ? (
        <ErrorBox error={q.error} onRetry={() => q.refetch()} />
      ) : p ? (
        <>
          <Card>
            <Row style={{ justifyContent: "space-between" }}>
              <Text weight="bold" style={{ fontSize: 18, color: colors.navy700, flex: 1 }}>{p.title}</Text>
              <Badge status={p.status} />
            </Row>
            <Pressable onPress={() => router.push({ pathname: "/patient/[id]", params: { id: p.patient.id } })} accessibilityRole="link">
              <Text weight="semibold" style={{ color: colors.gold700 }}>{fullName(p.patient)} · {p.patient.patientCode}</Text>
            </Pressable>
            <Muted style={{ fontSize: 12 }}>{p.planNo} · with {p.therapist.user.name}</Muted>
            <View style={{ marginTop: space.sm, gap: 6 }}>
              <Row style={{ justifyContent: "space-between" }}>
                <Muted>Progress</Muted>
                <Text weight="bold" style={{ color: colors.gold700 }}>{p.progress.percent}%</Text>
              </Row>
              <ProgressBar percent={p.progress.percent} />
            </View>
          </Card>

          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
            {/* Plans run in days: a day is done when its session is recorded. */}
            <StatTile label="Days done" value={`${p.progress.completedSessions}/${p.prescribedSessions}`} />
            <StatTile label="Days left" value={p.progress.remaining} />
          </View>

          {canComplete && p.progress.readyToComplete ? (
            <Card gold>
              <Text weight="semibold" style={{ color: colors.navy900 }}>All {p.prescribedSessions} days are done</Text>
              <Muted>Record the outcome and complete the treatment.</Muted>
              <Button title="Complete treatment" variant="gold" icon="checkmark-done-outline" onPress={openDischarge} />
            </Card>
          ) : null}

          {p.status === "COMPLETED" && p.outcome ? (
            <Card>
              <H2>Discharge summary</H2>
              <KeyValue k="Outcome" v={OUTCOME_LABEL[p.outcome]} />
              {p.completedAt ? <KeyValue k="Completed" v={date(p.completedAt)} /> : null}
              {p.finalPainScore != null ? (
                <KeyValue k="Pain" v={`${p.consultation?.assessment && p.consultation.assessment.painScore != null ? `${p.consultation.assessment.painScore}/10 → ` : ""}${p.finalPainScore}/10`} />
              ) : null}
              {p.dischargeSummary ? (
                <View style={{ marginTop: space.xs }}>
                  <Muted>Summary</Muted>
                  <Text>{p.dischargeSummary}</Text>
                </View>
              ) : null}
              {p.homeProgram ? (
                <View style={{ marginTop: space.xs }}>
                  <Muted>Home program</Muted>
                  <Text>{p.homeProgram}</Text>
                </View>
              ) : null}
            </Card>
          ) : null}

          {/* A draft plan's next step stays up here; the other actions come after the plan's content. */}
          {canActivate ? (
            <View style={{ gap: space.sm }}>
              <ErrorBox error={actError} />
              <Button title="Activate plan" icon="play-circle-outline" onPress={() => act.mutate()} loading={act.isPending} />
            </View>
          ) : null}

          <Card>
            <H2>Clinical summary</H2>
            {p.consultation ? <KeyValue k="Complaint" v={p.consultation.chiefComplaint || "—"} /> : null}
            {p.consultation?.assessment && p.consultation.assessment.painScore != null ? <KeyValue k="Initial pain" v={`${p.consultation.assessment.painScore}/10${p.consultation.assessment.painLocation ? ` (${p.consultation.assessment.painLocation})` : ""}`} /> : null}
            {p.consultation?.assessment?.diagnosis &&
            p.consultation.assessment.diagnosis.trim().toLowerCase() !== (p.diagnosis ?? "").trim().toLowerCase() ? (
              <KeyValue k="Assessment diagnosis" v={p.consultation.assessment.diagnosis} />
            ) : null}
            <KeyValue k="Diagnosis" v={p.diagnosis ?? "—"} />
            {p.goals ? (
              <View style={{ marginTop: space.xs }}>
                <Muted>Goals</Muted>
                <Text>{p.goals}</Text>
              </View>
            ) : null}
            {p.instructions ? (
              <View style={{ marginTop: space.xs }}>
                <Muted>Instructions</Muted>
                <Text>{p.instructions}</Text>
              </View>
            ) : null}
          </Card>

          <Card style={{ gap: space.sm }}>
            <Row style={{ justifyContent: "space-between" }}>
              <H2>Treatments &amp; prices</H2>
              {canPrice && p.items.length ? (
                <Button title={p.items.some((i) => i.price != null) ? "Edit prices" : "Declare prices"} variant="ghost" small icon="pricetags-outline" onPress={() => router.push({ pathname: "/plan/prices/[id]", params: { id: p.id } })} />
              ) : null}
            </Row>
            {p.items.length === 0 ? (
              <Muted>No treatments added.</Muted>
            ) : (
              <>
                <PriceTable items={p.items} />
                {p.items.some((i) => i.sets || i.reps || (i.price == null && priceOf.has(i.category))) ? (
                  <View style={{ gap: 4, paddingTop: space.xs, borderTopWidth: 1, borderTopColor: colors.navy50 }}>
                    {p.items.map((i) => {
                      const extra = [i.sets && `${i.sets} sets`, i.reps && `${i.reps} reps`, i.price == null && priceOf.has(i.category) ? `Std ${inr(priceOf.get(i.category))}` : null].filter(Boolean).join(" · ");
                      return extra ? (
                        <Row key={i.id} style={{ justifyContent: "space-between" }}>
                          <Muted style={{ fontSize: 12, flex: 1 }}>{i.name}</Muted>
                          <Muted style={{ fontSize: 12 }}>{extra}</Muted>
                        </Row>
                      ) : null;
                    })}
                  </View>
                ) : null}
              </>
            )}
          </Card>

          <ListRow icon="trending-up-outline" title="Patient Records" subtitle="Notes, diagnosis, day-by-day progress" onPress={() => router.push({ pathname: "/progress/[id]", params: { id: p.patient.id } })} />

          <Card>
            <H2>Sessions</H2>
            {p.visits ? (
              <SessionsTable visits={p.visits} />
            ) : p.therapySessions.length === 0 ? (
              <Muted>No sessions booked yet.</Muted>
            ) : (
              p.therapySessions.map((s) => (
                <Row key={s.id} style={{ justifyContent: "space-between", paddingVertical: 6 }}>
                  <View>
                    <Text weight="semibold">Session #{s.sessionNumber ?? "–"}</Text>
                    <Muted style={{ fontSize: 12 }}>{s.completedAt ? date(s.completedAt) : "Not done yet"}</Muted>
                  </View>
                  <View style={{ alignItems: "flex-end", gap: 2 }}>
                    <Badge status={s.status} />
                    {s.painBefore !== null && s.painAfter !== null ? <Muted style={{ fontSize: 12 }}>Pain {s.painBefore} → {s.painAfter}</Muted> : null}
                  </View>
                </Row>
              ))
            )}
          </Card>

          {canEdit || canComplete || canCancel || canDelete ? (
            <View style={{ gap: space.sm }}>
              <ErrorBox error={remove.error} />
              {canEdit ? <Button title="Edit plan" variant="ghost" icon="create-outline" onPress={() => router.push({ pathname: "/plan/edit/[id]", params: { id: p.id } })} /> : null}
              {/* When every day is done the gold card above already offers it. */}
              {canComplete && !p.progress.readyToComplete ? <Button title="Complete treatment" variant="gold" icon="checkmark-done-outline" onPress={openDischarge} /> : null}
              {canDelete ? (
                <Button title="Delete plan" variant="danger" icon="trash-outline" onPress={() => remove.mutate()} loading={remove.isPending} />
              ) : canCancel ? (
                <Button title="Cancel plan" variant="danger" icon="close-circle-outline" onPress={() => { setCancelKey((k) => k + 1); setCancelOpen(true); }} />
              ) : null}
            </View>
          ) : null}

          <CompleteSheet key={`complete-${completeKey}`} open={completeOpen} onClose={() => setCompleteOpen(false)} planId={p.id} plan={p} />
          <CancelPlanSheet key={`cancel-${cancelKey}`} open={cancelOpen} onClose={() => setCancelOpen(false)} planId={p.id} />
        </>
      ) : null}
    </Screen>
  );
}

/* ───────────────────────── Complete treatment sheet ───────────────────────── */

/**
 * The discharge form. It prefills from the plan when it mounts (the screen gives it a new key every time it opens, so
 * it always starts fresh). The outcome always has a choice, so the only check is the final pain score.
 */
function CompleteSheet({ open, onClose, planId, plan }: { open: boolean; onClose: () => void; planId: string; plan: Detail }) {
  const booked = plan.progress.bookedVisits ?? 0;
  const [outcome, setOutcome] = useState<TreatmentOutcome>(plan.progress.completedSessions < plan.prescribedSessions ? "PARTIALLY_MET" : "GOALS_MET");
  const [finalPain, setFinalPain] = useState(plan.progress.latestPain != null ? String(plan.progress.latestPain) : "");
  const [summary, setSummary] = useState("");
  const [homeProgram, setHomeProgram] = useState("");

  const complete = useAction(
    () =>
      api.post(`/treatment-plans/${planId}/complete`, {
        outcome,
        finalPainScore: finalPain === "" ? undefined : Number(finalPain),
        dischargeSummary: summary.trim() || undefined,
        homeProgram: homeProgram.trim() || undefined,
        cancelUpcoming: booked > 0,
      }),
    { refresh: ["clinical", "appointments"], onSuccess: onClose },
  );

  // The API takes a whole number from 0 to 10 and texts of up to 4000 characters (the boxes already stop at 4000).
  const errors = { finalPainScore: finalPain === "" ? undefined : wholeBetween(finalPain, 0, 10, "Pain score") };
  const v = useValidation(errors, fieldErrors(complete.error));

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Complete treatment"
      footer={
        <View style={{ gap: space.sm }}>
          <FormProblem show={v.showSummary} />
          <Button
            title={booked > 0 ? `Cancel ${booked} visit${booked === 1 ? "" : "s"} & complete` : "Complete treatment"}
            variant="gold"
            icon="checkmark-done-outline"
            onPress={() => v.attempt(() => complete.mutate())}
            loading={complete.isPending}
          />
        </View>
      }
    >
      <Muted>
        {plan.progress.completedSessions} of {plan.prescribedSessions} days done.
        {plan.progress.completedSessions < plan.prescribedSessions ? " The plan will close early." : ""} It can&apos;t be edited afterwards.
      </Muted>
      {booked > 0 ? (
        <Card style={{ backgroundColor: colors.dangerBg }}>
          <Text weight="semibold" style={{ color: colors.danger }}>
            {booked} visit{booked === 1 ? " is" : "s are"} still booked under this plan. Completing will cancel {booked === 1 ? "it" : "them"} and notify the patient.
          </Text>
        </Card>
      ) : null}
      <Field label="Outcome" required>
        <Chips options={(Object.keys(OUTCOME_LABEL) as TreatmentOutcome[]).map((o) => ({ value: o, label: OUTCOME_LABEL[o] }))} value={outcome} onChange={setOutcome} />
      </Field>
      <Field label="Final pain score (0–10)" error={v.err("finalPainScore")}>
        <Input
          value={finalPain}
          onChangeText={(t) => setFinalPain(t.replace(/\D/g, "").slice(0, 2))}
          onBlur={() => v.mark("finalPainScore")}
          invalid={!!v.err("finalPainScore")}
          keyboardType="number-pad"
          placeholder="e.g. 2"
        />
      </Field>
      <Field label="Discharge summary">
        <Input value={summary} onChangeText={setSummary} multiline maxLength={4000} placeholder="Progress made, current function, reason for discharge" />
      </Field>
      <Field label="Home exercise program">
        <Input value={homeProgram} onChangeText={setHomeProgram} multiline maxLength={4000} placeholder="Exercises and advice to continue at home" />
      </Field>
      <ErrorBox error={complete.error} />
    </Sheet>
  );
}

/* ───────────────────────── Cancel plan sheet ───────────────────────── */

/** Cancel a plan: the reason is required, at least 2 characters like the API. Fresh each time it opens (new key). */
function CancelPlanSheet({ open, onClose, planId }: { open: boolean; onClose: () => void; planId: string }) {
  const [reason, setReason] = useState("");
  const cancel = useAction(() => api.post(`/treatment-plans/${planId}/cancel`, { reason: reason.trim() }), {
    refresh: ["clinical", "appointments"],
    onSuccess: onClose,
  });
  const errors = { reason: minLen(reason, 2, "Reason") };
  const v = useValidation(errors, fieldErrors(cancel.error));

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Cancel treatment plan?"
      footer={
        <View style={{ gap: space.sm }}>
          <FormProblem show={v.showSummary} />
          <Button title="Cancel plan" variant="danger" icon="close-circle-outline" onPress={() => v.attempt(() => cancel.mutate())} loading={cancel.isPending} />
        </View>
      }
    >
      <Muted>The plan stops and can&apos;t be used for new bookings. Cancel any upcoming appointments for it first.</Muted>
      <Field label="Reason" required error={v.err("reason")}>
        <Input value={reason} onChangeText={setReason} onBlur={() => v.mark("reason")} invalid={!!v.err("reason")} multiline maxLength={300} placeholder="e.g. Patient moved to another city" />
      </Field>
      <ErrorBox error={cancel.error} />
    </Sheet>
  );
}
