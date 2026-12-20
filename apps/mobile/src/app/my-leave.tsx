import Ionicons from "@expo/vector-icons/Ionicons";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { DateField, RequireRole, Sheet, goBack } from "@/components/form";
import { countWorkingDays, daysText, leaveDates, LEAVE_BADGE } from "@/components/leave";
import { PressScale, Reveal } from "@/components/motion";
import { Badge, Button, Card, Chips, Empty, ErrorBox, Field, FormProblem, Input, Muted, ProgressBar, Row, Screen, SkeletonCards, Text, TopBar } from "@/components/ui";
import { api, fieldErrors } from "@/lib/api";
import { date, today } from "@/lib/format";
import { useMyLeave, type LeaveBalance, type LeaveItem } from "@/lib/queries";
import { useAction } from "@/lib/refresh";
import { choose, useValidation } from "@/lib/validation";
import { colors, radius, space } from "@/theme";

/** Physio: my leave days for the year, apply for leave, and my requests. */
export default function MyLeaveScreen() {
  return (
    <RequireRole roles={["PHYSIOTHERAPIST"]} title="My leave">
      <MyLeave />
    </RequireRole>
  );
}

function MyLeave() {
  const thisYear = Number(today().slice(0, 4));
  const [year, setYear] = useState(thisYear);
  const [applyKey, setApplyKey] = useState(0);
  const [applying, setApplying] = useState(false);
  const q = useMyLeave(year);
  const cancel = useAction((id: string) => api.post(`/leave/${id}/cancel`), { refresh: ["leave"] });

  return (
    <Screen edges={["top", "bottom"]} refreshing={q.isRefetching} onRefresh={() => q.refetch()}>
      <TopBar title="My leave" onBack={() => goBack("/")} />

      <View style={styles.yearNav}>
        <PressScale onPress={() => setYear(year - 1)} scaleTo={0.9} accessibilityRole="button" accessibilityLabel="Previous year" style={styles.arrow}>
          <Ionicons name="chevron-back" size={18} color={colors.navy700} />
        </PressScale>
        <Text weight="bold" style={{ flex: 1, textAlign: "center", fontSize: 16, color: colors.navy900 }}>{String(year)}</Text>
        <PressScale onPress={() => setYear(year + 1)} disabled={year > thisYear} scaleTo={0.9} accessibilityRole="button" accessibilityLabel="Next year" style={[styles.arrow, year > thisYear && { opacity: 0.3 }]}>
          <Ionicons name="chevron-forward" size={18} color={colors.navy700} />
        </PressScale>
      </View>

      {q.isLoading ? <SkeletonCards count={2} /> : null}
      {q.error && !q.data ? <ErrorBox error={q.error} onRetry={() => q.refetch()} /> : null}

      {q.data ? <BalanceCard b={q.data.balance} /> : null}
      {q.data ? (
        <Button
          title="Apply for leave"
          icon="add"
          onPress={() => {
            setApplyKey((k) => k + 1);
            setApplying(true);
          }}
        />
      ) : null}

      {q.data && !q.data.leaves.length ? <Empty icon="airplane-outline" title="No leave this year" message="Your requests and approved leave show here." /> : null}
      {q.data && q.data.leaves.length ? (
        <Card style={styles.list}>
          {q.data.leaves.map((l, i) => (
            <Reveal key={l.id} index={Math.min(i, 8)}>
              <LeaveRow l={l} first={i === 0} onCancel={() => cancel.mutate(l.id)} cancelling={cancel.isPending && cancel.variables === l.id} />
            </Reveal>
          ))}
        </Card>
      ) : null}
      <ErrorBox error={cancel.error} />

      {applying && q.data ? <ApplySheet key={`apply-${applyKey}`} balance={q.data.balance} workingDays={q.data.workingDays} onClose={() => setApplying(false)} /> : null}
    </Screen>
  );
}

