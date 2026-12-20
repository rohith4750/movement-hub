import Ionicons from "@expo/vector-icons/Ionicons";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { Card, Chips, ErrorBox, Loading, Muted, Row, Text } from "@/components/ui";
import { api } from "@/lib/api";
import { inr, today } from "@/lib/format";
import { qk } from "@/lib/query-keys";
import { colors, space } from "@/theme";

/** Hub or home figures from GET /reports/by-therapist. */
export interface Side { visits: number; patients: number; amount: number }
export interface ByPhysio {
  therapists: { therapistId: string; name: string; colorTag: string | null; patients: number; hub: Side; home: Side; amount: number }[];
  totals: { patients: number; hub: Side; home: Side; amount: number };
}

/** One figure in a totals row. */
export function Total({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.total}>
      <Text weight="bold" numberOfLines={1} adjustsFontSizeToFit style={{ fontSize: 15, color: colors.navy900 }}>{value}</Text>
      <Muted numberOfLines={1} style={{ fontSize: 11 }}>{label}</Muted>
    </View>
  );
}

/** Hub or home figures for one physio: billed amount, visits and patients. */
export function Place({ home, side }: { home?: boolean; side: Side }) {
  return (
    <View style={styles.place}>
      <Row gap={4}>
        <Ionicons name={home ? "home-outline" : "business-outline"} size={13} color={colors.navy600} />
        <Text weight="semibold" style={{ fontSize: 12, color: colors.navy700 }}>{home ? "Home" : "Hub"}</Text>
        <Text weight="bold" numberOfLines={1} style={{ fontSize: 12, marginLeft: "auto", color: colors.navy900 }}>{inr(side.amount)}</Text>
      </Row>
      <Muted numberOfLines={1} style={{ fontSize: 11 }}>{side.visits} {side.visits === 1 ? "visit" : "visits"} · {side.patients} {side.patients === 1 ? "patient" : "pts"}</Muted>
    </View>
  );
}

export const COUNTS_NOTE = "Completed visits only. Revenue is what was billed for those visits, before GST.";

/** First and last day of this month or last month, as YYYY-MM-DD. "to" is today for this month. */
function monthRange(which: "this" | "last") {
  const t = today();
  if (which === "this") return { from: `${t.slice(0, 7)}-01`, to: t };
  const [y, m] = t.split("-").map(Number);
  const py = m === 1 ? y - 1 : y;
  const pm = m === 1 ? 12 : m - 1;
  const last = new Date(Date.UTC(py, pm, 0)).getUTCDate();
  const ym = `${py}-${String(pm).padStart(2, "0")}`;
  return { from: `${ym}-01`, to: `${ym}-${String(last).padStart(2, "0")}` };
}

/** One physio's patients, hub/home visits and revenue for this month or last, on their profile. */
export function PhysioCountsCard({ therapistId }: { therapistId: string }) {
  const [which, setWhich] = useState<"this" | "last">("this");
  const range = monthRange(which);
  const q = useQuery({
    queryKey: qk.report("by-therapist", { ...range, who: therapistId }),
    queryFn: () => api.get<ByPhysio>("/reports/by-therapist", { ...range, therapistId }),
  });
  const row = q.data?.therapists.find((t) => t.therapistId === therapistId);
  const zero: Side = { visits: 0, patients: 0, amount: 0 };
  const hub = row ? row.hub : zero;
  const home = row ? row.home : zero;
  const patients = row ? row.patients : 0;
  const amount = row ? row.amount : 0;
  return (
    <Card style={{ gap: space.sm }}>
      <Chips value={which} onChange={setWhich} options={[{ value: "this", label: "This month" }, { value: "last", label: "Last month" }]} />
      {q.isLoading ? (
        <Loading />
      ) : q.error && !q.data ? (
        <ErrorBox error={q.error} onRetry={() => q.refetch()} />
      ) : (
        <>
          <Row gap={space.xs}>
            <Total label="Patients" value={String(patients)} />
            <Total label="Visits" value={String(hub.visits + home.visits)} />
            <Total label="Revenue" value={inr(amount)} />
          </Row>
          <Row gap={space.xs}>
            <Place side={hub} />
            <Place home side={home} />
          </Row>
          <Muted style={{ fontSize: 11 }}>{COUNTS_NOTE}</Muted>
        </>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  total: { flex: 1, alignItems: "center", paddingVertical: 8, borderRadius: 10, backgroundColor: colors.navy50 },
  place: { flex: 1, gap: 2, padding: 8, borderRadius: 10, backgroundColor: colors.gold100 },
});
