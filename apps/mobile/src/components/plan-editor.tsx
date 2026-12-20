/**
 * Create or edit a treatment plan the clinic's way: Diagnosis, then the treatments with the number of days each (and,
 * for an admin, the treating physio). Editing syncs treatments: removed → deleted, kept → days updated, new → added.
 * Prices come after, on the price declaration.
 */
import { useState } from "react";
import { Switch, View } from "react-native";
import { SelectField } from "@/components/form";
import { DiagnosisField, itemBody, planFields, picksFromItems, TreatmentPicker, treatmentProblems, type TreatmentPick } from "@/components/treatment-picker";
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

  const [diagnosis, setDiagnosis] = useState(plan?.diagnosis ?? "");
  const [total, setTotal] = useState(plan ? String(plan.prescribedSessions) : "");
  const [picked, setPicked] = useState<TreatmentPick[]>(() => (plan ? picksFromItems(plan.items).map((p) => (p.days ? p : { ...p, days: String(plan.prescribedSessions) })) : []));
  const [therapistId, setTherapistId] = useState(plan?.therapist.id ?? user?.therapistId ?? "");
  const [activate, setActivate] = useState(true);

  const save = useAction(
    async () => {
      const fields = planFields(diagnosis, total);
      if (!editing) {
        const body = { ...fields, items: picked.map(itemBody), patientId, therapistId, activate };
        // Starting it now while the patient has another active plan asks to replace that one.
        const created = activate
          ? await withActivePlanCheck((replaceActive) => api.post<{ id: string }>("/treatment-plans", { ...body, replaceActive }))
          : await api.post<{ id: string }>("/treatment-plans", body);
        return created.id;
      }
      await api.patch(`/treatment-plans/${plan.id}`, { ...fields, therapistId });
      // Sync treatments with what's ticked.
      const kept = new Set(picked.filter((p) => p.id).map((p) => p.id));
      for (const old of plan.items) if (!kept.has(old.id)) await api.del(`/treatment-plans/${plan.id}/items/${old.id}`);
      for (const [n, p] of picked.entries()) {
        if (p.id) await api.patch(`/treatment-plans/${plan.id}/items/${p.id}`, { days: Number(p.days), sortOrder: n });
        else await api.post(`/treatment-plans/${plan.id}/items`, itemBody(p, n));
      }
      return plan.id;
    },
    {
      refresh: ["clinical"],
      confirm: () => (editing ? { title: "Save changes to the plan?", message: `${total ? `${total} days` : "Plan"}${diagnosis.trim() ? ` · ${diagnosis.trim()}` : ""}`, ok: "Save" } : { title: "Create treatment plan?", message: `${total ? `${total} days` : "New plan"}${diagnosis.trim() ? ` · ${diagnosis.trim()}` : ""}`, ok: "Create" }),
      onSuccess: (id) => onSaved(id),
    },
  );

  // A physiotherapist is never asked who treats: the plan is theirs.
  const isPhysio = !!user && user.role === "PHYSIOTHERAPIST";
  const errors = {
    patientId: editing ? undefined : choose(patientId, "the patient"),
    therapistId: choose(therapistId, "the treating physiotherapist"),
    ...treatmentProblems(diagnosis, total, picked),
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
        <DiagnosisField value={diagnosis} onChange={setDiagnosis} v={v} />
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
        <TreatmentPicker total={total} onTotal={setTotal} picked={picked} onChange={setPicked} v={v} />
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
      <Button title={editing ? "Save changes" : "Next: Payment"} icon={editing ? "checkmark-circle-outline" : "arrow-forward"} onPress={() => v.attempt(() => save.mutate())} loading={save.isPending} />
    </View>
  );
}
