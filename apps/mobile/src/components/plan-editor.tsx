/**
 * Create or edit a treatment plan (title, diagnosis, goals, numbers, instructions, treating physio,
 * prescribed treatments). Editing syncs treatments: removed → deleted, changed → updated, new → added.
 */
import { useState } from "react";
import { Switch, View } from "react-native";
import { emptyItem, emptyPlan, planBody, planProblems, PlanFields, PlanItemsEditor, toApiItems, type PlanDraft, type PlanItemDraft } from "@/components/clinical-plan-form";
import { SelectField } from "@/components/form";
import { Button, Card, ErrorBox, FieldError, FormProblem, Muted, Row, Text } from "@/components/ui";
import { api, fieldErrors } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { PlanReplaceCancelled, withActivePlanCheck } from "@/lib/plan-activation";
import { useTherapists } from "@/lib/queries";
import { useAction } from "@/lib/refresh";
import type { TreatmentPlan } from "@/lib/types";
import { choose, useValidation } from "@/lib/validation";
import { colors, space } from "@/theme";

export function PlanEditor({ plan, patientId, onSaved }: { plan?: TreatmentPlan; patientId?: string; onSaved: (planId: string) => void }) {
  const user = useAuth((s) => s.user);
  const editing = !!plan;
  const therapists = useTherapists();

  const [draft, setDraft] = useState<PlanDraft>(() =>
    plan
      ? {
          title: plan.title,
          diagnosis: plan.diagnosis ?? "",
          goals: plan.goals ?? "",
          sessions: String(plan.prescribedSessions),
          perWeek: String(plan.frequencyPerWeek),
          instructions: plan.instructions ?? "",
        }
      : emptyPlan(),
  );
  const [items, setItems] = useState<PlanItemDraft[]>(() =>
    plan?.items.length
      ? plan.items.map((i) => ({ id: i.id, category: i.category, name: i.name, sets: i.sets?.toString() ?? "", reps: i.reps?.toString() ?? "" }))
      : [emptyItem()],
  );
  const [therapistId, setTherapistId] = useState(plan?.therapist.id ?? user?.therapistId ?? "");
  const [activate, setActivate] = useState(true);

  const save = useAction(
    async () => {
      const body = planBody(draft, items);
      if (!editing) {
        // Starting it now while the patient has another active plan asks to replace that one.
        const created = activate
          ? await withActivePlanCheck((replaceActive) => api.post<{ id: string }>("/treatment-plans", { ...body, patientId, therapistId, activate, replaceActive }))
          : await api.post<{ id: string }>("/treatment-plans", { ...body, patientId, therapistId, activate });
        return created.id;
      }
      const { items: _ignored, ...fields } = body;
      await api.patch(`/treatment-plans/${plan.id}`, { ...fields, therapistId });
      // Sync treatments with the editor rows.
      const rows = items.filter((i) => i.name.trim());
      const apiRows = toApiItems(rows);
      const kept = new Set(rows.filter((r) => r.id).map((r) => r.id));
      for (const old of plan.items) if (!kept.has(old.id)) await api.del(`/treatment-plans/${plan.id}/items/${old.id}`);
      for (const [n, r] of rows.entries()) {
        if (r.id) await api.patch(`/treatment-plans/${plan.id}/items/${r.id}`, apiRows[n]);
        else await api.post(`/treatment-plans/${plan.id}/items`, apiRows[n]);
      }
      return plan.id;
    },
    { refresh: ["clinical"], onSuccess: (id) => onSaved(id) },
  );

  // Nothing about the plan itself is required. Only who it is for (the patient, the physiotherapist) has to be known;
  // a physiotherapist is never asked, because the plan is theirs. The rest is range and name checks (see planProblems).
  const isPhysio = !!user && user.role === "PHYSIOTHERAPIST";
  const errors = {
    patientId: editing ? undefined : choose(patientId, "the patient"),
    therapistId: choose(therapistId, "the treating physiotherapist"),
    ...planProblems(draft, items),
  };
  const v = useValidation(errors, fieldErrors(save.error));
  // The patient is picked on the screen above this form, and a physiotherapist has no picker here, so their messages stand alone.
  const patientError = v.err("patientId");
  const therapistError = v.err("therapistId");

  return (
    <View style={{ gap: space.md }}>
      {patientError ? <FieldError>{patientError}</FieldError> : null}
      {isPhysio && therapistError ? <FieldError>{therapistError}</FieldError> : null}
      <Card style={{ gap: space.md }}>
        <PlanFields plan={draft} onChange={setDraft} showExtras v={v} />
        {!isPhysio ? (
          <SelectField
            label="Treating physiotherapist"
            required
            error={therapistError}
            value={therapistId}
            onChange={setTherapistId}
            placeholder={therapists.isLoading ? "Loading…" : "Select"}
            options={(therapists.data ?? []).map((t) => ({ value: t.id, label: t.user.name }))}
          />
        ) : null}
      </Card>
      <Card>
        <PlanItemsEditor items={items} onChange={setItems} v={v} />
      </Card>
      {!editing ? (
        <Card>
          <Row style={{ justifyContent: "space-between" }}>
            <View style={{ flex: 1 }}>
              <Text weight="semibold">Start the plan now</Text>
              <Muted style={{ fontSize: 12 }}>Off = save as a draft and activate later.</Muted>
            </View>
            <Switch value={activate} onValueChange={setActivate} trackColor={{ true: colors.gold500, false: colors.navy100 }} thumbColor={colors.white} />
          </Row>
        </Card>
      ) : null}
      <ErrorBox error={save.error instanceof PlanReplaceCancelled ? null : save.error} />
      <FormProblem show={v.showSummary} />
      <Button title={editing ? "Save changes" : activate ? "Create & activate plan" : "Save draft plan"} icon="checkmark-circle-outline" onPress={() => v.attempt(() => save.mutate())} loading={save.isPending} />
    </View>
  );
}
