import { useQuery, useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Linking, StyleSheet, View } from "react-native";
import { PinBadge, SetPinSheet } from "@/components/admin-pin";
import { PhysioCountsCard } from "@/components/physio-counts";
import { DateField, ListRow, RequireRole, SectionTitle, Sheet, goBack } from "@/components/form";
import { Badge, Button, Card, ErrorBox, Field, FormProblem, Input, KeyValue, Loading, Muted, Row, Screen, Text, TopBar } from "@/components/ui";
import { api, fieldErrors } from "@/lib/api";
import { hasRole, useAuth } from "@/lib/auth";
import { confirm } from "@/lib/confirm";
import { date, dateTime, fullName, today } from "@/lib/format";
import { qk } from "@/lib/query-keys";
import { forget, refresh, useAction } from "@/lib/refresh";
import { choose, useValidation } from "@/lib/validation";
import { colors, radius, space } from "@/theme";

interface TherapistDetail {
  id: string;
  userId: string;
  qualification: string;
  experienceYears: number;
  colorTag: string | null;
  isAvailableForHomeVisit: boolean;
  isActive: boolean;
  registrationNo: string | null;
  bio: string | null;
  user: { id: string; name: string; email: string | null; phone: string; isActive: boolean; role?: string };
  specializations: { specialization: { id: string; name: string } }[];
}
interface Leave { id: string; startDate: string; endDate: string; reason: string | null; status: "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED" }
interface Conflict { id: string; appointmentNo: string; startAt: string; patient: { firstName: string; lastName: string | null; phone: string } }
export default function TherapistScreen() {
  return (
    <RequireRole roles={["ADMIN", "RECEPTIONIST", "PHYSIOTHERAPIST"]} title="Physiotherapist">
      <TherapistDetailScreen />
    </RequireRole>
  );
}

function TherapistDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const qc = useQueryClient();
  const user = useAuth((s) => s.user);
  const isAdmin = hasRole(user, "ADMIN");
  const isSelf = !!user && !!user.therapistId && user.therapistId === id;
  const canLeave = isAdmin || isSelf;
  // Money figures: owner, admin and accounts see any physio; a physio only their own (the API returns a physio's own row).
  const canSeeCounts = isSelf || user?.role === "SUPER_ADMIN" || user?.role === "ADMIN" || user?.role === "ACCOUNTANT";

  const q = useQuery({ queryKey: qk.therapist(id), queryFn: () => api.get<TherapistDetail>(`/therapists/${id}`), enabled: !!id });
  // PIN status comes from the list endpoint (detail never exposes PIN data).
  const list = useQuery({
    queryKey: qk.therapists.list({ admin: true }),
    queryFn: () => api.get<{ id: string; user: { hasPin?: boolean } }[]>("/therapists", { includeInactive: true }),
    enabled: isAdmin,
  });
  const hasPin = list.data?.find((t) => t.id === id)?.user.hasPin;
  const leaves = useQuery({ queryKey: qk.leaves(id), queryFn: () => api.get<Leave[]>(`/therapists/${id}/leaves`), enabled: !!id && canLeave });

  const [pinFor, setPinFor] = useState<{ id: string; name: string; hasPin?: boolean } | null>(null);
  const [leaveOpen, setLeaveOpen] = useState(false);
  // The leave sheet gets a new key every time it opens, so its dates and messages start fresh.
  const [leaveKey, setLeaveKey] = useState(0);
  const [conflicts, setConflicts] = useState<Conflict[] | null>(null);

  const decide = useAction(
    ({ leaveId, status }: { leaveId: string; status: "APPROVED" | "REJECTED" }) => api.patch<{ conflicts: Conflict[] }>(`/therapists/${id}/leaves/${leaveId}`, { status }),
    {
      refresh: ["schedule"],
      onSuccess: (r) => {
        if (r.conflicts?.length) setConflicts(r.conflicts);
      },
    },
  );
  // MH Admin only: make a physio an MH Admin (founder) who keeps treating patients, or a junior again.
  const isMhAdmin = user?.role === "SUPER_ADMIN";
  const setAccess = useAction(
    async (access: "SUPER_ADMIN" | "PHYSIOTHERAPIST") => {
      const name = q.data ? q.data.user.name : "this physio";
      const ok =
        access === "SUPER_ADMIN"
          ? await confirm(`Make ${name} an MH Admin?`, "Full control of the clinic: staff, juniors' slots and leave, salaries, settings and reports. They keep treating their patients with the same login and PIN. They sign out and in once.", "Make MH Admin")
          : await confirm(`Make ${name} a junior physio?`, "They lose control of the clinic and see only their own patients, slots and earnings.", "Make junior", true);
      if (!ok) return null;
      return api.patch(`/therapists/${id}/access`, { access });
    },
    { refresh: ["staff", "schedule"] },
  );
  const remove = useAction(
    async () => {
      const name = q.data?.user.name ?? "this physiotherapist";
      if (!(await confirm(`Delete ${name}?`, "They can no longer sign in and their free slots disappear from booking. Past consultations and sessions stay for history. Upcoming appointments must be rescheduled first.", "Delete", true))) return null;
      return api.del(`/therapists/${id}`);
    },
    {
      onSuccess: (r) => {
        if (!r) return;
        forget(qc, qk.therapist(id));
        void refresh(qc, "staff", "schedule");
        router.replace("/therapists");
      },
    },
  );

  const t = q.data;
  return (
    <Screen edges={["top", "bottom"]} refreshing={q.isRefetching} onRefresh={() => { q.refetch(); leaves.refetch(); list.refetch(); }}>
      <TopBar title="Physiotherapist" onBack={() => goBack("/therapists")} />
      {q.isLoading ? (
        <Loading />
      ) : q.error && !q.data ? (
        <ErrorBox error={q.error} onRetry={() => q.refetch()} />
      ) : t ? (
        <>
          <Card style={{ borderTopWidth: 4, borderTopColor: t.colorTag ?? colors.gold500 }}>
            <Row style={{ justifyContent: "space-between" }}>
              <Text weight="bold" style={{ fontSize: 18, flex: 1 }}>{t.user.name}</Text>
              {!t.isActive ? <Badge status="CANCELLED" text="Inactive" /> : null}
            </Row>
            <Muted>{t.qualification} · {t.experienceYears} yrs experience</Muted>
            <View style={styles.chips}>
              {t.specializations.map((s) => (
                <View key={s.specialization.id} style={[styles.chip, { backgroundColor: colors.gold100 }]}>
                  <Text weight="semibold" style={{ fontSize: 11, color: colors.gold700 }}>{s.specialization.name}</Text>
                </View>
              ))}
              {t.isAvailableForHomeVisit ? (
                <View style={[styles.chip, { backgroundColor: colors.navy50 }]}>
                  <Text weight="semibold" style={{ fontSize: 11, color: colors.navy700 }}>Home visits</Text>
                </View>
              ) : null}
            </View>
            <KeyValue k="Mobile" v={t.user.phone} />
            {t.user.email ? <KeyValue k="Email" v={t.user.email} /> : null}
            {isAdmin ? <KeyValue k="Mobile app" v={<PinBadge hasPin={hasPin} />} /> : null}
            <Button title={`Call ${t.user.phone}`} variant="ghost" small icon="call-outline" onPress={() => Linking.openURL(`tel:${t.user.phone}`)} style={{ alignSelf: "flex-start" }} />
          </Card>

          {isAdmin ? (
            <Row>
              <Button title={hasPin ? "Reset PIN" : "Set PIN"} variant="gold" icon="key-outline" onPress={() => setPinFor({ id: t.user.id, name: t.user.name, hasPin })} style={{ flex: 1 }} />
              <Button title="Delete" variant="danger" icon="trash-outline" onPress={() => remove.mutate()} loading={remove.isPending} style={{ flex: 1 }} />
            </Row>
          ) : null}
          {isMhAdmin && !isSelf && t.user.role ? (
            t.user.role === "SUPER_ADMIN" ? (
              <Card style={{ gap: space.sm }}>
                <Text weight="semibold" style={{ color: colors.success }}>MH Admin · also treats patients</Text>
                <Button title="Make junior physio" variant="ghost" small icon="arrow-down-circle-outline" onPress={() => setAccess.mutate("PHYSIOTHERAPIST")} loading={setAccess.isPending} />
              </Card>
            ) : (
              <Button title="Make MH Admin" variant="ghost" icon="shield-checkmark-outline" onPress={() => setAccess.mutate("SUPER_ADMIN")} loading={setAccess.isPending} />
            )
          ) : null}
          <ErrorBox error={remove.error ?? setAccess.error} />

          {canSeeCounts && id ? (
            <>
              <SectionTitle>Patients, visits and revenue</SectionTitle>
              <PhysioCountsCard therapistId={id} />
            </>
          ) : null}

          {/* ── Slots: physios create their own, day by day ── */}
          {isAdmin || isSelf ? (
            <ListRow
              icon="time-outline"
              title={isSelf ? "My slots" : "Slots"}
              subtitle="Times open for booking, day by day"
              onPress={() => router.push({ pathname: "/my-slots", params: isSelf ? {} : { therapistId: id } })}
            />
          ) : null}

          {/* ── Leave ── */}
          {canLeave ? (
            <>
              <SectionTitle action={<Button title={isAdmin ? "Add leave" : "Apply"} variant="ghost" small icon="add" onPress={() => { setLeaveKey((k) => k + 1); setLeaveOpen(true); }} />}>Leave</SectionTitle>
              <Card>
                {leaves.isLoading ? (
                  <Loading />
                ) : leaves.error && !leaves.data ? (
                  <ErrorBox error={leaves.error} onRetry={() => leaves.refetch()} />
                ) : !leaves.data?.length ? (
                  <Muted>No leave recorded.</Muted>
                ) : (
                  leaves.data.map((l) => (
                    <View key={l.id} style={styles.leaveRow}>
                      <Row style={{ justifyContent: "space-between" }}>
                        <Text weight="semibold" style={{ flex: 1 }}>{date(l.startDate)}{date(l.startDate) !== date(l.endDate) ? ` – ${date(l.endDate)}` : ""}</Text>
                        <Badge status={l.status === "APPROVED" ? "ACTIVE" : l.status === "PENDING" ? "PENDING" : "CANCELLED"} text={l.status === "APPROVED" ? "Approved" : l.status === "PENDING" ? "Pending" : "Rejected"} />
                      </Row>
                      {l.reason ? <Muted style={{ fontSize: 12 }}>{l.reason}</Muted> : null}
                      {isAdmin && l.status === "PENDING" ? (
                        <Row style={{ marginTop: 4 }}>
                          <Button title="Approve" small icon="checkmark" onPress={() => decide.mutate({ leaveId: l.id, status: "APPROVED" })} disabled={decide.isPending} style={{ flex: 1 }} />
                          <Button title="Reject" small variant="danger" icon="close" onPress={() => decide.mutate({ leaveId: l.id, status: "REJECTED" })} disabled={decide.isPending} style={{ flex: 1 }} />
                        </Row>
                      ) : null}
                    </View>
                  ))
                )}
                <ErrorBox error={decide.error} />
              </Card>
              {conflicts && conflicts.length ? (
                <Card style={{ borderColor: "#C98A12", backgroundColor: colors.warningBg }}>
                  <Text weight="semibold" style={{ color: colors.warning }}>{conflicts.length} appointment{conflicts.length > 1 ? "s" : ""} during this leave need rescheduling</Text>
                  {conflicts.map((c) => (
                    <Muted key={c.id} style={{ fontSize: 12 }}>
                      {c.appointmentNo} · {dateTime(c.startAt)} · {fullName(c.patient)} ({c.patient.phone})
                    </Muted>
                  ))}
                  <Button title="Dismiss" variant="ghost" small onPress={() => setConflicts(null)} style={{ alignSelf: "flex-start" }} />
                </Card>
              ) : null}
            </>
          ) : null}
        </>
      ) : null}

      <SetPinSheet user={pinFor} onClose={() => setPinFor(null)} />
      <LeaveSheet
        key={`leave-${leaveKey}`}
        open={leaveOpen}
        therapistId={id}
        isAdmin={isAdmin}
        onClose={() => setLeaveOpen(false)}
        onSaved={(c) => {
          setLeaveOpen(false);
          setConflicts(c.length ? c : null);
        }}
      />
    </Screen>
  );
}

