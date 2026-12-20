import Ionicons from "@expo/vector-icons/Ionicons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { DailyProgressCard } from "@/components/daily-progress";
import { CategoryBadge, visitSummary } from "@/components/patient-visits";
import { usePatient, usePatientAttendance } from "@/lib/queries";
import { qk } from "@/lib/query-keys";
import { forget, refresh, useAction } from "@/lib/refresh";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Linking, Pressable, View } from "react-native";
import { ListRow, SectionTitle } from "@/components/form";
import { MedicalHistorySheet, SellPackageSheet, trendOf, usePainProgress } from "@/components/patient-sheets";
import type { MedicalHistoryEntry, PlanDetail } from "@/lib/types";
import { ActionTile, Avatar, Badge, Button, Card, ErrorBox, H2, KeyValue, Loading, Muted, Row, Screen, Text, TileGrid, TopBar } from "@/components/ui";
import { api } from "@/lib/api";
import { hasRole, useAuth } from "@/lib/auth";
import { confirm } from "@/lib/confirm";
import { addDays, addressLine, ageYears, clinicDay, date, dateTime, fullName, label, shortDate, time, today } from "@/lib/format";
import { colors, compact, space } from "@/theme";

type Panel = "history" | "package" | "plan" | null;

export default function PatientScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const qc = useQueryClient();
  const user = useAuth((s) => s.user);
  const q = usePatient(id);
  const p = q.data;
  const age = ageYears(p?.dateOfBirth);
  const [panel, setPanel] = useState<Panel>(null);
  const [editingHistory, setEditingHistory] = useState<MedicalHistoryEntry | null>(null); // the entry being edited

  // Same role rules as the API routes.
  const canBook = hasRole(user, "ADMIN", "RECEPTIONIST");
  const canEdit = hasRole(user, "ADMIN", "RECEPTIONIST");
  const canDelete = hasRole(user, "ADMIN");
  const canAddHistory = hasRole(user, "PHYSIOTHERAPIST", "RECEPTIONIST");
  const canSell = hasRole(user, "ADMIN", "RECEPTIONIST");
  const canPlan = hasRole(user, "PHYSIOTHERAPIST", "ADMIN");
  const canSeeProgress = hasRole(user, "PHYSIOTHERAPIST", "ADMIN");

  // The three things a physio does from here: the next visit, progress, the plan.
  const progress = usePainProgress(canSeeProgress ? id : undefined);
  const trend = trendOf(progress.data);
  const allVisits = p ? p.appointments : [];
  const nextVisit = allVisits
    .filter((a) => ["SCHEDULED", "CONFIRMED", "CHECKED_IN", "IN_PROGRESS"].includes(a.status))
    .reduce<(typeof allVisits)[number] | null>((best, a) => (best === null || a.startAt < best.startAt ? a : best), null);
  // "Today, 4:30 PM" / "Tomorrow, 9:00 AM" / "22 Dec, 9:00 AM": short enough for one line on a 360 dp phone.
  const visitDay = nextVisit ? clinicDay(nextVisit.startAt) : "";
  const visitWhen = nextVisit
    ? `${visitDay === today() ? "Today" : visitDay === addDays(today(), 1) ? "Tomorrow" : shortDate(nextVisit.startAt)}, ${time(nextVisit.startAt)}`
    : "";
  const allPlans = p ? p.treatmentPlans : [];
  const planToShow = progress.data && progress.data.activePlan
    ? progress.data.activePlan.id
    : allPlans.reduce<string | null>((best, t) => (best === null ? t.id : best), null);
  // Attendance of regular sessions: the current plan's if there is one, else all of them.
  const attendance = usePatientAttendance(canSeeProgress ? id : undefined);
  const att = attendance.data;
  const attTotals = att ? (att.plan ?? att.overall) : null;
  const attendanceHint = !att || !attTotals
    ? "Present / absent for each session"
    : att.absentInARow >= 2
      ? `Missed the last ${att.absentInARow} sessions`
      : attTotals.present + attTotals.absent
        ? `Came ${attTotals.present} of ${attTotals.present + attTotals.absent} · ${attTotals.rate}%`
        : "No sessions marked yet";
  // A new patient (nothing held yet: no completed visit, plan or package) gets a simple file: their details and
  // Book appointment, plus any visit already booked. Everything else appears once their care has started.
  // Once the patient has an active plan, their page shows only the sessions (record today's, and the day-by-day list).
  const activePlan = p ? p.treatmentPlans.find((t) => t.status === "ACTIVE") ?? null : null;
  const activePlanId = activePlan ? activePlan.id : "";
  const planQ = useQuery({ queryKey: qk.plan(activePlanId), queryFn: () => api.get<PlanDetail>(`/treatment-plans/${activePlanId}`), enabled: !!activePlanId });
  const planPhysio = planQ.data ? planQ.data.therapist.user.name : "";
  const therapies = planQ.data ? planQ.data.items.map((i) => ({ id: i.id, name: i.name, category: i.category, days: i.days ?? null })) : [];
  const sessionsOnly = !!activePlan;
  const simple = !!p && p.treatmentPlans.length === 0 && p.packages.length === 0 && !p.appointments.some((a) => a.status === "COMPLETED");
  const planHint = progress.data && progress.data.activePlan ? `${progress.data.activePlan.completedSessions} of ${progress.data.activePlan.prescribedSessions} days done` : "Sessions, therapies, discharge";

  const remove = useAction(
    async () => {
      if (!p) return false;
      const ok = await confirm(
        `Delete ${fullName(p)}?`,
        "They will be removed from the patient list and search, and any active package is cancelled. Past consultations, sessions and invoices are kept for records.",
        "Delete",
        true,
      );
      if (!ok) return false;
      await api.del(`/patients/${p.id}`);
      return true;
    },
    {
      onSuccess: (deleted) => {
        if (!deleted) return;
        forget(qc, qk.patient(id));
        void refresh(qc, "patients");
        router.replace("/patients");
      },
    },
  );

  return (
    <Screen edges={["top", "bottom"]} refreshing={q.isRefetching} onRefresh={() => q.refetch()}>
      <TopBar
        title="Patient"
        onBack={() => (router.canGoBack() ? router.back() : router.replace("/patients"))}
        right={
          canEdit && p ? (
            <Pressable onPress={() => router.push({ pathname: "/patient/edit/[id]", params: { id: p.id } })} hitSlop={10} accessibilityRole="button" accessibilityLabel="Edit patient">
              <Ionicons name="create-outline" size={22} color={colors.white} />
            </Pressable>
          ) : undefined
        }
      />
      {q.isLoading ? (
        <Loading />
      ) : q.error ? (
        <ErrorBox error={q.error} onRetry={() => q.refetch()} />
      ) : p ? (
        <>
          <Card>
            <Row gap={space.md} style={{ alignItems: "flex-start" }}>
              <Avatar name={fullName(p)} size={compact ? 48 : 58} />
              {/* The name has the full width; the code and category badge share the next line, details the one after. */}
              <View style={{ flex: 1, gap: 2 }}>
                <Text weight="bold" style={{ fontSize: 19 }}>{fullName(p)}</Text>
                <Row gap={space.sm} style={{ flexWrap: "wrap" }}>
                  <Text weight="semibold" style={{ color: colors.gold700 }}>{p.patientCode}</Text>
                  <CategoryBadge visits={p.visits} />
                </Row>
                <Text style={{ color: colors.gold700 }}>{label(p.gender)}{age !== null ? ` · ${age} yrs` : ""}</Text>
                <Pressable onPress={() => Linking.openURL(`tel:${p.phone}`)} accessibilityRole="link" accessibilityLabel={`Call ${p.phone}`}>
                  <Row gap={6}>
                    <Ionicons name="call" size={14} color={colors.navy600} />
                    <Text style={{ color: colors.navy600, textDecorationLine: "underline" }}>{p.phone}</Text>
                  </Row>
                </Pressable>
              </View>
            </Row>
            {p.primaryTherapist || planPhysio ? <Muted style={{ fontSize: 13 }}>Consultant physio: {p.primaryTherapist ? p.primaryTherapist.user.name : planPhysio}</Muted> : null}
            {p.visits ? <Muted style={{ fontSize: 13 }}>{visitSummary(p.visits)}</Muted> : null}
            {p.treatedAtHome ? (
              <Row gap={6}>
                <Ionicons name="home-outline" size={14} color={colors.gold700} />
                <Text weight="semibold" style={{ fontSize: 13, color: colors.gold700 }}>Treated at home</Text>
              </Row>
            ) : null}
          </Card>

          {sessionsOnly && activePlan ? (
            <>
              <ListRow
                icon="clipboard-outline"
                title="Treatment plan"
                subtitle={`${activePlan.title} · ${activePlan.prescribedSessions} days${planPhysio ? ` · ${planPhysio}` : ""}`}
                onPress={() => router.push({ pathname: "/plan/[id]", params: { id: activePlan.id } })}
              />
              <DailyProgressCard title="Sessions" planId={activePlan.id} canRecord={canSeeProgress} therapies={therapies} />
            </>
          ) : (
            <>
            {canSeeProgress && !simple ? (
              <View style={{ gap: space.sm }}>
                <ListRow
                  icon="play-circle-outline"
                  title={nextVisit && nextVisit.status === "IN_PROGRESS" ? "Continue visit" : "Next visit"}
                  subtitle={nextVisit ? `${visitWhen} · ${label(nextVisit.type)}` : "No visit booked"}
                  onPress={nextVisit ? () => router.push({ pathname: "/appointment/[id]", params: { id: nextVisit.id } }) : undefined}
                />
                <ListRow
                  icon="trending-up-outline"
                  title="Progress"
                  subtitle={trend.pain ? `${trend.word} · ${trend.pain}` : "Record today, see the trend"}
                  onPress={() => router.push({ pathname: "/progress/[id]", params: { id: p.id } })}
                />
                <ListRow
                  icon="checkmark-done-outline"
                  title="Attendance"
                  subtitle={attendanceHint}
                  onPress={() => router.push({ pathname: "/patient-attendance/[id]", params: { id: p.id } })}
                />
                <ListRow
                  icon="clipboard-outline"
                  title="Treatment plan"
                  subtitle={planToShow ? planHint : "No plan yet"}
                  onPress={planToShow ? () => router.push({ pathname: "/plan/[id]", params: { id: planToShow } }) : undefined}
                />
              </View>
            ) : null}

            {canBook ? (
              <Button title="Book appointment" variant="gold" icon="add-circle-outline" onPress={() => router.push({ pathname: "/book", params: { patientId: p.id } })} />
            ) : null}

            {!simple && (canSell || canPlan || canAddHistory) ? (
              <View style={{ gap: space.sm }}>
                <SectionTitle>Actions</SectionTitle>
                <TileGrid>
                  {canSell ? <ActionTile icon="pricetags-outline" title="Sell package" onPress={() => setPanel("package")} /> : null}
                  {canAddHistory ? (
                    <ActionTile
                      icon="medkit-outline"
                      title="Add medical history"
                      onPress={() => {
                        setEditingHistory(null);
                        setPanel("history");
                      }}
                    />
                  ) : null}
                  {canEdit ? <ActionTile icon="create-outline" title="Edit patient" onPress={() => router.push({ pathname: "/patient/edit/[id]", params: { id: p.id } })} /> : null}
                </TileGrid>
              </View>
            ) : null}


            <Card>
              <Row style={{ justifyContent: "space-between" }}>
                <H2>Details</H2>
                {canEdit ? <Button title="Edit" variant="ghost" small icon="create-outline" onPress={() => router.push({ pathname: "/patient/edit/[id]", params: { id: p.id } })} /> : null}
              </Row>
              <KeyValue k="Email" v={p.email ?? "—"} />
              <KeyValue k="Date of birth" v={date(p.dateOfBirth)} />
              <KeyValue k="Emergency" v={p.emergencyName ? `${p.emergencyName}${p.emergencyPhone ? ` · ${p.emergencyPhone}` : ""}` : "—"} />
              {p.referredBy ? <KeyValue k="Referred by" v={p.referredBy} /> : null}
              {p.addresses.map((a) => (
                <KeyValue key={a.id} k={a.label} v={addressLine(a)} />
              ))}
            </Card>

            {/* Clinical history, plans and packages: once care has started. */}
            {!simple ? (
              <>
              <Card>
                <Row style={{ justifyContent: "space-between" }}>
                  <H2>Medical history</H2>
                  {canAddHistory ? <Button title="Add" variant="ghost" small icon="add" onPress={() => { setEditingHistory(null); setPanel("history"); }} /> : null}
                </Row>
                {p.medicalHistory.length === 0 ? (
                  <Muted>None recorded.</Muted>
                ) : (
                  p.medicalHistory.map((h) => (
                    <View key={h.id} style={{ paddingVertical: 4 }}>
                      <Row gap={6}>
                        <Text weight="semibold" style={{ flex: 1 }}>{h.condition}</Text>
                        {h.isOngoing ? <Badge status="ACTIVE" text="Ongoing" /> : null}
                        {canAddHistory ? (
                          <Pressable
                            onPress={() => {
                              setEditingHistory(h);
                              setPanel("history");
                            }}
                            hitSlop={10}
                            accessibilityRole="button"
                            accessibilityLabel={`Edit ${h.condition}`}
                            style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: colors.navy50, alignItems: "center", justifyContent: "center" }}
                          >
                            <Ionicons name="create-outline" size={16} color={colors.navy700} />
                          </Pressable>
                        ) : null}
                      </Row>
                      {h.details ? <Muted style={{ fontSize: 12 }}>{h.details}</Muted> : null}
                      {h.medications || h.allergies ? <Muted style={{ fontSize: 12 }}>Medications: {h.medications ?? "—"} · Allergies: {h.allergies ?? "—"}</Muted> : null}
                    </View>
                  ))
                )}
              </Card>

              <Card>
                <Row style={{ justifyContent: "space-between" }}>
                  <H2>Treatment plans</H2>
                </Row>
                {p.treatmentPlans.length === 0 ? (
                  <Muted>No plans yet.</Muted>
                ) : (
                  p.treatmentPlans.map((t) => (
                    <Pressable key={t.id} onPress={() => router.push({ pathname: "/plan/[id]", params: { id: t.id } })} accessibilityRole="button">
                      <Row style={{ justifyContent: "space-between", paddingVertical: 6 }}>
                        <View style={{ flex: 1 }}>
                          <Text weight="semibold">{t.title}</Text>
                          <Muted style={{ fontSize: 12 }}>{t.prescribedSessions} sessions · {date(t.createdAt)}</Muted>
                        </View>
                        <Badge status={t.status} />
                      </Row>
                    </Pressable>
                  ))
                )}
              </Card>

              <Card>
                <Row style={{ justifyContent: "space-between" }}>
                  <H2>Packages</H2>
                  {canSell ? <Button title="Sell" variant="ghost" small icon="add" onPress={() => setPanel("package")} /> : null}
                </Row>
                {p.packages.length === 0 ? (
                  <Muted>No packages.</Muted>
                ) : (
                  p.packages.map((k) => (
                    <Row key={k.id} style={{ justifyContent: "space-between", paddingVertical: 4 }}>
                      <View style={{ flex: 1 }}>
                        <Text weight="semibold">{k.package.name}</Text>
                        <Muted style={{ fontSize: 12 }}>{k.remainingSessions}/{k.totalSessions} left · till {date(k.expiryDate)}</Muted>
                      </View>
                      <Badge status={k.status} />
                    </Row>
                  ))
                )}
              </Card>
              </>
            ) : null}

            {simple && p.appointments.length === 0 ? null : (
              <Card>
                <H2>{simple ? "Appointments" : "Recent visits"}</H2>
                {p.appointments.length === 0 ? (
                  <Muted>No visits yet.</Muted>
                ) : (
                  p.appointments.map((a) => (
                    <Pressable key={a.id} onPress={() => router.push({ pathname: "/appointment/[id]", params: { id: a.id } })} accessibilityRole="button">
                      <Row style={{ justifyContent: "space-between", paddingVertical: 6 }}>
                        <View style={{ flex: 1 }}>
                          <Text weight="semibold" style={{ fontSize: 13 }}>{dateTime(a.startAt)}</Text>
                          <Muted style={{ fontSize: 12 }}>{label(a.type)} · {a.therapist.user.name}</Muted>
                        </View>
                        <Badge status={a.status} />
                      </Row>
                    </Pressable>
                  ))
                )}
              </Card>
            )}

            {canDelete ? (
              <>
                <ErrorBox error={remove.error} />
                <Button title="Delete patient" variant="danger" icon="trash-outline" onPress={() => remove.mutate()} loading={remove.isPending} />
                <Muted style={{ fontSize: 12, textAlign: "center" }}>Patients with upcoming appointments or unpaid invoices can&apos;t be deleted until those are cleared.</Muted>
              </>
            ) : null}
            </>
          )}

          <MedicalHistorySheet
            key={editingHistory ? editingHistory.id : "new"}
            patientId={p.id}
            entry={editingHistory}
            open={panel === "history"}
            onClose={() => {
              setPanel(null);
              setEditingHistory(null);
            }}
          />
          <SellPackageSheet patientId={p.id} open={panel === "package"} onClose={() => setPanel(null)} />
        </>
      ) : null}
    </Screen>
  );
}
