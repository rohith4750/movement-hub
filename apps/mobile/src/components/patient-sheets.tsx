/** Patient-profile building blocks: medical-history and sell-package sheets, pain-progress card. */
import Ionicons from "@expo/vector-icons/Ionicons";
import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, Switch, View } from "react-native";
import { DateField, Sheet, StatTile } from "@/components/form";
import { Animated, enter, GrowBar, pop } from "@/components/motion";
import { Button, Card, Chips, ErrorBox, Field, FormProblem, H2, Input, Loading, Muted, ProgressBar, Row, Text } from "@/components/ui";
import { emptyTherapyPackage, TherapyPackageBuilder, therapyPackageProblems, useTherapyTotals, type TherapyPackageForm } from "@/components/therapy-package";
import { api, fieldErrors } from "@/lib/api";
import { inr, today } from "@/lib/format";
import { qk } from "@/lib/query-keys";
import type { MedicalHistoryEntry } from "@/lib/types";
import { useAction } from "@/lib/refresh";
import { choose, minLen, need, useValidation } from "@/lib/validation";
import { colors, radius, space } from "@/theme";

/**
 * Counts how many times a sheet has been opened. A sheet's form is keyed by it, so each opening starts with
 * empty fields and no leftover "required" messages (closing keeps the same form, so the slide-out still plays).
 */
function useOpenRun(open: boolean) {
  const [state, setState] = useState({ open, run: 0 });
  if (state.open !== open) setState({ open, run: open ? state.run + 1 : state.run });
  return state.run;
}

/* ───────────── Medical history ───────────── */

type MedicalHistorySheetProps = { patientId: string; open: boolean; onClose: () => void; entry?: MedicalHistoryEntry | null };

/**
 * Add a medical-history entry, or edit one when `entry` is given. It starts with that entry's values (or empty) each
 * time it opens.
 */
export function MedicalHistorySheet(props: MedicalHistorySheetProps) {
  const run = useOpenRun(props.open);
  return <MedicalHistoryForm key={run} {...props} />;
}

function MedicalHistoryForm({ patientId, open, onClose, entry }: MedicalHistorySheetProps) {
  const [f, setF] = useState({
    condition: entry ? entry.condition : "",
    details: entry && entry.details ? entry.details : "",
    diagnosedOn: entry && entry.diagnosedOn ? entry.diagnosedOn.slice(0, 10) : "",
    medications: entry && entry.medications ? entry.medications : "",
    surgeries: entry && entry.surgeries ? entry.surgeries : "",
    allergies: entry && entry.allergies ? entry.allergies : "",
  });
  const [ongoing, setOngoing] = useState(entry ? entry.isOngoing : true);
  const set = (k: keyof typeof f) => (t: string) => setF((x) => ({ ...x, [k]: t }));
  const editing = !!entry;

  const save = useAction(
    () => {
      // When editing, blanks are sent as empty text so a field can be cleared; when adding they are left out.
      const text = (v: string) => (editing ? v.trim() : v.trim() || undefined);
      const body = {
        condition: f.condition.trim(),
        details: text(f.details),
        diagnosedOn: f.diagnosedOn || undefined,
        medications: text(f.medications),
        surgeries: text(f.surgeries),
        allergies: text(f.allergies),
        isOngoing: ongoing,
      };
      return entry ? api.patch(`/patients/${patientId}/medical-history/${entry.id}`, body) : api.post(`/patients/${patientId}/medical-history`, body);
    },
    {
      refresh: ["patients"],
      confirm: () => (editing ? null : { title: "Add medical history?", message: f.condition.trim() || "New entry", ok: "Add" }),
      onSuccess: () => {
        if (!editing) {
          setF({ condition: "", details: "", diagnosedOn: "", medications: "", surgeries: "", allergies: "" });
          setOngoing(true);
        }
        onClose();
      },
    },
  );

  // The API needs the condition (2+ characters); everything else is optional.
  const v = useValidation({ condition: minLen(f.condition, 2, "Condition") }, fieldErrors(save.error));

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={editing ? "Edit medical history" : "Add medical history"}
      footer={
        <View style={{ gap: space.sm }}>
          <FormProblem show={v.showSummary} />
          <Button title="Save" icon="save-outline" onPress={() => v.attempt(() => save.mutate())} loading={save.isPending} />
        </View>
      }
    >
      <Field label="Condition" required error={v.err("condition")}>
        <Input value={f.condition} onChangeText={set("condition")} onBlur={() => v.mark("condition")} invalid={!!v.err("condition")} placeholder="e.g. Type 2 diabetes" />
      </Field>
      <Field label="Details"><Input value={f.details} onChangeText={set("details")} multiline /></Field>
      <DateField label="Diagnosed on" value={f.diagnosedOn} onChange={set("diagnosedOn")} maximumDate={new Date(`${today()}T12:00:00`)} clearable />
      <Field label="Medications"><Input value={f.medications} onChangeText={set("medications")} /></Field>
      <Field label="Surgeries"><Input value={f.surgeries} onChangeText={set("surgeries")} /></Field>
      <Field label="Allergies"><Input value={f.allergies} onChangeText={set("allergies")} /></Field>
      <Row style={{ justifyContent: "space-between" }}>
        <Text>Ongoing condition</Text>
        <Switch value={ongoing} onValueChange={setOngoing} trackColor={{ true: colors.gold500, false: colors.navy100 }} thumbColor={colors.white} />
      </Row>
      <ErrorBox error={save.error} />
    </Sheet>
  );
}

