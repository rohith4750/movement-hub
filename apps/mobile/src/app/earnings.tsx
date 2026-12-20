import Ionicons from "@expo/vector-icons/Ionicons";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { StyleSheet, Switch, View } from "react-native";
import { goBack, RequireRole, Sheet } from "@/components/form";
import { PressScale } from "@/components/motion";
import { Button, Card, ErrorBox, Field, FormProblem, H2, Input, KeyValue, Muted, Row, Screen, SkeletonCards, Text, TopBar } from "@/components/ui";
import { api, fieldErrors } from "@/lib/api";
import { inr, today } from "@/lib/format";
import { qk } from "@/lib/query-keys";
import { useAction } from "@/lib/refresh";
import { amountProblem, useValidation, wholeBetween } from "@/lib/validation";
import { colors, radius, space } from "@/theme";

interface EarningRow {
  therapistId: string;
  name: string;
  homeVisits: boolean;
  /** Picked by the owner to get the home-visit share (absent from an older API = treated as yes). */
  getsHomeShare?: boolean;
  hub: { visits: number; amount: number };
  home: { visits: number; amount: number; therapistShare: number; hubShare: number };
  salary: number;
  therapistTotal: number;
  hubNet: number;
}
interface EarningsReport {
  month: string;
  homeVisitTherapistPct: number;
  canEdit: boolean;
  therapists: EarningRow[];
  totals: { hubVisits: number; hubAmount: number; homeVisits: number; homeAmount: number; therapistShare: number; salary: number; therapistTotal: number; hubNet: number };
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

function shiftMonth(month: string, by: number) {
  const [y, m] = month.split("-").map(Number);
  const i = y * 12 + (m - 1) + by;
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`;
}

/**
 * Physio earnings for a month: each physio's completed visits in the hub and at home and what they were billed, the
 * physio's share of home visits (60 % by default, the hub keeps the rest), salary, what the physio gets and what the
 * hub keeps. Owner/admin set salaries and the home share here. A physio sees only their own row (the API scopes it).
 */
export default function EarningsScreen() {
  return (
    <RequireRole roles={["ADMIN", "ACCOUNTANT", "PHYSIOTHERAPIST"]} title="Physio earnings">
      <EarningsView />
    </RequireRole>
  );
}

function EarningsView() {
  const thisMonth = today().slice(0, 7);
  const [month, setMonth] = useState(thisMonth);
  const q = useQuery({ queryKey: qk.report("therapist-earnings", { month }), queryFn: () => api.get<EarningsReport>("/reports/therapist-earnings", { month }) });
  const [editing, setEditing] = useState<{ key: number; row: EarningRow } | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [shareKey, setShareKey] = useState(0);
  const [y, m] = month.split("-").map(Number);
  const d = q.data;
  const pct = d ? d.homeVisitTherapistPct : 60;
  const many = !!d && d.therapists.length > 1;

  return (
    <Screen edges={["top", "bottom"]} refreshing={q.isRefetching} onRefresh={() => q.refetch()}>
      <TopBar title="Physio earnings" onBack={() => goBack("/reports")} />

      <View style={styles.monthNav}>
        <PressScale onPress={() => setMonth(shiftMonth(month, -1))} scaleTo={0.9} accessibilityRole="button" accessibilityLabel="Previous month" style={styles.arrow}>
          <Ionicons name="chevron-back" size={20} color={colors.navy700} />
        </PressScale>
        <PressScale onPress={() => setMonth(thisMonth)} scaleTo={0.97} accessibilityRole="button" style={{ flex: 1, alignItems: "center" }}>
          <Text weight="bold" style={{ fontSize: 17, color: colors.navy900 }}>{`${MONTHS[m - 1]} ${y}`}</Text>
          <Muted style={{ fontSize: 12 }}>{month === thisMonth ? "This month" : "Tap for this month"}</Muted>
        </PressScale>
        <PressScale onPress={() => setMonth(shiftMonth(month, 1))} disabled={month === thisMonth} scaleTo={0.9} accessibilityRole="button" accessibilityLabel="Next month" style={[styles.arrow, month === thisMonth && { opacity: 0.3 }]}>
          <Ionicons name="chevron-forward" size={20} color={colors.navy700} />
        </PressScale>
      </View>

      {q.isLoading ? <SkeletonCards count={2} /> : null}
      {q.error && !d ? <ErrorBox error={q.error} onRetry={() => q.refetch()} /> : null}

      {d ? (
        <Card gold>
          <Row style={{ justifyContent: "space-between" }}>
            <H2>Home visit share</H2>
            {d.canEdit ? (
              <Button
                title="Change"
                variant="ghost"
                small
                icon="create-outline"
                onPress={() => {
                  setShareKey((k) => k + 1);
                  setShareOpen(true);
                }}
              />
            ) : null}
          </Row>
          <Text weight="semibold">Physio {pct}% · Hub {100 - pct}%</Text>
          <Muted style={{ fontSize: 12 }}>Of each home visit&apos;s amount, paid on top of salary to the physios picked for it (Pay on each physio). For the others the hub keeps the whole home visit. Amounts are completed visits&apos; bills, after discount, before GST.</Muted>
        </Card>
      ) : null}

      {d && many ? (
        <Card>
          <H2>All physios</H2>
          <KeyValue k="Hub visits" v={`${d.totals.hubVisits} · ${inr(d.totals.hubAmount)}`} />
          <KeyValue k="Home visits" v={`${d.totals.homeVisits} · ${inr(d.totals.homeAmount)}`} />
          <KeyValue k={`Physios' home share (${pct}%)`} v={inr(d.totals.therapistShare)} />
          <KeyValue k="Salaries" v={inr(d.totals.salary)} />
          <KeyValue k="Paid to physios" v={inr(d.totals.therapistTotal)} vStyle={{ color: colors.navy900 }} />
          <KeyValue k="Hub keeps" v={inr(d.totals.hubNet)} vStyle={{ color: d.totals.hubNet < 0 ? colors.danger : colors.success }} />
        </Card>
      ) : null}

      {d && d.therapists.length === 0 ? <Muted>No physios.</Muted> : null}

      {d
        ? d.therapists.map((r) => (
            <Card key={r.therapistId}>
              <Row style={{ justifyContent: "space-between" }}>
                <H2 style={{ flex: 1 }}>{r.name}</H2>
                {d.canEdit ? <Button title="Pay" variant="ghost" small icon="cash-outline" onPress={() => setEditing((e) => ({ key: (e ? e.key : 0) + 1, row: r }))} /> : null}
              </Row>
              <View style={styles.split}>
                <View style={styles.place}>
                  <Row gap={6}>
                    <Ionicons name="business-outline" size={16} color={colors.navy700} />
                    <Text weight="semibold" style={{ fontSize: 13, color: colors.navy700 }}>Hub</Text>
                  </Row>
                  <Text weight="bold" style={{ fontSize: 20, color: colors.navy900 }}>{r.hub.visits}</Text>
                  <Muted style={{ fontSize: 13 }}>{inr(r.hub.amount)}</Muted>
                </View>
                <View style={styles.place}>
                  <Row gap={6}>
                    <Ionicons name="home-outline" size={16} color={colors.gold700} />
                    <Text weight="semibold" style={{ fontSize: 13, color: colors.gold700 }}>Home</Text>
                  </Row>
                  <Text weight="bold" style={{ fontSize: 20, color: colors.navy900 }}>{r.home.visits}</Text>
                  <Muted style={{ fontSize: 13 }}>{inr(r.home.amount)}</Muted>
                </View>
              </View>
              {r.getsHomeShare !== false ? (
                <>
                  <KeyValue k={`Home share to physio (${pct}%)`} v={inr(r.home.therapistShare)} />
                  <KeyValue k={`Home share to hub (${100 - pct}%)`} v={inr(r.home.hubShare)} />
                </>
              ) : (
                <KeyValue k="Home share" v="Not given · hub keeps all" />
              )}
              <KeyValue k="Salary" v={r.salary ? inr(r.salary) : "Not set"} />
              <KeyValue k="Physio gets" v={inr(r.therapistTotal)} vStyle={{ color: colors.navy900 }} />
              {d.canEdit || many ? <KeyValue k="Hub keeps" v={inr(r.hubNet)} vStyle={{ color: r.hubNet < 0 ? colors.danger : colors.success }} /> : null}
            </Card>
          ))
        : null}

      {editing ? <SalarySheet key={editing.key} row={editing.row} pct={pct} onClose={() => setEditing(null)} /> : null}
      {shareOpen ? <ShareSheet key={shareKey} pct={pct} onClose={() => setShareOpen(false)} /> : null}
    </Screen>
  );
}

