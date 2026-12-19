/**
 * The clinic's way of writing a treatment plan, used everywhere a plan is written (consultation, Create treatment
 * plan, edit plan, new plan while booking): a Diagnosis, then the treatments ticked from the price list with the number
 * of days each. Prices and discounts come after, on the price declaration (payment).
 */
import Ionicons from "@expo/vector-icons/Ionicons";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { PLAN_CATEGORIES } from "@/components/clinical-plan-form";
import { SelectField } from "@/components/form";
import { Button, ErrorBox, Field, FormProblem, Input, Loading, Row, Text } from "@/components/ui";
import { api, fieldErrors } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { PlanReplaceCancelled, withActivePlanCheck } from "@/lib/plan-activation";
import { useTherapists, useTreatmentPrices } from "@/lib/queries";
import { useAction } from "@/lib/refresh";
import type { PlanItem } from "@/lib/types";
import { choose, useValidation, wholeBetween } from "@/lib/validation";
import { colors, space } from "@/theme";

/** One chosen treatment. `id` is set for a treatment already on a saved plan. */
export interface TreatmentPick {
  id?: string;
  name: string;
  category: string;
  days: string;
}

/** Most visits a plan can have (the API's limit). */
const MAX_DAYS = 200;

/** The picks of a saved plan, for editing it. */
export const picksFromItems = (items: PlanItem[]): TreatmentPick[] => items.map((i) => ({ id: i.id, name: i.name, category: i.category, days: i.days ? String(i.days) : "" }));

/** Checks, keyed for useValidation: a diagnosis, at least one treatment, and days 1–200 for each. */
export function treatmentProblems(diagnosis: string, picked: TreatmentPick[]): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = {
    diagnosis: diagnosis.trim() ? undefined : "Diagnosis is required",
    treatments: picked.length ? undefined : "Choose at least one treatment",
  };
  for (const p of picked) out[`days-${p.name}`] = wholeBetween(p.days, 1, MAX_DAYS, "Days");
  return out;
}

/** The plan's fields from the diagnosis and treatments: it runs as long as the longest treatment. */
export function planFields(diagnosis: string, picked: TreatmentPick[]) {
  const longest = Math.min(MAX_DAYS, Math.max(1, ...picked.map((p) => Number(p.days) || 1)));
  return { diagnosis: diagnosis.trim() || undefined, prescribedSessions: longest, frequencyPerWeek: Math.min(6, longest) };
}

/** A pick as the API's plan item. */
export const itemBody = (p: TreatmentPick, n: number) => ({ category: p.category, name: p.name, days: Number(p.days), sortOrder: n });

export function DiagnosisField({ value, onChange, v }: { value: string; onChange: (t: string) => void; v: { err: (k: string) => string | undefined; mark: (k: string) => void } }) {
  return (
    <Field label="Diagnosis" required error={v.err("diagnosis")}>
      <Input multiline value={value} onChangeText={onChange} onBlur={() => v.mark("diagnosis")} invalid={!!v.err("diagnosis")} maxLength={1000} placeholder="e.g. Lumbar disc prolapse L4–L5" />
    </Field>
  );
}