/** Big "days left" with allowed / used / waiting beside it. */
function BalanceCard({ b }: { b: LeaveBalance }) {
  if (b.allowance === null) {
    return (
      <Card>
        <Row gap={space.md}>
          <View style={[styles.bigCircle, { backgroundColor: colors.navy50 }]}>
            <Ionicons name="calendar-outline" size={24} color={colors.navy700} />
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text weight="bold" style={{ fontSize: 15 }}>Leave days not set</Text>
            <Muted style={{ fontSize: 12 }}>{`Your admin hasn't set your days for ${b.year} yet. You can still apply.`}</Muted>
          </View>
        </Row>
        {b.used || b.pending ? <Muted style={{ fontSize: 12 }}>{`${daysText(b.used)} taken · ${daysText(b.pending)} waiting`}</Muted> : null}
      </Card>
    );
  }
  const left = b.left ?? 0;
  const over = left < 0;
  return (
    <Card>
      <Row gap={space.lg}>
        <View style={{ alignItems: "center", minWidth: 76 }}>
          <Text weight="bold" style={{ fontSize: 40, lineHeight: 46, letterSpacing: -1, color: over ? colors.danger : colors.navy900 }}>{String(Math.abs(left))}</Text>
          <Muted style={{ fontSize: 12 }}>{over ? "days over" : left === 1 ? "day left" : "days left"}</Muted>
        </View>
        <View style={{ flex: 1, gap: 4 }}>
          <Stat label="Allowed" value={b.allowance} />
          <Stat label="Taken" value={b.used} />
          <Stat label="Waiting" value={b.pending} color={b.pending ? colors.warning : undefined} />
        </View>
      </Row>
      <ProgressBar percent={b.allowance ? Math.min(100, ((b.used + b.pending) / b.allowance) * 100) : 100} color={over ? colors.danger : colors.gold500} />
    </Card>
  );
}

function Stat({ label, value, color }: { label: string; value: number; color?: string }) {
  return (
    <Row style={{ justifyContent: "space-between" }}>
      <Muted style={{ fontSize: 13 }}>{label}</Muted>
      <Text weight="bold" style={{ fontSize: 14, color: color ?? colors.navy900 }}>{String(value)}</Text>
    </Row>
  );
}

function LeaveRow({ l, first, onCancel, cancelling }: { l: LeaveItem; first: boolean; onCancel: () => void; cancelling: boolean }) {
  const faded = l.status === "CANCELLED" || l.status === "REJECTED";
  const detail = [daysText(l.days), l.reason].filter(Boolean).join(" · ");
  return (
    <View style={[styles.row, !first && styles.rowDivider]}>
      <View style={[{ flex: 1, gap: 2 }, faded && { opacity: 0.55 }]}>
        <Text weight="semibold" numberOfLines={1} style={{ fontSize: 15 }}>{leaveDates(l)}</Text>
        <Muted numberOfLines={1} style={{ fontSize: 12 }}>{detail}</Muted>
        {l.unpaidDays > 0 && !faded ? <Text weight="semibold" style={{ fontSize: 12, color: colors.warning }}>{`${daysText(l.unpaidDays)} unpaid`}</Text> : null}
      </View>
      <View style={{ alignItems: "flex-end", gap: 6 }}>
        <Badge status={LEAVE_BADGE[l.status].key} text={LEAVE_BADGE[l.status].text} />
        {l.status === "PENDING" ? <Button small variant="ghost" title="Withdraw" loading={cancelling} onPress={onCancel} /> : null}
      </View>
    </View>
  );
}

type Kind = "full" | "AM" | "PM";

