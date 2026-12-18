import Ionicons from "@expo/vector-icons/Ionicons";
import { useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Button, Card, ErrorBox, Field, FormProblem, Input, Muted, Row, Skeleton, Text } from "@/components/ui";
import { api, fieldErrors } from "@/lib/api";
import { hasRole, useAuth } from "@/lib/auth";
import { inr } from "@/lib/format";
import { useVisitCharge } from "@/lib/queries";
import { qk } from "@/lib/query-keys";
import { useAction } from "@/lib/refresh";
import type { VisitCharge } from "@/lib/types";
import { amountProblem, useValidation } from "@/lib/validation";
import { colors, compact, radius, space } from "@/theme";

/** One short line for the visit's amount, for list rows: "₹600", "Package", "Free". Null when there's nothing to say. */
export function chargeText(c: VisitCharge | null | undefined) {
  if (!c) return null;
  if (c.state === "PACKAGE") return "Package";
  if (c.amount === null) return null;
  return c.state === "PAID" ? `${inr(c.amount)} paid` : inr(c.amount);
}

/**
 * What this session costs, with one button to change it. The amount is the visit's line on its (draft) bill, so
 * changing it here changes the bill; once the bill is issued it is shown but locked. 0 = no charge.
 */
export function VisitChargeCard({ appointmentId }: { appointmentId: string }) {
  const user = useAuth((s) => s.user);
  const canSee = hasRole(user, "RECEPTIONIST", "ADMIN", "ACCOUNTANT"); // physios included (they run the front desk)
  const q = useVisitCharge(appointmentId, canSee);
  const [editing, setEditing] = useState(false);
  if (!canSee) return null;
  const c = q.data;

  if (q.isLoading) {
    return (
      <Card>
        <Skeleton height={14} width="40%" />
        <Skeleton height={24} width="30%" />
      </Card>
    );
  }
  if (!c) return q.error ? <ErrorBox error={q.error} onRetry={() => q.refetch()} /> : null;

  const big = c.state === "PACKAGE" ? "Paid by package" : c.amount === null ? (c.state === "NONE" ? "No charge" : "—") : inr(c.amount);
  const line =
    c.state === "DRAFT" ? `On bill ${c.invoiceNo ?? ""}, not issued yet` :
    c.state === "BILLED" ? `Billed on ${c.invoiceNo ?? "the bill"}. Can't be changed now` :
    c.state === "PAID" ? `Paid · ${c.invoiceNo ?? ""}` :
    c.state === "PACKAGE" ? "Uses one session of the patient's package" :
    c.editable ? "No bill yet. Set an amount to bill this visit" : "No bill for this visit";

  return (
    <Card gold={c.editable && !editing}>
      <Row gap={space.md}>
        <View style={styles.icon}>
          <Ionicons name={c.state === "PACKAGE" ? "pricetags-outline" : "cash-outline"} size={compact ? 20 : 22} color={colors.gold700} />
        </View>
        <View style={{ flex: 1, gap: 1 }}>
          <Muted style={{ fontSize: 12 }}>Session amount</Muted>
          <Text weight="bold" style={{ fontSize: 20, color: c.state === "PAID" ? colors.success : colors.navy800, letterSpacing: -0.3 }}>{big}</Text>
        </View>
        {c.editable && !editing ? <Button title={c.amount === null ? "Set" : "Change"} small variant="ghost" icon="create-outline" onPress={() => setEditing(true)} /> : null}
      </Row>
      {!editing ? (
        <Row gap={6} style={{ justifyContent: "space-between" }}>
          <Muted style={{ flex: 1, fontSize: 12 }}>{line}</Muted>
          {c.invoiceId ? (
            <Pressable onPress={() => router.push({ pathname: "/invoice/[id]", params: { id: c.invoiceId as string } })} hitSlop={8} accessibilityRole="link">
              <Text weight="semibold" style={{ fontSize: 12, color: colors.navy600 }}>Open bill</Text>
            </Pressable>
          ) : null}
        </Row>
      ) : (
        <ChargeForm key={String(c.amount)} appointmentId={appointmentId} current={c.amount} onDone={() => setEditing(false)} />
      )}
    </Card>
  );
}

function ChargeForm({ appointmentId, current, onDone }: { appointmentId: string; current: number | null; onDone: () => void }) {
  const [amount, setAmount] = useState(current === null ? "" : String(current));
  const qc = useQueryClient();
  const save = useAction(() => api.put<VisitCharge>(`/appointments/${appointmentId}/charge`, { amount: Number(amount.trim()) }), {
    refresh: ["billing", "appointments"],
    onSuccess: (charge) => {
      qc.setQueryData(qk.visitCharge(appointmentId), charge); // the new amount shows at once; the bill lists refresh behind it
      onDone();
    },
  });
  const v = useValidation({ amount: amountProblem(amount, "Amount") }, fieldErrors(save.error));
  return (
    <View style={{ gap: space.sm }}>
      <Field label="Amount (₹)" required error={v.err("amount")} hint="Before GST. Enter 0 for no charge.">
        <Input
          value={amount}
          onChangeText={(t) => setAmount(t.replace(/[^\d.]/g, ""))}
          onBlur={() => v.mark("amount")}
          invalid={!!v.err("amount")}
          keyboardType="decimal-pad"
          placeholder="e.g. 600"
          autoFocus
          maxLength={9}
        />
      </Field>
      <FormProblem show={v.showSummary} />
      <ErrorBox error={save.error} />
      <Row gap={space.sm}>
        <Button title="Cancel" variant="ghost" onPress={onDone} style={{ flex: 1 }} />
        <Button title="Save amount" variant="gold" icon="checkmark" loading={save.isPending} onPress={() => v.attempt(() => save.mutate())} style={{ flex: 1 }} />
      </Row>
    </View>
  );
}

const styles = StyleSheet.create({
  icon: { width: compact ? 38 : 42, height: compact ? 38 : 42, borderRadius: radius.md, backgroundColor: colors.cream, alignItems: "center", justifyContent: "center" },
});