/* ───────────── Sell package ───────────── */

interface PackageDef {
  id: string;
  name: string;
  tier: string;
  sessionCount: number;
  validityDays: number;
  price: string;
  description: string | null;
}

type SellMode = "therapy" | "catalogue";

type SellPackageSheetProps = { patientId: string; patientName?: string; open: boolean; onClose: () => void };

/**
 * Sell a package to a patient. Either build it from therapies (price = the one-session prices in Settings of the
 * chosen therapies × the number of sessions), or pick one from the catalogue. An invoice with GST is created.
 * It starts empty each time it opens.
 */
export function SellPackageSheet(props: SellPackageSheetProps) {
  const run = useOpenRun(props.open);
  return <SellPackageForm key={run} {...props} />;
}

function SellPackageForm({ patientId, patientName, open, onClose }: SellPackageSheetProps) {
  const [mode, setMode] = useState<SellMode>("therapy");
  const [form, setForm] = useState<TherapyPackageForm>(emptyTherapyPackage);
  const totals = useTherapyTotals(form);
  const pkgs = useQuery({ queryKey: qk.packages("active"), queryFn: () => api.get<PackageDef[]>("/packages"), enabled: open && mode === "catalogue" });
  const [packageId, setPackageId] = useState("");
  const [discount, setDiscount] = useState("");
  const [reason, setReason] = useState("");
  const chosen = pkgs.data?.find((p) => p.id === packageId);
  const discountNum = discount ? Number(discount) : 0;
  const price = mode === "therapy" ? totals.total : chosen ? Number(chosen.price) : 0;

  const sell = useAction(
    () =>
      api.post<{ invoice: { id: string } }>("/patient-packages", {
        patientId,
        ...(mode === "therapy" ? { therapies: form.therapies, sessions: totals.sessions, validityDays: totals.validity } : { packageId }),
        discountAmount: discountNum,
        discountReason: reason.trim() || undefined,
      }),
    {
      refresh: ["packages", "billing"],
      confirm: () => ({ title: "Sell package?", message: `${inr(price)} for this patient. A bill is created for it.`, ok: "Sell" }),
      onSuccess: (r) => {
        onClose();
        setPackageId("");
        setForm(emptyTherapyPackage());
        setDiscount("");
        setReason("");
        router.push({ pathname: "/invoice/[id]", params: { id: r.invoice.id } });
      },
    },
  );

  // Required: in "By therapy" mode at least one therapy, 1-500 sessions and 1-730 days (checked by therapyPackageProblems);
  // in "From catalogue" mode a package. A discount needs a valid amount, no more than the price, and a reason.
  const byTherapy = mode === "therapy";
  const tp = therapyPackageProblems(form);
  const errors = {
    therapies: byTherapy ? tp.therapies : undefined,
    sessions: byTherapy ? tp.sessions : undefined,
    validity: byTherapy ? tp.validity : undefined,
    packageId: byTherapy ? undefined : choose(packageId, "a package"),
    discount: !discount ? undefined : !Number.isFinite(discountNum) ? "Not a valid amount" : discountNum > price ? "More than the price" : undefined,
    discountReason: discountNum > 0 ? need(reason, "Reason") : undefined,
  };
  const v = useValidation(errors, fieldErrors(sell.error));

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={patientName ? `Sell package · ${patientName}` : "Sell treatment package"}
      footer={
        <View style={{ gap: space.sm }}>
          <FormProblem show={v.showSummary} />
          <Button title="Create package & invoice" icon="pricetags-outline" onPress={() => v.attempt(() => sell.mutate())} loading={sell.isPending} />
        </View>
      }
    >
      <Chips<SellMode>
        value={mode}
        onChange={setMode}
        options={[
          { value: "therapy", label: "By therapy" },
          { value: "catalogue", label: "From catalogue" },
        ]}
      />
      {mode === "therapy" ? (
        <TherapyPackageBuilder form={form} onChange={setForm} error={v.err} mark={v.mark} />
      ) : (
        <Field label="Package" required error={v.err("packageId")}>
          {pkgs.isLoading ? (
            <Loading />
          ) : pkgs.error && !pkgs.data ? (
            <ErrorBox error={pkgs.error} onRetry={() => pkgs.refetch()} />
          ) : !pkgs.data?.length ? (
            <Muted>No packages are on sale. An admin can add them on the Packages screen.</Muted>
          ) : (
            <View style={{ gap: space.md }}>
              {pkgs.data.map((p) => {
                const on = p.id === packageId;
                return (
                  <Pressable key={p.id} onPress={() => setPackageId(p.id)} accessibilityRole="button" accessibilityState={{ selected: on }} style={[styles.pkg, on && styles.pkgOn]}>
                    <View style={{ flex: 1 }}>
                      <Text weight="bold">{p.name}</Text>
                      <Muted style={{ fontSize: 12 }}>{p.sessionCount} sessions · {p.validityDays} days</Muted>
                    </View>
                    <Text weight="bold" style={{ color: colors.navy700 }}>{inr(p.price)}</Text>
                  </Pressable>
                );
              })}
            </View>
          )}
        </Field>
      )}
      <Row gap={space.sm} style={{ alignItems: "flex-start" }}>
        <View style={{ flex: 1 }}>
          <Field label="Discount (₹)" error={v.err("discount")}>
            <Input value={discount} onChangeText={(t) => setDiscount(t.replace(/[^\d.]/g, ""))} onBlur={() => v.mark("discount")} invalid={!!v.err("discount")} keyboardType="decimal-pad" placeholder="0" />
          </Field>
        </View>
        <View style={{ flex: 1.4 }}>
          <Field label="Discount reason" required={discountNum > 0} error={v.err("discountReason")}>
            <Input value={reason} onChangeText={setReason} onBlur={() => v.mark("discountReason")} invalid={!!v.err("discountReason")} />
          </Field>
        </View>
      </Row>
      {price > 0 ? <Muted style={{ fontSize: 12 }}>To pay, before GST: {inr(Math.max(price - discountNum, 0))}</Muted> : null}
      <Muted style={{ fontSize: 12 }}>An invoice with GST is created automatically. Collect payment from the invoice.</Muted>
      <ErrorBox error={sell.error} />
    </Sheet>
  );
}