/** Apply: dates (half day for a single day), reason, and a preview of the days it uses before sending. */
function ApplySheet({ balance, workingDays, onClose }: { balance: LeaveBalance; workingDays: string[]; onClose: () => void }) {
  const [from, setFrom] = useState(today());
  const [to, setTo] = useState(today());
  const [kind, setKind] = useState<Kind>("full");
  const [reason, setReason] = useState("");
  const single = from === to;
  const half = single && kind !== "full";
  const uses = from && to && to >= from ? countWorkingDays(from, to, workingDays, half) : 0;
  const left = balance.left;
  const after = left === null ? null : left - uses;
  const unpaid = left === null ? 0 : Math.max(0, uses - Math.max(0, left));

  const save = useAction(() => api.post("/leave/me", { startDate: from, endDate: half ? from : to, halfDay: half ? kind : null, reason: reason.trim() || undefined }), {
    refresh: ["leave"],
    confirm: () => ({
      title: "Apply for leave?",
      message: `${date(`${from}T06:00:00Z`)}${!half && to !== from ? ` to ${date(`${to}T06:00:00Z`)}` : half ? " (half day)" : ""} · ${uses} ${uses === 1 ? "day" : "days"}${unpaid ? `, ${unpaid} unpaid` : ""}.`,
      ok: "Apply",
    }),
    onSuccess: onClose,
  });
  const errors = {
    startDate: choose(from, "the start date"),
    endDate: choose(to, "the end date") ?? (from && to < from ? "To can't be before From" : uses === 0 && from && to >= from ? "These are all days off in your schedule" : undefined),
  };
  const v = useValidation(errors, fieldErrors(save.error));

  return (
    <Sheet
      open
      onClose={onClose}
      title="Apply for leave"
      footer={
        <View style={{ gap: space.sm }}>
          <FormProblem show={v.showSummary} />
          <Button title="Send request" icon="paper-plane-outline" loading={save.isPending} onPress={() => v.attempt(() => save.mutate())} />
        </View>
      }
    >
      <Row gap={space.sm} style={{ alignItems: "flex-start" }}>
        <View style={{ flex: 1 }}>
          <DateField
            label="From"
            required
            error={v.err("startDate")}
            value={from}
            minimumDate={new Date()}
            onChange={(d) => {
              setFrom(d);
              if (to < d) setTo(d);
              v.mark("startDate");
            }}
          />
        </View>
        <View style={{ flex: 1 }}>
          <DateField
            label="To"
            required
            error={v.err("endDate")}
            value={to}
            minimumDate={new Date()}
            onChange={(d) => {
              setTo(d);
              v.mark("endDate");
            }}
          />
        </View>
      </Row>
      {single ? <Chips<Kind> value={kind} onChange={setKind} options={[{ value: "full", label: "Full day" }, { value: "AM", label: "Morning" }, { value: "PM", label: "Afternoon" }]} /> : null}
      <Field label="Reason (optional)">
        <Input value={reason} onChangeText={setReason} placeholder="e.g. family function" maxLength={300} />
      </Field>

      {uses ? (
        <View style={[styles.preview, unpaid ? { backgroundColor: colors.warningBg } : null]}>
          <Ionicons name={unpaid ? "alert-circle-outline" : "checkmark-circle-outline"} size={20} color={unpaid ? colors.warning : colors.success} />
          <View style={{ flex: 1 }}>
            <Text weight="semibold" style={{ fontSize: 14 }}>{`Uses ${daysText(uses)}`}</Text>
            <Muted style={{ fontSize: 12 }}>
              {after === null ? "Your leave days aren't set yet" : unpaid ? `${daysText(unpaid)} will be unpaid` : `${daysText(after)} left after this`}
            </Muted>
          </View>
        </View>
      ) : null}
      <Muted style={{ fontSize: 12 }}>Your admin gets a notification and will approve or reject it. Only working days in your schedule are counted.</Muted>
      <ErrorBox error={save.error} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  yearNav: { flexDirection: "row", alignItems: "center", alignSelf: "center", width: 200, gap: space.sm },
  arrow: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center", backgroundColor: colors.navy50 },
  bigCircle: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  list: { paddingVertical: 4, gap: 0 },
  row: { flexDirection: "row", alignItems: "center", gap: space.md, paddingVertical: 12 },
  rowDivider: { borderTopWidth: 1, borderTopColor: colors.divider },
  preview: { flexDirection: "row", alignItems: "center", gap: space.sm, padding: space.md, borderRadius: radius.md, backgroundColor: colors.successBg },
});