function SalarySheet({ row, pct, onClose }: { row: EarningRow; pct: number; onClose: () => void }) {
  const [salary, setSalary] = useState(row.salary ? String(row.salary) : "");
  const [share, setShare] = useState(row.getsHomeShare === true);
  const therapistId = row.therapistId;
  const save = useAction(() => api.put(`/reports/therapist-earnings/salary/${therapistId}`, { monthlySalary: Number(salary), getsHomeShare: share }), { refresh: ["billing"], onSuccess: onClose });
  const v = useValidation({ salary: amountProblem(salary, "Monthly salary") }, fieldErrors(save.error));
  return (
    <Sheet open onClose={onClose} title={`Pay · ${row.name}`} footer={<Button title="Save" icon="save-outline" onPress={() => v.attempt(() => save.mutate())} loading={save.isPending} />}>
      <View style={{ gap: space.md }}>
        <Field label="Monthly salary (₹)" required error={v.err("salary")}>
          <Input value={salary} onChangeText={(t) => setSalary(t.replace(/[^\d.]/g, ""))} onBlur={() => v.mark("salary")} invalid={!!v.err("salary")} keyboardType="decimal-pad" placeholder="e.g. 25000" />
        </Field>
        <Row style={{ justifyContent: "space-between", gap: space.md }}>
          <View style={{ flex: 1 }}>
            <Text weight="semibold">Gets home visit share</Text>
            <Muted style={{ fontSize: 12 }}>{share ? `${pct}% of each home visit, on top of salary` : "Hub keeps the whole home visit"}</Muted>
          </View>
          <Switch value={share} onValueChange={setShare} trackColor={{ true: colors.gold500, false: colors.navy100 }} thumbColor={colors.white} accessibilityLabel="Gets home visit share" />
        </Row>
        <FormProblem show={v.showSummary} />
        <ErrorBox error={save.error} />
      </View>
    </Sheet>
  );
}