/* ───────────── Pain progress ───────────── */

export interface Progress {
  activePlan: { id: string; title: string; prescribedSessions: number; completedSessions: number; percent: number } | null;
  initialPain: number | null;
  latestPain: number | null;
  painReduction: number | null;
  timeline: { id: string; sessionNumber: number | null; completedAt: string; painBefore: number | null; painAfter: number | null }[];
  /** Daily check-ins, oldest first (last 30). Absent when the server is older than the app. */
  dailyLog?: { date: string; painScore: number | null; status: "IMPROVED" | "SAME" | "WORSE" | null }[];
  dailyCount?: number;
  dailyStatus?: { improved: number; same: number; worse: number };
}

/** The patient's pain and plan progress (shared by the patient page, the Progress screen and the charts). */
export function usePainProgress(patientId: string | undefined) {
  return useQuery({ queryKey: qk.patientProgress(patientId ?? ""), queryFn: () => api.get<Progress>(`/patients/${patientId}/progress`), enabled: !!patientId });
}

export type Trend = { word: "Improving" | "Same" | "Worse" | "No data yet"; good: boolean | null; pain: string };

/** One plain-words answer to "is this patient getting better?", from the first and the latest pain score. */
export function trendOf(p: Progress | undefined): Trend {
  if (!p || (p.initialPain === null && p.latestPain === null)) return { word: "No data yet", good: null, pain: "" };
  const pain = `Pain ${p.initialPain ?? "–"} → ${p.latestPain ?? "–"}`;
  if (p.painReduction === null) return { word: "No data yet", good: null, pain };
  if (p.painReduction > 0) return { word: "Improving", good: true, pain };
  if (p.painReduction < 0) return { word: "Worse", good: false, pain };
  return { word: "Same", good: null, pain };
}

