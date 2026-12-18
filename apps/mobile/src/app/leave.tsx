import Ionicons from "@expo/vector-icons/Ionicons";
import { router } from "expo-router";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { RequireRole, Sheet, goBack } from "@/components/form";
import { daysText, leaveDates } from "@/components/leave";
import { PressScale, Reveal } from "@/components/motion";
import { Avatar, Badge, Button, Card, Chips, Empty, ErrorBox, Field, FormProblem, Input, Muted, Row, Screen, SkeletonCards, Text, TopBar } from "@/components/ui";
import { api, fieldErrors } from "@/lib/api";
import { shortDate, time, today } from "@/lib/format";
import { useLeaveBalances, useLeaveRequests, type LeaveBalance, type LeaveRequest } from "@/lib/queries";
import { useAction } from "@/lib/refresh";
import { useValidation } from "@/lib/validation";
import { colors, space } from "@/theme";

type Tab = "requests" | "balances";

/** Admin: approve or reject leave requests, and set each physio's leave days for the year. */
export default function LeaveScreen() {
  return (
    <RequireRole roles={["ADMIN"]} title="Leave">
      <LeaveAdmin />
    </RequireRole>
  );
}

function LeaveAdmin() {
  const [tab, setTab] = useState<Tab>("requests");
  const requests = useLeaveRequests();
  const n = requests.data ? requests.data.length : 0;
  return (
    <Screen edges={["top", "bottom"]} refreshing={requests.isRefetching} onRefresh={() => requests.refetch()}>
      <TopBar title="Leave" onBack={() => goBack("/more")} />
      <Chips<Tab> value={tab} onChange={setTab} options={[{ value: "requests", label: n ? `Requests (${n})` : "Requests" }, { value: "balances", label: "Balances" }]} />
      {tab === "requests" ? <Requests q={requests} /> : <Balances />}
    </Screen>
  );
}

/* ───────────────────────── Requests ───────────────────────── */

function Requests({ q }: { q: ReturnType<typeof useLeaveRequests> }) {
  const decide = useAction(({ id, status }: { id: string; status: "APPROVED" | "REJECTED" }) => api.post(`/leave/${id}/decide`, { status }), { refresh: ["leave"] });
  if (q.isLoading) return <SkeletonCards count={2} />;
  if (q.error && !q.data) return <ErrorBox error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data || !q.data.length) return <Empty icon="checkmark-done-outline" title="No requests waiting" message="New leave requests from physios show here, and you get a notification." />;
  const busyId = decide.isPending && decide.variables ? decide.variables.id : null;
  return (
    <>
      <ErrorBox error={decide.error} />
      {q.data.map((r, i) => (
        <Reveal key={r.id} index={i}>
          <RequestCard r={r} busy={busyId === r.id} onDecide={(status) => decide.mutate({ id: r.id, status })} />
        </Reveal>
      ))}
    </>
  );
}

/** What this request does to the balance, in one line. */
function balanceLine(b: LeaveBalance, days: number) {
  if (b.allowance === null) return "Leave days not set for this year";
  // `left` already counts this request (it is waiting), so add it back for "before".
  const before = (b.left ?? 0) + days;
  const after = before - days;
  return `${before} of ${b.allowance} days left → ${after >= 0 ? `${after} after` : "none after"}`;
}

function RequestCard({ r, busy, onDecide }: { r: LeaveRequest; busy: boolean; onDecide: (s: "APPROVED" | "REJECTED") => void }) {
  return (
    <Card>
      <Row gap={space.md}>
        <Avatar name={r.therapistName ?? "?"} size={40} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text weight="bold" numberOfLines={1} style={{ fontSize: 15 }}>{r.therapistName ?? "Physio"}</Text>
          <Muted numberOfLines={1} style={{ fontSize: 13 }}>{`${leaveDates(r)} · ${daysText(r.days)}`}</Muted>
        </View>
        {r.unpaidDays > 0 ? <Badge status="PENDING" text={`${daysText(r.unpaidDays)} unpaid`} /> : null}
      </Row>
      {r.reason ? <Text style={{ fontSize: 13, color: colors.navy800 }}>{`“${r.reason}”`}</Text> : null}
      <Row gap={6}>
        <Ionicons name="pie-chart-outline" size={14} color={colors.muted} />
        <Muted numberOfLines={1} style={{ fontSize: 12, flex: 1 }}>{balanceLine(r.balance, r.days)}</Muted>
      </Row>
      {r.conflicts.length ? (
        <View style={styles.warn}>
          <Text weight="semibold" style={{ fontSize: 12, color: colors.warning }}>{`${r.conflicts.length} booked visit${r.conflicts.length > 1 ? "s" : ""} to reschedule`}</Text>
          {r.conflicts.slice(0, 3).map((c) => (
            <Muted key={c.id} numberOfLines={1} style={{ fontSize: 12 }}>{`${c.patient.firstName} ${c.patient.lastName ?? ""} · ${shortDate(c.startAt)}, ${time(c.startAt)}`}</Muted>
          ))}
        </View>
      ) : null}
      <Row gap={space.sm}>
        <Button title="Approve" icon="checkmark" small loading={busy} onPress={() => onDecide("APPROVED")} style={{ flex: 1 }} />
        <Button title="Reject" icon="close" small variant="danger" disabled={busy} onPress={() => onDecide("REJECTED")} style={{ flex: 1 }} />
      </Row>
    </Card>
  );
}

