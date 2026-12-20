/**
 * The clinic's way of writing a treatment plan, used in the First Consultation and when editing a plan: a Diagnosis,
 * the plan's number of days, then the treatments ticked from the price list with the days for each. Prices and
 * discounts come after, on the price declaration (payment).
 */
import Ionicons from "@expo/vector-icons/Ionicons";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { PLAN_CATEGORIES } from "@/components/clinical-plan-form";
import { Button, Field, Input, Loading, Row, Text } from "@/components/ui";
import { useTreatmentPrices } from "@/lib/queries";
import type { PlanItem } from "@/lib/types";
import { wholeBetween } from "@/lib/validation";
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

/**
 * Checks, keyed for useValidation: a diagnosis, the plan's number of days (1–200) and at least one treatment. A
 * treatment's days are optional (empty = every day of the plan); when entered, from 1 up to the plan's days.
 */
export function treatmentProblems(diagnosis: string, total: string, picked: TreatmentPick[]): Record<string, string | undefined> {
  const totalProblem = wholeBetween(total, 1, MAX_DAYS, "Number of days");
  const max = totalProblem ? MAX_DAYS : Number(total);
  const out: Record<string, string | undefined> = {
    diagnosis: diagnosis.trim() ? undefined : "Diagnosis is required",
    total: totalProblem,
    treatments: picked.length ? undefined : "Choose at least one treatment",
  };
  for (const p of picked) out[`days-${p.name}`] = p.days.trim() ? wholeBetween(p.days, 1, max, "Days") : undefined;
  return out;
}

/** The plan's fields: it runs for the number of days entered first. */
export function planFields(diagnosis: string, total: string) {
  const days = Math.min(MAX_DAYS, Math.max(1, Number(total) || 1));
  return { diagnosis: diagnosis.trim() || undefined, prescribedSessions: days, frequencyPerWeek: Math.min(6, days) };
}

/** A pick as the API's plan item. */
export const itemBody = (p: TreatmentPick, n: number) => ({ category: p.category, name: p.name, ...(p.days.trim() ? { days: Number(p.days) } : {}), sortOrder: n });

export function DiagnosisField({ value, onChange, v }: { value: string; onChange: (t: string) => void; v: { err: (k: string) => string | undefined; mark: (k: string) => void } }) {
  return (
    <Field label="Diagnosis" required error={v.err("diagnosis")}>
      <Input multiline value={value} onChangeText={onChange} onBlur={() => v.mark("diagnosis")} invalid={!!v.err("diagnosis")} maxLength={1000} placeholder="e.g. Lumbar disc prolapse L4–L5" />
    </Field>
  );
}

/**
 * The number of days first, then the treatments ticked from the clinic's price list, or a custom treatment typed in.
 * A treatment's days are optional: left empty it runs every day of the plan; entered, up to the plan's days (e.g. 10
 * days of exercise, of which 5 with taping). A custom treatment's price is set on the price declaration.
 */
export function TreatmentPicker({ total, onTotal, picked, onChange, v }: { total: string; onTotal: (t: string) => void; picked: TreatmentPick[]; onChange: (p: TreatmentPick[]) => void; v: { err: (k: string) => string | undefined; mark: (k: string) => void } }) {
  const prices = useTreatmentPrices();
  const listed = (prices.data ?? []).filter((x) => x.isActive).map((x) => x.category);
  const categories = listed.length ? listed : PLAN_CATEGORIES;
  const totalOk = !wholeBetween(total, 1, MAX_DAYS, "Days");
  const isOn = (cat: string) => picked.some((p) => p.name === cat);
  const toggle = (cat: string) => onChange(isOn(cat) ? picked.filter((p) => p.name !== cat) : [...picked, { name: cat, category: cat, days: "" }]);
  const setTotal = (t: string) => onTotal(t.replace(/\D/g, "").slice(0, 3));
  // Custom treatments, and those of an older plan that aren't in the price list, show with a remove button.
  const extra = picked.filter((p) => !categories.includes(p.name));
  const [custom, setCustom] = useState("");
  const customName = custom.trim().replace(/\s+/g, " ");
  const customTaken = picked.some((p) => p.name.toLowerCase() === customName.toLowerCase()) || categories.some((c) => c.toLowerCase() === customName.toLowerCase());
  const customProblem = !customName ? undefined : customName.length < 2 ? "At least 2 characters" : customTaken ? "Already in the list" : undefined;
  const addCustom = () => {
    if (!customName || customProblem) return;
    onChange([...picked, { name: customName, category: customName, days: "" }]);
    setCustom("");
  };

  return (
    <View style={{ gap: space.md }}>
      <Field label="Number of days" required error={v.err("total")} hint="Enter this first. Each treatment's days can't be more than this.">
        <Input value={total} onChangeText={setTotal} onBlur={() => v.mark("total")} invalid={!!v.err("total")} keyboardType="number-pad" placeholder="e.g. 10" style={{ maxWidth: 160 }} />
      </Field>
      <Field label="Treatments" required error={v.err("treatments")} hint={totalOk ? "Tap to select. Days below are optional: empty means every day." : "Enter the number of days first."}>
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
                  disabled={!totalOk && !on}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on, disabled: !totalOk && !on }}
                  style={{ opacity: !totalOk && !on ? 0.45 : 1, flexDirection: "row", alignItems: "center", gap: 4, paddingVertical: 8, paddingHorizontal: 12, borderRadius: 18, borderWidth: 1, borderColor: on ? colors.gold500 : colors.navy100, backgroundColor: on ? colors.gold500 : colors.white }}
                >
                  {on ? <Ionicons name="checkmark" size={14} color={colors.white} /> : null}
                  <Text weight="semibold" style={{ fontSize: 13, color: on ? colors.white : colors.navy700 }}>{cat}</Text>
                </Pressable>
              );
            })}
          </View>
        )}
      </Field>
      <Field label="Custom treatment" error={customProblem} hint={totalOk ? "Not in the list? Type it and tap Add." : undefined}>
        <Row gap={space.sm}>
          <Input value={custom} onChangeText={setCustom} onSubmitEditing={addCustom} editable={totalOk} invalid={!!customProblem} maxLength={60} placeholder="e.g. Dry needling" returnKeyType="done" style={{ flex: 1 }} />
          <Button title="Add" variant="ghost" small icon="add" onPress={addCustom} disabled={!totalOk || !customName || !!customProblem} />
        </Row>
      </Field>
      {picked.map((p) => (
        <Row key={p.name} gap={space.sm} style={{ alignItems: "flex-start" }}>
          <Text weight="semibold" style={{ flex: 1, paddingTop: 34 }} numberOfLines={2}>{p.name}</Text>
          <View style={{ width: 110 }}>
            <Field label="Days" error={v.err(`days-${p.name}`)}>
              <Input
                value={p.days}
                onChangeText={(t) => onChange(picked.map((x) => (x.name === p.name ? { ...x, days: t.replace(/\D/g, "").slice(0, 3) } : x)))}
                onBlur={() => v.mark(`days-${p.name}`)}
                invalid={!!v.err(`days-${p.name}`)}
                keyboardType="number-pad"
                placeholder={totalOk ? `All ${total}` : "All"}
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