/** The big answer at the top of the Progress screen: Improving / Same / Worse, pain start → now, sessions done. */
export function TrendCard({ patientId }: { patientId: string }) {
  const q = usePainProgress(patientId);
  const p = q.data;
  const t = trendOf(p);
  const tone = t.good === true ? colors.success : t.good === false ? colors.danger : colors.navy700;
  const arrow = t.good === true ? "trending-down" : t.good === false ? "trending-up" : "remove";
  return (
    <Card>
      {q.isLoading ? (
        <Loading />
      ) : q.error && !q.data ? (
        <ErrorBox error={q.error} onRetry={() => q.refetch()} />
      ) : (
        <Row gap={space.md}>
          <Animated.View entering={pop(1)} style={{ width: 52, height: 52, borderRadius: 26, alignItems: "center", justifyContent: "center", backgroundColor: t.good === true ? colors.successBg : t.good === false ? colors.dangerBg : colors.navy50 }}>
            <Ionicons name={arrow} size={30} color={tone} />
          </Animated.View>
          <Animated.View entering={enter(2)} style={{ flex: 1 }}>
            <Text weight="bold" style={{ fontSize: 22, color: tone }}>{t.word}</Text>
            {t.pain ? <Text weight="semibold" style={{ color: colors.navy700 }}>{t.pain} (start → now)</Text> : <Muted>Shows after the first session.</Muted>}
            {p && p.activePlan ? <Muted style={{ fontSize: 12 }}>{p.activePlan.completedSessions} of {p.activePlan.prescribedSessions} sessions done</Muted> : null}
          </Animated.View>
        </Row>
      )}
    </Card>
  );
}