function ShareSheet({ pct, onClose }: { pct: number; onClose: () => void }) {
  const [value, setValue] = useState(String(pct));
  const save = useAction(() => api.put("/reports/therapist-earnings/home-share", { homeVisitTherapistPct: Number(value) }), { refresh: ["billing"], onSuccess: onClose });
  const v = useValidation({ pct: wholeBetween(value, 0, 100, "Physio's share") }, fieldErrors(save.error));
  const n = Number(value);
  const ok = !v.err("pct") && value.trim() !== "" && Number.isInteger(n) && n >= 0 && n <= 100;
  return (
    <Sheet open onClose={onClose} title="Home visit share" footer={<Button title="Save" icon="save-outline" onPress={() => v.attempt(() => save.mutate())} loading={save.isPending} />}>
      <View style={{ gap: space.md }}>
        <Field label="Physio's share of each home visit (%)" required error={v.err("pct")} hint={ok ? `Hub keeps ${100 - n}%` : undefined}>
          <Input value={value} onChangeText={(t) => setValue(t.replace(/\D/g, "").slice(0, 3))} onBlur={() => v.mark("pct")} invalid={!!v.err("pct")} keyboardType="number-pad" placeholder="60" style={{ maxWidth: 140 }} />
        </Field>
        <FormProblem show={v.showSummary} />
        <ErrorBox error={save.error} />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  monthNav: { flexDirection: "row", alignItems: "center", backgroundColor: colors.white, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: 6 },
  arrow: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center", backgroundColor: colors.navy50 },
  split: { flexDirection: "row", gap: space.sm },
  place: { flex: 1, gap: 2, padding: space.md, borderRadius: radius.md, backgroundColor: colors.cream, borderWidth: 1, borderColor: colors.creamBorder },
});