/** Add or apply for leave. From and To are both required, and To cannot be before From. The screen gives it a new key each time it opens. */
function LeaveSheet({ open, therapistId, isAdmin, onClose, onSaved }: { open: boolean; therapistId: string; isAdmin: boolean; onClose: () => void; onSaved: (conflicts: Conflict[]) => void }) {
  const [from, setFrom] = useState(today());
  const [to, setTo] = useState(today());
  const [reason, setReason] = useState("");
  const save = useAction(() => api.post<{ conflicts: Conflict[] }>(`/therapists/${therapistId}/leaves`, { startDate: from, endDate: to, reason: reason.trim() || undefined }), {
    refresh: ["schedule"],
    confirm: () => ({
      title: isAdmin ? "Add leave?" : "Apply for leave?",
      message: `${date(`${from}T06:00:00Z`)}${to !== from ? ` to ${date(`${to}T06:00:00Z`)}` : ""}.${isAdmin ? " Approved straight away." : ""}`,
      ok: isAdmin ? "Add" : "Apply",
    }),
    onSuccess: (r) => onSaved(r.conflicts ?? []),
  });
  const errors = {
    startDate: choose(from, "the start date"),
    endDate: choose(to, "the end date") ?? (from && to < from ? "To cannot be before From" : undefined),
  };
  const v = useValidation(errors, fieldErrors(save.error));
  const startError = v.err("startDate");
  const endError = v.err("endDate");
  // A date is picked in a dialog (there is no "leaving the field"), so a pick shows its message straight away;
  // changing From can also put To before it.
  const pickFrom = (d: string) => {
    setFrom(d);
    v.mark("startDate");
    v.mark("endDate");
  };
  const pickTo = (d: string) => {
    setTo(d);
    v.mark("endDate");
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={isAdmin ? "Add leave" : "Apply for leave"}
      footer={
        <View style={{ gap: space.sm }}>
          <FormProblem show={v.showSummary} />
          <Button title={save.isPending ? "Saving…" : "Save leave"} icon="checkmark" onPress={() => v.attempt(() => save.mutate())} loading={save.isPending} />
        </View>
      }
    >
      <DateField label="From" required error={startError} value={from} onChange={pickFrom} />
      <DateField label="To" required error={endError} value={to} onChange={pickTo} />
      <Field label="Reason (optional)"><Input value={reason} onChangeText={setReason} placeholder="e.g. family function" /></Field>
      <Muted style={{ fontSize: 12 }}>
        {isAdmin ? "Approved straight away; free slots in this period are blocked." : "Your admin will approve or reject it."} Any booked appointments in this period are listed afterwards so they can be rescheduled.
      </Muted>
      <ErrorBox error={save.error} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  chip: { paddingHorizontal: 10, paddingVertical: 3, borderRadius: radius.pill },
  leaveRow: { paddingVertical: 6, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.divider, gap: 2 },
});
