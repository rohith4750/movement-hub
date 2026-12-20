import { useQuery } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useRef, useState } from "react";
import { View } from "react-native";
import { goBack, RequireRole, SectionTitle } from "@/components/form";
import { DiagnosisField, itemBody, planFields, TreatmentPicker, treatmentProblems, type TreatmentPick } from "@/components/treatment-picker";
import { Badge, Button, Card, ErrorBox, FormProblem, KeyValue, Loading, Muted, Row, Screen, Text, TopBar } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { dateTime, fullName, label, time } from "@/lib/format";
import { PlanReplaceCancelled, withActivePlanCheck } from "@/lib/plan-activation";
import { useAppointment, useConsultation } from "@/lib/queries";
import { qk } from "@/lib/query-keys";
import { useAction } from "@/lib/refresh";
import type { Appointment, Consultation, PlanDetail } from "@/lib/types";
import { useValidation } from "@/lib/validation";
import { colors, space } from "@/theme";

export default function NewConsultation() {
  // POST /consultations is physiotherapist-only (Super Admin passes too).
  return (
    <RequireRole roles={["PHYSIOTHERAPIST"]} title="Consultation">
      <ConsultationLoader />
    </RequireRole>
  );
}

function ConsultationLoader() {
  const { appointmentId } = useLocalSearchParams<{ appointmentId?: string }>();
  const id = typeof appointmentId === "string" ? appointmentId : "";
  const q = useAppointment(id || undefined);
  // A saved draft is reopened with everything filled in.
  const existing = useConsultation(q.data?.consultation?.id);
  if (!id) {
    return (
      <Screen edges={["top", "bottom"]}>
        <TopBar title="Consultation" onBack={() => goBack("/appointments")} />
        <ErrorBox error="Open the consultation from an appointment." />
      </Screen>
    );
  }
  const waiting = !q.data || (!!q.data.consultation && !existing.data);
  if (waiting) {
    const err = q.error ?? existing.error;
    return (
      <Screen edges={["top", "bottom"]}>
        <TopBar title="Consultation" onBack={() => goBack("/appointments")} />
        {err ? <ErrorBox error={err} onRetry={() => (q.error ? q.refetch() : existing.refetch())} /> : <Loading />}
      </Screen>
    );
  }
  // Keyed so a different draft never reuses stale form state.
  return <ConsultationForm key={existing.data?.id ?? "new"} appt={q.data!} draft={existing.data ?? null} />;
}

const str = (v: string | null | undefined) => v ?? "";

/**
 * The consultation: the diagnosis, then the treatment (which therapies, for how many days). Finishing saves the
 * diagnosis, creates the plan already active and closes the visit, then opens the price declaration (payment).
 */
