import { ScrollView, StyleSheet, View } from "react-native";
import { Muted, Row, Text } from "@/components/ui";
import { inr } from "@/lib/format";
import type { PlanItem, TreatmentPlace } from "@/lib/types";
import { colors, space } from "@/theme";

export const PLACE_LABEL: Record<TreatmentPlace, string> = { IN_HUB: "In Hub", HOME: "Home visit" };

/** Price after discount for one session of a therapy (null when no price is declared). */
export const netPrice = (i: PlanItem) => (i.price == null ? null : Math.max(0, Number(i.price) - Number(i.discount ?? 0)));

/** What the whole plan comes to: therapies with days count days × net price; those without days are per session. */
export function planTotal(items: PlanItem[]) {
  let total = 0;
  let perSession = 0;
  for (const i of items) {
    const net = netPrice(i);
    if (net == null) continue;
    if (i.days) total += net * i.days;
    else perSession += net;
  }
  return { total, perSession, declared: items.some((i) => i.price != null) };
}

const COLS = [
  { key: "days", label: "Days", width: 48 },
  { key: "name", label: "Session", width: 140 },
  { key: "place", label: "Place", width: 84 },
  { key: "price", label: "Price", width: 76 },
  { key: "discount", label: "Discount", width: 76 },
  { key: "reason", label: "Reason", width: 120 },
  { key: "total", label: "Total", width: 84 },
] as const;

/**
 * The price declaration of a plan as a table: Days · Session · Place · Price · Discount · Reason · Total. Wider than a
 * phone, so it scrolls sideways; the session name column stays readable instead of wrapping every cell.
 */
export function PriceTable({ items }: { items: PlanItem[] }) {
  const { total, perSession, declared } = planTotal(items);
  if (!items.length) return <Muted>No therapies in the plan yet.</Muted>;
  if (!declared) return <Muted>Prices not declared yet.</Muted>;
  const cell = (i: PlanItem, key: (typeof COLS)[number]["key"]) => {
    const net = netPrice(i);
    switch (key) {
      case "days":
        return i.days ? String(i.days) : "All";
      case "name":
        return i.name;
      case "place":
        return PLACE_LABEL[i.place ?? "IN_HUB"];
      case "price":
        return i.price == null ? "—" : inr(i.price);
      case "discount":
        return Number(i.discount ?? 0) > 0 ? inr(i.discount) : "—";
      case "reason":
        return Number(i.discount ?? 0) > 0 ? i.discountReason || "—" : "—";
      case "total":
        return net == null ? "—" : i.days ? inr(net * i.days) : `${inr(net)}/visit`;
    }
  };
  return (
    <View style={{ gap: space.sm }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <View>
          <View style={[styles.row, styles.head]}>
            {COLS.map((c) => (
              <Text key={c.key} weight="semibold" style={[styles.cell, styles.headText, { width: c.width }]}>{c.label}</Text>
            ))}
          </View>
          {items.map((i) => (
            <View key={i.id} style={styles.row}>
              {COLS.map((c) => (
                <Text key={c.key} numberOfLines={2} style={[styles.cell, { width: c.width }, c.key === "total" && { color: colors.gold700 }]}>{cell(i, c.key)}</Text>
              ))}
            </View>
          ))}
        </View>
      </ScrollView>
      <Row style={{ justifyContent: "space-between" }}>
        <Text weight="semibold">Plan total</Text>
        <Text weight="bold" style={{ color: colors.gold700 }}>
          {inr(total)}
          {perSession ? ` + ${inr(perSession)}/visit` : ""}
        </Text>
      </Row>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: colors.navy50, paddingVertical: 6 },
  head: { backgroundColor: colors.navy50, borderRadius: 6 },
  cell: { fontSize: 13, paddingHorizontal: 4 },
  headText: { color: colors.navy700, fontSize: 12 },
});