/** Tick treatments from the clinic's price list, then type the days for each. */
export function TreatmentPicker({ picked, onChange, v }: { picked: TreatmentPick[]; onChange: (p: TreatmentPick[]) => void; v: { err: (k: string) => string | undefined; mark: (k: string) => void } }) {
  const prices = useTreatmentPrices();
  const listed = (prices.data ?? []).filter((x) => x.isActive).map((x) => x.category);
  const categories = listed.length ? listed : PLAN_CATEGORIES;
  const isOn = (cat: string) => picked.some((p) => p.name === cat);
  const toggle = (cat: string) => onChange(isOn(cat) ? picked.filter((p) => p.name !== cat) : [...picked, { name: cat, category: cat, days: "" }]);
  // Treatments of an older plan that aren't in the price list still show, so they can be kept or removed.
  const extra = picked.filter((p) => !categories.includes(p.name));

  return (
    <View style={{ gap: space.md }}>
      <Field label="Treatments" required error={v.err("treatments")} hint="Tap to select, then enter the number of days for each.">
        {prices.isLoading ? (
          <Loading />
        ) : (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
            {categories.map((cat) => {
              const on = isOn(cat);
              return (
                <Pressable
                  key={cat}
                  onPress={() => toggle(cat)}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on }}
                  style={{ flexDirection: "row", alignItems: "center", gap: 4, paddingVertical: 8, paddingHorizontal: 12, borderRadius: 18, borderWidth: 1, borderColor: on ? colors.gold500 : colors.navy100, backgroundColor: on ? colors.gold500 : colors.white }}
                >
                  {on ? <Ionicons name="checkmark" size={14} color={colors.white} /> : null}
                  <Text weight="semibold" style={{ fontSize: 13, color: on ? colors.white : colors.navy700 }}>{cat}</Text>
                </Pressable>
              );
            })}
          </View>
        )}
      </Field>
      {picked.map((p) => (
        <Row key={p.name} gap={space.sm} style={{ alignItems: "flex-start" }}>
          <Text weight="semibold" style={{ flex: 1, paddingTop: 34 }} numberOfLines={2}>{p.name}</Text>
          <View style={{ width: 110 }}>
            <Field label="Days" required error={v.err(`days-${p.name}`)}>
              <Input
                value={p.days}
                onChangeText={(t) => onChange(picked.map((x) => (x.name === p.name ? { ...x, days: t.replace(/\D/g, "").slice(0, 3) } : x)))}
                onBlur={() => v.mark(`days-${p.name}`)}
                invalid={!!v.err(`days-${p.name}`)}
                keyboardType="number-pad"
                placeholder="10"
              />
            </Field>
          </View>
          {extra.includes(p) ? (
            <Pressable onPress={() => onChange(picked.filter((x) => x !== p))} hitSlop={8} accessibilityLabel={`Remove ${p.name}`} style={{ paddingTop: 32 }}>
              <Ionicons name="close-circle" size={22} color={colors.danger} />
            </Pressable>
          ) : null}
        </Row>
      ))}
    </View>
  );
}

/**
 * Quick plan form (inside a Sheet): Diagnosis + treatments with days. Creates the plan already ACTIVE.
 * Physiotherapists own the plans they write; admins choose the treating physiotherapist.
 */
export function QuickPlanForm({ patientId, onCreated, onCancel }: { patientId: string; onCreated: (planId: string) => void; onCancel: () => void }) {
  const user = useAuth((s) => s.user);
  const isPhysio = user?.role === "PHYSIOTHERAPIST";
  const therapists = useTherapists({ enabled: !isPhysio });
  const [diagnosis, setDiagnosis] = useState("");
  const [picked, setPicked] = useState<TreatmentPick[]>([]);
  const [therapistId, setTherapistId] = useState("");

  const save = useAction(
    () =>
      withActivePlanCheck((replaceActive) =>
        api.post<{ id: string }>("/treatment-plans", {
          ...planFields(diagnosis, picked),
          items: picked.map(itemBody),
          patientId,
          therapistId: isPhysio ? undefined : therapistId,
          activate: true,
          replaceActive,
        }),
      ),
    { refresh: ["clinical"], onSuccess: (p) => onCreated(p.id) },
  );

  const errors = { therapistId: isPhysio ? undefined : choose(therapistId, "the treating physiotherapist"), ...treatmentProblems(diagnosis, picked) };
  const v = useValidation(errors, fieldErrors(save.error));

  return (
    <View style={{ gap: space.md }}>
      <DiagnosisField value={diagnosis} onChange={setDiagnosis} v={v} />
      <TreatmentPicker picked={picked} onChange={setPicked} v={v} />
      {!isPhysio ? (
        <SelectField
          label="Treating physiotherapist"
          required
          error={v.err("therapistId")}
          value={therapistId}
          onChange={setTherapistId}
          placeholder={therapists.isLoading ? "Loading…" : "Select"}
          options={(therapists.data ?? []).map((t) => ({ value: t.id, label: t.user.name }))}
        />
      ) : null}
      <ErrorBox error={save.error instanceof PlanReplaceCancelled ? null : save.error} />
      <FormProblem show={v.showSummary} />
      <Row>
        <Button title="Cancel" variant="ghost" onPress={onCancel} style={{ flex: 1 }} />
        <Button title="Next: Payment" onPress={() => v.attempt(() => save.mutate())} loading={save.isPending} style={{ flex: 1 }} />
      </Row>
    </View>
  );
}