function ConsultationForm({ appt, draft }: { appt: Appointment; draft: Consultation | null }) {
  const user = useAuth((s) => s.user);
  const mine = user?.role === "SUPER_ADMIN" || user?.therapistId === appt.therapist.id;
  const isConsult = appt.type === "INITIAL_CONSULTATION" || appt.type === "FOLLOW_UP_CONSULTATION";
  const closed = ["CANCELLED", "NO_SHOW", "RESCHEDULED"].includes(appt.status);
  const da = draft?.assessment;

  const [diagnosis, setDiagnosis] = useState(str(da?.diagnosis));
  const [savedAt, setSavedAt] = useState<string | null>(draft?.status === "DRAFT" ? draft.updatedAt : null);
  // The chosen treatments, in the order picked, with the days typed for each.
  const [total, setTotal] = useState("");
  const [picked, setPicked] = useState<TreatmentPick[]>([]);
  // The plan this consultation already made (reopened from Patient Records): its treatments are shown, and saving
  // never creates a second plan. Also remembers a plan made here, so pressing Save again after an error can't either.
  const existingPlanId = draft && draft.treatmentPlan ? draft.treatmentPlan.id : null;
  const createdPlanId = useRef<string | null>(existingPlanId);
  const savedPlan = useQuery({ queryKey: qk.plan(existingPlanId ?? ""), queryFn: () => api.get<PlanDetail>(`/treatment-plans/${existingPlanId}`), enabled: !!existingPlanId });


  /** Save the diagnosis (create or update). Returns the consultation id. */
  const persist = async (asDraft: boolean) => {
    const current = await api.get<Appointment>(`/appointments/${appt.id}`);
    let consultationId = current.consultation?.id;
    // Pain is sent only when an older consultation already has one (the screen records only the diagnosis).
    const assessment = { ...(da && da.painScore != null ? { painScore: da.painScore } : {}), diagnosis: diagnosis.trim() || undefined };
    if (consultationId) {
      await api.patch(`/consultations/${consultationId}`, { finalize: !asDraft });
      await api.put(`/consultations/${consultationId}/assessment`, assessment);
    } else {
      consultationId = (await api.post<{ id: string }>("/consultations", { appointmentId: appt.id, assessment, draft: asDraft })).id;
    }
    return { consultationId, current };
  };

  const saveDraft = useAction(() => persist(true), {
    refresh: ["clinical"],
    onSuccess: () => setSavedAt(new Date().toISOString()),
  });

  const save = useAction(
    async () => {
      const { consultationId, current } = await persist(false);

      // The treatment plan, owned by this appointment's physio and created already active. Its length is the longest
      // therapy's days. If the patient already has an active plan, ask before replacing it.
      let planId = createdPlanId.current;
      if (!planId) {
        const p = await withActivePlanCheck((replaceActive) =>
          api.post<{ id: string }>("/treatment-plans", {
            ...planFields(diagnosis, total),
            items: picked.map(itemBody),
            patientId: current.patient.id,
            consultationId,
            therapistId: current.therapist.id,
            activate: true,
            replaceActive,
          }),
        );
        planId = createdPlanId.current = p.id;
      }

      // Close the visit.
      if (current.status !== "COMPLETED") await api.patch(`/appointments/${appt.id}/complete`);
      return { planId };
    },
    {
      refresh: ["clinical", "appointments"],
      confirm: () =>
        existingPlanId
          ? { title: "Save diagnosis?", message: "Saves the diagnosis. The treatment plan stays as it is. Next: the price for each session.", ok: "Save" }
          : createdPlanId.current ? null : { title: "Save diagnosis and treatment?", message: `Creates the ${total ? `${total}-day ` : ""}treatment plan and completes this visit. Next: the price for each session.`, ok: "Save" },
      // Next: the price declaration (payment). Saving it goes back to the appointment.
      onSuccess: ({ planId }) => router.replace({ pathname: "/plan/prices/[id]", params: { id: planId } }),
    },
  );
  const saveError = save.error instanceof PlanReplaceCancelled ? null : save.error;

  // With a saved plan only the diagnosis is checked here; its treatments are changed with Edit plan.
  const problems = treatmentProblems(diagnosis, total, picked);
  const v = useValidation(existingPlanId ? { diagnosis: problems.diagnosis } : problems);

  const problem = !mine
    ? `This consultation belongs to ${appt.therapist.user.name}.`
    : !isConsult
      ? "This appointment is not a consultation."
      : closed
        ? `This appointment is ${label(appt.status).toLowerCase()}.`
        : null;

  return (
    <Screen
      edges={["top", "bottom"]}
      footer={
        <View style={{ gap: space.sm }}>
          <FormProblem show={v.showSummary} />
          <Row gap={space.md}>
            {!closed && mine && isConsult ? (
              <Button title="Save draft" variant="ghost" icon="document-outline" onPress={() => saveDraft.mutate()} disabled={save.isPending} loading={saveDraft.isPending} style={{ flex: 1 }} />
            ) : null}
            <Button title={existingPlanId ? "Save · Payment" : "Next: Payment"} icon="arrow-forward" onPress={() => v.attempt(() => save.mutate())} disabled={!!problem || saveDraft.isPending} loading={save.isPending} style={{ flex: 1.5 }} />
          </Row>
        </View>
      }
    >
      <TopBar title="Consultation" onBack={() => goBack({ pathname: "/appointment/[id]", params: { id: appt.id } })} />
      <Card style={{ backgroundColor: colors.navy700, borderColor: colors.navy700 }}>
        <Text weight="bold" style={{ color: colors.white, fontSize: 18 }}>{fullName(appt.patient)}</Text>
        <Text style={{ color: colors.gold300 }}>{appt.patient.patientCode} · {label(appt.type)} · {time(appt.startAt)}</Text>
        <Text style={{ color: colors.navy100, fontSize: 12 }}>{appt.appointmentNo} · {appt.therapist.user.name}</Text>
      </Card>

      {savedAt ? (
        <Row gap={6}>
          <Badge status="DRAFT" text="Draft" />
          <Muted style={{ fontSize: 12 }}>Saved {dateTime(savedAt)}. Finish it to complete the visit.</Muted>
        </Row>
      ) : null}

      <Card style={{ gap: space.md }}>
        <SectionTitle>1. Diagnosis</SectionTitle>
        <DiagnosisField value={diagnosis} onChange={setDiagnosis} v={v} />
      </Card>

      <Card style={{ gap: space.md }}>
        <SectionTitle>2. Treatment</SectionTitle>
        {existingPlanId ? (
          <SavedTreatments planId={existingPlanId} q={savedPlan} />
        ) : (
          <TreatmentPicker total={total} onTotal={setTotal} picked={picked} onChange={setPicked} v={v} />
        )}
      </Card>

      <ErrorBox error={saveError ?? saveDraft.error} />
      {save.error instanceof PlanReplaceCancelled ? <Muted style={{ fontSize: 12, color: colors.warning }}>Kept the current plan. Nothing was replaced.</Muted> : null}
      {problem ? <Muted style={{ fontSize: 12, color: colors.warning }}>{problem}</Muted> : null}
      {existingPlanId ? null : <Muted style={{ fontSize: 12, textAlign: "center" }}>A draft keeps the diagnosis; the treatments stay on this screen until you finish.</Muted>}
    </Screen>
  );
}

/** The treatments of the plan this consultation made, with each one's days, and a way to change them. */
function SavedTreatments({ planId, q }: { planId: string; q: { data?: PlanDetail; isLoading: boolean; error: unknown; refetch: () => unknown } }) {
  if (q.isLoading) return <Loading />;
  if (q.error && !q.data) return <ErrorBox error={q.error} onRetry={() => q.refetch()} />;
  const plan = q.data;
  if (!plan) return null;
  return (
    <View style={{ gap: space.xs }}>
      <Muted style={{ fontSize: 12 }}>{plan.title} · {plan.prescribedSessions} days</Muted>
      {plan.items.length === 0 ? <Muted>No treatments on this plan.</Muted> : null}
      {plan.items.map((i) => (
        <KeyValue key={i.id} k={i.name} v={i.days ? `${i.days} days` : "All days"} />
      ))}
      <Row gap={space.sm} style={{ marginTop: space.xs }}>
        <Button title="Open plan" variant="ghost" small icon="clipboard-outline" onPress={() => router.push({ pathname: "/plan/[id]", params: { id: planId } })} style={{ flex: 1 }} />
        <Button title="Edit treatments" variant="ghost" small icon="create-outline" onPress={() => router.push({ pathname: "/plan/edit/[id]", params: { id: planId } })} style={{ flex: 1 }} />
      </Row>
    </View>
  );
}