/* ───────────────────────── Balances ───────────────────────── */

type BalanceRow = LeaveBalance & { therapistId: string; name: string };

function Balances() {
  const thisYear = Number(today().slice(0, 4));
  const [year, setYear] = useState(thisYear);
  const [editing, setEditing] = useState<BalanceRow | null>(null);
  const [editKey, setEditKey] = useState(0);
  const q = useLeaveBalances(year);

  return (
    <>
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
      {q.data && !q.data.rows.length ? <Empty icon="people-outline" title="No physios yet" /> : null}
      {q.data && q.data.rows.length ? (
        <Card style={styles.list}>
          {q.data.rows.map((b, i) => (
            <Reveal key={b.therapistId} index={i}>
              <PressScale
                onPress={() => {
                  setEditing(b);
                  setEditKey((k) => k + 1);
                }}
                scaleTo={0.98}
                dim
                accessibilityRole="button"
                style={[styles.row, i > 0 && styles.rowDivider]}
              >
                <Avatar name={b.name} size={40} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text weight="semibold" numberOfLines={1} style={{ fontSize: 15 }}>{b.name}</Text>
                  <Muted numberOfLines={1} style={{ fontSize: 12 }}>
                    {b.allowance === null ? "Not set · tap to set days" : `${b.allowance} allowed · ${b.used} taken${b.pending ? ` · ${b.pending} waiting` : ""}`}
                  </Muted>
                </View>
                {b.left !== null ? (
                  <View style={{ alignItems: "center", minWidth: 44 }}>
                    <Text weight="bold" style={{ fontSize: 20, color: b.left < 0 ? colors.danger : colors.navy900 }}>{String(Math.abs(b.left))}</Text>
                    <Muted style={{ fontSize: 10 }}>{b.left < 0 ? "over" : "left"}</Muted>
                  </View>
                ) : (
                  <Ionicons name="add-circle-outline" size={22} color={colors.gold700} />
                )}
              </PressScale>
            </Reveal>
          ))}
        </Card>
      ) : null}
      <Muted style={{ fontSize: 12, textAlign: "center" }}>Tap a physio to set their leave days. Unused days don&apos;t carry over.</Muted>
      {editing ? <AllowanceSheet key={`allow-${editKey}`} row={editing} year={year} onClose={() => setEditing(null)} /> : null}
    </>
  );
}

/** Set one physio's leave days for the year; also a way to their profile to record leave for them. */
function AllowanceSheet({ row, year, onClose }: { row: BalanceRow; year: number; onClose: () => void }) {
  const [days, setDays] = useState(row.allowance === null ? "" : String(row.allowance));
  const n = Number(days);
  const save = useAction(() => api.put("/leave/allowance", { therapistId: row.therapistId, year, days: n }), { refresh: ["leave"], onSuccess: onClose });
  const errors = {
    days: !days.trim() ? "Enter the number of days" : !Number.isFinite(n) || n < 0 || n > 365 ? "Enter 0 to 365" : (n * 2) % 1 !== 0 ? "Use whole or half days (e.g. 12 or 12.5)" : undefined,
  };
  const v = useValidation(errors, fieldErrors(save.error));
  return (
    <Sheet
      open
      onClose={onClose}
      title={row.name}
      footer={
        <View style={{ gap: space.sm }}>
          <FormProblem show={v.showSummary} />
          <Button title="Save leave days" icon="checkmark" loading={save.isPending} onPress={() => v.attempt(() => save.mutate())} />
          <Button
            title="Record leave for them"
            variant="ghost"
            icon="calendar-outline"
            onPress={() => {
              onClose();
              router.push(`/therapist/${row.therapistId}`);
            }}
          />
        </View>
      }
    >
      <Field label={`Leave days in ${year}`} required error={v.err("days")}>
        <Input value={days} onChangeText={setDays} keyboardType="decimal-pad" placeholder="e.g. 12" invalid={!!v.err("days")} onBlur={() => v.mark("days")} />
      </Field>
      <Muted style={{ fontSize: 12 }}>{`${row.used} taken${row.pending ? ` · ${row.pending} waiting` : ""} so far. Extra days beyond this are marked unpaid.`}</Muted>
      <ErrorBox error={save.error} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  yearNav: { flexDirection: "row", alignItems: "center", alignSelf: "center", width: 200, gap: space.sm },
  arrow: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center", backgroundColor: colors.navy50 },
  list: { paddingVertical: 4, gap: 0 },
  row: { flexDirection: "row", alignItems: "center", gap: space.md, paddingVertical: 12 },
  rowDivider: { borderTopWidth: 1, borderTopColor: colors.divider },
  warn: { backgroundColor: colors.warningBg, borderRadius: 10, padding: 10, gap: 2 },
});