export function PainProgressCard({ patientId }: { patientId: string }) {
  const q = usePainProgress(patientId);
  const p = q.data;
  // Older servers don't send the daily check-ins; treat them as none rather than crashing.
  const dailyLog = p && p.dailyLog ? p.dailyLog : [];
  const dailyStatus = p && p.dailyStatus ? p.dailyStatus : { improved: 0, same: 0, worse: 0 };
  return (
    <Card>
      <H2>Pain charts</H2>
      {q.isLoading ? (
        <Loading />
      ) : q.error && !q.data ? (
        <ErrorBox error={q.error} onRetry={() => q.refetch()} />
      ) : p ? (
        <>
          <View style={styles.tiles}>
            <StatTile label="Active plan" value={p.activePlan ? `${p.activePlan.percent}%` : "—"} hint={p.activePlan ? `${p.activePlan.completedSessions}/${p.activePlan.prescribedSessions} sessions` : undefined} />
            <StatTile label="Pain trend" value={p.initialPain !== null || p.latestPain !== null ? `${p.initialPain ?? "–"} → ${p.latestPain ?? "–"}` : "—"} hint="start → now, 0–10" good={p.painReduction !== null && p.painReduction > 0} />
          </View>
          {p.activePlan ? <ProgressBar percent={p.activePlan.percent} /> : null}
          {p.timeline.length === 0 ? (
            <Muted style={{ fontSize: 12 }}>The pain trend appears after the first completed therapy session.</Muted>
          ) : (
            <>
              <View style={styles.chart}>
                {p.timeline.slice(-12).map((s, bi) => (
                  <View key={s.id} style={styles.barGroup} accessible accessibilityLabel={`Session ${s.sessionNumber ?? ""}: pain ${s.painBefore ?? "?"} before, ${s.painAfter ?? "?"} after`}>
                    <View style={styles.bars}>
                      <GrowBar index={bi * 2} style={[styles.bar, { height: `${(s.painBefore ?? 0) * 10}%`, backgroundColor: colors.navy100 }]} />
                      <GrowBar index={bi * 2 + 1} style={[styles.bar, { height: `${(s.painAfter ?? 0) * 10}%`, backgroundColor: colors.gold500 }]} />
                    </View>
                    <Muted style={{ fontSize: 10 }}>#{s.sessionNumber ?? "–"}</Muted>
                  </View>
                ))}
              </View>
              <Row gap={space.lg}>
                <Legend color={colors.navy100} text="Before session" />
                <Legend color={colors.gold500} text="After session" />
              </Row>
            </>
          )}
          {dailyLog.length > 0 ? (
            <View style={{ gap: space.xs }}>
              <Text weight="semibold" style={{ fontSize: 13 }}>Daily check-ins</Text>
              <View style={styles.checkRow}>
                {dailyLog.slice(-14).map((c, ci) => (
                  <Animated.View
                    entering={pop(ci)}
                    key={c.date}
                    style={[styles.check, c.status === "IMPROVED" ? styles.checkGood : c.status === "WORSE" ? styles.checkBad : null]}
                    accessible
                    accessibilityLabel={`${c.date}: pain ${c.painScore ?? "not recorded"}, ${c.status ? c.status.toLowerCase() : "no status"}`}
                  >
                    <Text weight="semibold" style={{ fontSize: 11, color: c.status === "IMPROVED" ? colors.success : c.status === "WORSE" ? colors.danger : colors.muted }}>{c.painScore ?? "–"}</Text>
                  </Animated.View>
                ))}
              </View>
              <Muted style={{ fontSize: 12 }}>
                {dailyStatus.improved} improved · {dailyStatus.same} same · {dailyStatus.worse} worse · pain score each day (last {Math.min(14, dailyLog.length)})
              </Muted>
            </View>
          ) : null}
        </>
      ) : null}
    </Card>
  );
}

function Legend({ color, text }: { color: string; text: string }) {
  return (
    <Row gap={6}>
      <View style={{ width: 10, height: 10, borderRadius: 2, backgroundColor: color }} />
      <Muted style={{ fontSize: 12 }}>{text}</Muted>
    </Row>
  );
}

const styles = StyleSheet.create({
  pkg: { flexDirection: "row", alignItems: "center", gap: space.md, padding: space.md, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white },
  pkgOn: { borderColor: colors.gold500, backgroundColor: colors.gold100 },
  tiles: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  chart: { flexDirection: "row", alignItems: "flex-end", gap: 6, height: 130 },
  barGroup: { flex: 1, alignItems: "center", gap: 4 },
  bars: { flexDirection: "row", alignItems: "flex-end", gap: 2, height: 106, width: "100%", justifyContent: "center" },
  checkRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  check: { minWidth: 30, height: 30, borderRadius: 15, paddingHorizontal: 6, alignItems: "center", justifyContent: "center", backgroundColor: colors.navy50 },
  checkGood: { backgroundColor: colors.successBg },
  checkBad: { backgroundColor: colors.dangerBg },
  bar: { width: "40%", borderTopLeftRadius: 3, borderTopRightRadius: 3, minHeight: 2 },
});
