import { useQuery } from "@tanstack/react-query";
import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { goBack, RequireRole } from "@/components/form";
import { PLACE_LABEL, PriceTable } from "@/components/price-table";
import { Button, Card, Chips, ErrorBox, Field, FormProblem, H2, Input, Loading, Muted, Row, Screen, Text, TopBar } from "@/components/ui";
import { api, fieldErrors } from "@/lib/api";
import { fullName } from "@/lib/format";
import { useTreatmentPrices } from "@/lib/queries";
import { qk } from "@/lib/query-keys";
import { useAction } from "@/lib/refresh";
import type { PlanDetail, PlanItem, TreatmentPlace } from "@/lib/types";
import { amountProblem, useValidation } from "@/lib/validation";
import { space } from "@/theme";

/**
 * Price declaration for a treatment plan: for each therapy, the number of days, where it's given, the price per
 * session and any discount (with its reason). Saving redraws the unissued bills of the plan's visits still to come.
 */
export default function PlanPrices() {
  return (
    <RequireRole roles={["ADMIN", "RECEPTIONIST", "PHYSIOTHERAPIST"]} title="Price declaration">
      <PricesLoader />
    </RequireRole>
  );
}

function PricesLoader() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useQuery({ queryKey: qk.plan(id), queryFn: () => api.get<Plan>(`/treatment-plans/${id}`), enabled: !!id });
  const prices = useTreatmentPrices();
  const back = () => goBack({ pathname: "/plan/[id]", params: { id } });
  if (!q.data || prices.isLoading) {
    return (
      <Screen edges={["top", "bottom"]}>
        <TopBar title="Price declaration" onBack={back} />
        {q.error ? <ErrorBox error={q.error} onRetry={() => q.refetch()} /> : <Loading />}
      </Screen>
    );
  }
  // The clinic's price for a therapy's category fills in a price that hasn't been declared yet.
  const listPrice = new Map((prices.data ?? []).filter((x) => x.isActive).map((x) => [x.category, x.price]));
  return <PricesForm key={q.data.id} plan={q.data} listPrice={listPrice} onDone={back} />;
}

type Plan = PlanDetail & { patient: { firstName: string; lastName: string | null } };

type RowDraft = { id: string; days: string; place: TreatmentPlace; price: string; discount: string; reason: string };

const num = (s: string) => (s.trim() ? Number(s.trim()) : null);
const plain = (v: string | null | undefined) => (v == null ? "" : String(Number(v)));

function PricesForm({ plan, listPrice, onDone }: { plan: Plan; listPrice: Map<string, string>; onDone: () => void }) {
  const [rows, setRows] = useState<RowDraft[]>(() =>
    plan.items.map((i) => ({
      id: i.id,
      days: i.days ? String(i.days) : "",
      // A plan from a home First Consultation is priced for home visits unless set otherwise.
      place: i.place ?? (plan.atHome ? "HOME" : "IN_HUB"),
      price: plain(i.price ?? listPrice.get(i.category)),
      discount: Number(i.discount ?? 0) > 0 ? plain(i.discount) : "",
      reason: i.discountReason ?? "",
    })),
  );
  const setRow = (id: string, patch: Partial<RowDraft>) => setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));

  // Every therapy needs a price (0 = free); a discount can't be more than the price and needs a reason.
  const errors: Record<string, string | undefined> = {};
  for (const r of rows) {
    errors[`price-${r.id}`] = amountProblem(r.price, "Price");
    const days = num(r.days);
    errors[`days-${r.id}`] = days != null && !(Number.isInteger(days) && days >= 1 && days <= 365) ? "Days must be a whole number from 1 to 365" : undefined;
    const discount = num(r.discount) ?? 0;
    const price = num(r.price) ?? 0;
    errors[`discount-${r.id}`] = r.discount.trim() && !Number.isFinite(discount) ? "Discount must be a number" : discount < 0 ? "Discount cannot be negative" : discount > price ? "Discount can't be more than the price" : undefined;
    errors[`reason-${r.id}`] = discount > 0 && !r.reason.trim() ? "Give a reason for the discount" : undefined;
  }

  const save = useAction(
    () =>
      api.put(`/treatment-plans/${plan.id}/prices`, {
        items: rows.map((r) => {
          const discount = num(r.discount) ?? 0;
          return { id: r.id, days: num(r.days), place: r.place, price: num(r.price), discount, discountReason: discount > 0 ? r.reason.trim() : null };
        }),
      }),
    {
      refresh: ["clinical", "billing", "appointments"],
      onSuccess: onDone,
    },
  );
  const v = useValidation(errors, fieldErrors(save.error));

  // A live preview of the table, from what's typed.
  const preview: PlanItem[] = plan.items.map((i) => {
    const r = rows.find((x) => x.id === i.id)!;
    const price = num(r.price);
    const discount = num(r.discount) ?? 0;
    return { ...i, days: num(r.days), place: r.place, price: price == null || !Number.isFinite(price) ? null : String(price), discount: String(Number.isFinite(discount) ? discount : 0), discountReason: r.reason };
  });

  return (
    <Screen edges={["top", "bottom"]}>
      <TopBar title="Price declaration" onBack={onDone} />
      <Muted>
        {fullName(plan.patient)} · {plan.title}
      </Muted>

      {plan.items.length === 0 ? (
        <Card>
          <Muted>This plan has no therapies yet. Add them to the plan first, then declare their prices.</Muted>
        </Card>
      ) : (
        rows.map((r) => {
          const item = plan.items.find((i) => i.id === r.id)!;
          const hasDiscount = (num(r.discount) ?? 0) > 0;
          return (
            <Card key={r.id} style={{ gap: space.sm }}>
              <View>
                <Text weight="bold">{item.name}</Text>
                <Muted style={{ fontSize: 12 }}>{item.category}</Muted>
              </View>
              <Field label="Place">
                <Chips<TreatmentPlace> value={r.place} onChange={(place) => setRow(r.id, { place })} options={[{ value: "IN_HUB", label: PLACE_LABEL.IN_HUB }, { value: "HOME", label: PLACE_LABEL.HOME }]} />
              </Field>
              <Row gap={space.sm} style={{ alignItems: "flex-start" }}>
                <View style={{ flex: 1 }}>
                  <Field label="Days" error={v.err(`days-${r.id}`)}>
                    <Input value={r.days} onChangeText={(t) => setRow(r.id, { days: t.replace(/\D/g, "").slice(0, 3) })} onBlur={() => v.mark(`days-${r.id}`)} invalid={!!v.err(`days-${r.id}`)} keyboardType="number-pad" placeholder="All" />
                  </Field>
                </View>
                <View style={{ flex: 1 }}>
                  <Field label="Price ₹" required error={v.err(`price-${r.id}`)}>
                    <Input value={r.price} onChangeText={(t) => setRow(r.id, { price: t.replace(/[^\d.]/g, "") })} onBlur={() => v.mark(`price-${r.id}`)} invalid={!!v.err(`price-${r.id}`)} keyboardType="decimal-pad" placeholder="0" />
                  </Field>
                </View>
                <View style={{ flex: 1 }}>
                  <Field label="Discount ₹" error={v.err(`discount-${r.id}`)}>
                    <Input value={r.discount} onChangeText={(t) => setRow(r.id, { discount: t.replace(/[^\d.]/g, "") })} onBlur={() => v.mark(`discount-${r.id}`)} invalid={!!v.err(`discount-${r.id}`)} keyboardType="decimal-pad" placeholder="0" />
                  </Field>
                </View>
              </Row>
              {hasDiscount ? (
                <Field label="Discount reason" required error={v.err(`reason-${r.id}`)}>
                  <Input value={r.reason} onChangeText={(t) => setRow(r.id, { reason: t })} onBlur={() => v.mark(`reason-${r.id}`)} invalid={!!v.err(`reason-${r.id}`)} maxLength={200} placeholder="e.g. senior citizen" />
                </Field>
              ) : null}
            </Card>
          );
        })
      )}

      {plan.items.length ? (
        <Card style={{ gap: space.sm }}>
          <H2>Summary</H2>
          <PriceTable items={preview} />
          <Muted style={{ fontSize: 12 }}>Price and discount are per session. Days left empty = every session at that place. Saving also updates the unissued bills of visits already booked.</Muted>
        </Card>
      ) : null}

      <ErrorBox error={save.error} />
      <FormProblem show={v.showSummary} />
      {plan.items.length ? <Button title="Save prices" icon="save-outline" onPress={() => v.attempt(() => save.mutate())} loading={save.isPending} /> : null}
    </Screen>
  );
}
