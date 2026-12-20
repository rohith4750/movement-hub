import Ionicons from "@expo/vector-icons/Ionicons";
import { VisitChargeCard } from "@/components/visit-charge";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Linking, Pressable, View } from "react-native";
import { goBack, SelectField, Sheet } from "@/components/form";
import { DailyProgressCard } from "@/components/daily-progress";
import { PriceTable } from "@/components/price-table";
import { VisitAssessmentCard } from "@/components/visit-assessment";
import { ActionTile, Avatar, Badge, Button, Card, Chips, ErrorBox, Field, FormProblem, H2, Input, KeyValue, Loading, Muted, Row, Screen, Text, TileGrid, TopBar } from "@/components/ui";
import { api, fieldErrors } from "@/lib/api";
import { hasRole, useAuth } from "@/lib/auth";
import { confirm } from "@/lib/confirm";
import { date, dateTime, fullName, inr, label, time } from "@/lib/format";
import { useActivePlans, useConsultation, useConsultationHistory } from "@/lib/queries";
import { qk } from "@/lib/query-keys";
import { forget, refresh, useAction } from "@/lib/refresh";
import type { Appointment, AppointmentType, PlanDetail } from "@/lib/types";
import { choose, minLen, useValidation } from "@/lib/validation";
import { colors, space } from "@/theme";

type Detail = Appointment & {
  history: { id: string; toStatus: string; fromStatus: string | null; note: string | null; createdAt: string }[];
  /** The bill(s) this visit is on (staff only). One row per bill line, so the same bill can repeat. */
  invoiceItems?: { invoice: { id: string; invoiceNo: string; status: string; totalAmount: string; dueAmount: string } }[];
};

const EDIT_TYPES: { value: AppointmentType; label: string }[] = [
  { value: "INITIAL_CONSULTATION", label: "First Consultation" },
  { value: "THERAPY_SESSION", label: "Therapy session (In Hub)" },
  { value: "FOLLOW_UP_CONSULTATION", label: "Follow up" },
];
const STARTED = ["COMPLETED", "IN_PROGRESS", "CHECKED_IN"];
const CLOSED = ["CANCELLED", "NO_SHOW", "RESCHEDULED", "COMPLETED"];

export default function AppointmentDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const qc = useQueryClient();
  const user = useAuth((s) => s.user);
  // Same key as useAppointment(): the booking and consultation screens share this cache entry.
  const q = useQuery({ queryKey: qk.appointment(id), queryFn: () => api.get<Detail>(`/appointments/${id}`), enabled: !!id });
  const a = q.data;

  const isAdmin = hasRole(user, "ADMIN");
  // No separate front desk: physiotherapists also reschedule, cancel and mark no-shows (the API already allows it).
  const isFrontDesk = hasRole(user, "ADMIN", "RECEPTIONIST", "PHYSIOTHERAPIST");
  const isTreating = user?.role === "SUPER_ADMIN" || (user?.role === "PHYSIOTHERAPIST" && user.therapistId === a?.therapist.id);
  const canClinical = isAdmin || isTreating;
  const open = a ? ["SCHEDULED", "CONFIRMED"].includes(a.status) : false;
  const isConsult = a?.type === "INITIAL_CONSULTATION" || a?.type === "FOLLOW_UP_CONSULTATION";
  const hasClinical = !!a && (!!a.consultation || STARTED.includes(a.status));
  // Permanent delete is an admin correction tool; everyone else cancels, so the visit stays on record.
  const canDelete = isAdmin;
  const canEditBooking = isFrontDesk && open && a?.type !== "HOME_VISIT" && !a?.consultation;
  const canEditNotes = isFrontDesk || isTreating;

  // The bill drafted for this visit when it was booked (one entry per bill, not per line).
  const canSeeBills = hasRole(user, "ADMIN", "RECEPTIONIST", "ACCOUNTANT");
  const bills = canSeeBills && a && a.invoiceItems ? Array.from(new Map(a.invoiceItems.map((x) => [x.invoice.id, x.invoice])).values()) : [];

  /* ── consultation visits: patient details, diagnosis & treatment plan, then the plan's price declaration ── */
  const consultPlan = a && a.consultation && a.consultation.treatmentPlan ? a.consultation.treatmentPlan : null;
  const planRef = consultPlan ?? (a ? a.treatmentPlan : null);
  const planId = planRef ? planRef.id : "";
  // A treatment visit, in the hub or at home, records its day the same way: one session a day on the plan
  // (VAS, the plan's therapies given that day, the assessment).
  const treatsOnPlan = !!a && (a.type === "THERAPY_SESSION" || a.type === "HOME_VISIT") && !!a.treatmentPlan;
  const plan = useQuery({ queryKey: qk.plan(planId), queryFn: () => api.get<PlanDetail>(`/treatment-plans/${planId}`), enabled: !!planId && !!a && (isConsult || treatsOnPlan) });
  const therapies = plan.data ? plan.data.items.map((i) => ({ id: i.id, name: i.name, category: i.category, days: i.days ?? null })) : [];
  const canRecordDay = hasRole(user, "PHYSIOTHERAPIST", "ADMIN") && !!a && !["CANCELLED", "NO_SHOW", "RESCHEDULED"].includes(a.status);
  const canPrice = hasRole(user, "ADMIN", "RECEPTIONIST", "PHYSIOTHERAPIST") && !!plan.data && ["DRAFT", "ACTIVE"].includes(plan.data.status);
  const pricesDeclared = !!plan.data && plan.data.items.some((i) => i.price != null);

  /* ── consultation notes ── */
  const consult = useConsultation(a?.consultation && canClinical ? a.consultation.id : undefined);
  const isDraft = consult.data?.status === "DRAFT";
  const [historyOpen, setHistoryOpen] = useState(false);
  const history = useConsultationHistory(a?.consultation?.id, historyOpen);

  /* ── status actions ── */
  const act = useAction(
    async (action: "confirm" | "check-in" | "no-show" | "complete") => {
      if (action === "no-show" && !(await confirm("Mark absent?", "The patient did not come for this visit.", "Absent", true))) return null;
      return api.patch(`/appointments/${id}/${action}`);
    },
    { refresh: ["appointments"] },
  );

  /* ── cancel ── */
  const [cancelling, setCancelling] = useState(false);

  /* ── delete (admins) ── */
  // Plain values, worked out here: the React Compiler turns `a?.x` read inside a callback into an
  // unguarded `a.x` change-check, which crashed this screen while the appointment was loading.
  const apptNo = a ? a.appointmentNo : "";
  const consultationId = a && a.consultation ? a.consultation.id : "";
  const patientName = a ? fullName(a.patient) : "";
  const hasNotes = !!(a && a.consultation);
  const remove = useAction(
    async () => {
      const msg = hasClinical
        ? `This visit already happened${hasNotes ? " and has consultation notes" : ""}. Deleting it permanently removes it${hasNotes ? " and its notes" : ""} from ${patientName}'s record (a copy is kept in the audit log). Any package session it used is given back.`
        : `This permanently removes the booking for ${patientName} and frees the time slot. Use Cancel instead to keep a record.`;
      if (!(await confirm(`Delete ${apptNo}?`, msg, "Delete", true))) return false;
      await api.del(`/appointments/${id}`);
      return true;
    },
    {
      onSuccess: (deleted) => {
        if (!deleted) return;
        forget(qc, qk.appointment(id)); // gone: don't refetch it
        void refresh(qc, "appointments");
        goBack("/appointments");
      },
    },
  );

  /* ── edit appointment (sheet) ── */
  // The sheet keeps its own form and validation state. A new key each time it is opened starts it fresh.
  const [editOpen, setEditOpen] = useState(false);
  const [editRun, setEditRun] = useState(0);
  const openEdit = () => {
    if (!a) return;
    setEditRun((n) => n + 1);
    setEditOpen(true);
  };

  const [consultOpen, setConsultOpen] = useState(false);
  // The consultation records only the diagnosis; editing it keeps whatever else an older consultation has.
  const [c, setC] = useState({ painScore: null as number | null, diagnosis: "" });
  const openConsult = () => {
    const d = consult.data;
    if (!d) return;
    setC({ painScore: d.assessment ? d.assessment.painScore : null, diagnosis: d.assessment ? d.assessment.diagnosis ?? "" : "" });
    saveConsult.reset();
    setConsultOpen(true);
  };
  const saveConsult = useAction(
    async () => {
      const cid = consultationId;
      await api.put(`/consultations/${cid}/assessment`, { ...(c.painScore != null ? { painScore: c.painScore } : {}), diagnosis: c.diagnosis.trim() || undefined });
    },
    { refresh: ["clinical"], onSuccess: () => setConsultOpen(false) },
  );

  return (
    <Screen edges={["top", "bottom"]} refreshing={q.isRefetching} onRefresh={() => q.refetch()}>
      <TopBar
        title="Appointment"
        onBack={() => goBack("/appointments")}
        right={
          a && canEditNotes ? (
            <Pressable onPress={openEdit} hitSlop={10} accessibilityRole="button" accessibilityLabel="Edit appointment">
              <Ionicons name="create-outline" size={22} color={colors.white} />
            </Pressable>
          ) : undefined
        }
      />
      {q.isLoading ? (
        <Loading />
      ) : q.error ? (
        <ErrorBox error={q.error} onRetry={() => q.refetch()} />
      ) : a ? (
        <>
          <Card>
            <Row gap={space.md}>
              <Avatar name={fullName(a.patient)} size={54} />
              {/* The status sits under the name, so a long name gets the whole width instead of "Yeshwant D…" */}
              <View style={{ flex: 1, gap: 4 }}>
                <Pressable
                  onPress={() => router.push({ pathname: "/patient/[id]", params: { id: a.patient.id } })}
                  accessibilityRole="button"
                  accessibilityLabel={`Open ${fullName(a.patient)}`}
                >
                  <Text weight="bold" style={{ fontSize: 17 }} numberOfLines={2}>{fullName(a.patient)}</Text>
                </Pressable>
                <Row gap={space.sm} style={{ flexWrap: "wrap" }}>
                  <Muted style={{ fontSize: 12 }}>{a.patient.patientCode}</Muted>
                  <Badge status={a.status} />
                </Row>
              </View>
            </Row>
            <Row gap={space.sm}>
              <Ionicons name="calendar-outline" size={18} color={colors.gold700} />
              <Text weight="semibold">{date(a.startAt)} · {time(a.startAt)}</Text>
            </Row>
            <Row gap={space.sm}>
              <Ionicons name="medkit-outline" size={18} color={colors.gold700} />
              <Text style={{ flex: 1 }}>
                {label(a.type)}
                {isConsult && a.homeVisit ? " · at home" : ""}
                {a.therapySession?.sessionNumber ? ` · Session #${a.therapySession.sessionNumber}` : ""}
              </Text>
              {a.source === "WALK_IN" ? <Badge status="WALK_IN" text="Walk-in" /> : null}
            </Row>
            <Row gap={space.sm}>
              <Ionicons name="person-outline" size={18} color={colors.gold700} />
              <Text style={{ flex: 1 }}>Physio: {a.therapist.user.name}</Text>
            </Row>
            {isConsult ? (
              <Pressable onPress={() => Linking.openURL(`tel:${a.patient.phone}`)} accessibilityRole="link" accessibilityLabel={`Call ${a.patient.phone}`}>
                <Row gap={space.sm}>
                  <Ionicons name="call-outline" size={18} color={colors.gold700} />
                  <Text style={{ flex: 1, color: colors.navy600, textDecorationLine: "underline" }}>{a.patient.phone}</Text>
                </Row>
              </Pressable>
            ) : null}
          </Card>

          {/* A consultation shows only the patient's details, then diagnosis & plan and its prices. */}
          {!isConsult ? (
            <Card>
              <Button title={`Call ${a.patient.phone}`} variant="ghost" small icon="call-outline" onPress={() => Linking.openURL(`tel:${a.patient.phone}`)} style={{ alignSelf: "flex-start" }} />
              <KeyValue k="Booking no." v={a.appointmentNo} />
              {a.treatmentPlan ? (
                <Pressable onPress={() => router.push({ pathname: "/plan/[id]", params: { id: a.treatmentPlan!.id } })} accessibilityRole="button">
                  <KeyValue k="Plan" v={a.treatmentPlan.title} vStyle={{ color: colors.gold700 }} />
                </Pressable>
              ) : null}
              <View style={{ marginTop: space.xs }}>
                <Muted style={{ fontSize: 12 }}>Notes</Muted>
                <Text>{a.notes || "—"}</Text>
              </View>
            </Card>
          ) : null}

          {/* Hub and home visits on a plan: the same "Today's session" (VAS, therapies given, assessment) */}
          {treatsOnPlan && planId && (canClinical || isFrontDesk) ? (
            <DailyProgressCard title="Today's session" planId={planId} canRecord={canRecordDay} therapies={therapies} />
          ) : null}

          {/* A home visit with no plan keeps its own pain score and assessment for the day */}
          {a.homeVisit && !treatsOnPlan && !isConsult && (canClinical || isFrontDesk) ? (
            <VisitAssessmentCard
              homeVisitId={a.homeVisit.id}
              painScore={a.homeVisit.painScore ?? null}
              assessment={a.homeVisit.assessment ?? null}
              canEdit={hasRole(user, "PHYSIOTHERAPIST", "ADMIN") && !["CANCELLED", "NO_SHOW", "RESCHEDULED"].includes(a.status)}
            />
          ) : null}

          {/* What this visit costs, changeable until the bill is issued */}
          {isFrontDesk && !isConsult ? <VisitChargeCard appointmentId={a.id} /> : null}

          {/* The bill for this visit: drafted automatically at booking, for the front desk to check, edit and issue */}
          {!isConsult
            ? bills.map((b) => (
                <BillCard key={b.id} bill={b} />
              ))
            : null}

          <ErrorBox error={act.error} />

          {/* Physiotherapist actions */}
          {isTreating && a.therapySession && ["SCHEDULED", "IN_PROGRESS"].includes(a.therapySession.status) && !["CANCELLED", "NO_SHOW", "RESCHEDULED"].includes(a.status) ? (
            <Button
              title={a.therapySession.status === "IN_PROGRESS" ? "Continue session" : "Open therapy session"}
              variant="gold"
              icon="pulse-outline"
              onPress={() => router.push({ pathname: "/session/[id]", params: { id: a.therapySession!.id } })}
            />
          ) : null}
          {(isTreating || isAdmin) && isConsult && (!a.consultation || isDraft) && !CLOSED.includes(a.status) ? (
            <Button
              title={isDraft ? "Continue consultation (draft)" : "Write consultation"}
              variant="gold"
              icon="document-text-outline"
              onPress={() => router.push({ pathname: "/consultation/new", params: { appointmentId: a.id } })}
            />
          ) : null}
          {isTreating && a.consultation && !isDraft && consult.data && a.status === "IN_PROGRESS" ? (
            <Button title="Mark visit completed" icon="checkmark-done-outline" onPress={() => act.mutate("complete")} loading={act.isPending} />
          ) : null}

          {/* Consultation notes */}
          {a.consultation && canClinical ? (
            <Card>
              <Row style={{ justifyContent: "space-between" }}>
                <Row gap={6} style={{ flex: 1 }}>
                  <H2>{isConsult ? "Diagnosis & treatment plan" : "Consultation notes"}</H2>
                  {isDraft ? <Badge status="DRAFT" text="Draft" /> : null}
                </Row>
                {consult.data && !isDraft ? <Button title="Edit" variant="ghost" small icon="create-outline" onPress={openConsult} /> : null}
              </Row>
              {consult.data ? (
                <Pressable onPress={() => setHistoryOpen(true)} accessibilityRole="button" hitSlop={6}>
                  <Muted style={{ fontSize: 12, color: colors.gold700 }}>
                    {isDraft ? "Draft saved" : "Finished"} {dateTime(isDraft ? consult.data.updatedAt : consult.data.finalizedAt ?? consult.data.createdAt)} · View edit history ›
                  </Muted>
                </Pressable>
              ) : null}
              {consult.isLoading ? (
                <Loading />
              ) : consult.error ? (
                <ErrorBox error={consult.error} onRetry={() => consult.refetch()} />
              ) : consult.data ? (
                <>
                  <KeyValue k="Complaint" v={consult.data.chiefComplaint || "—"} />
                  {consult.data.assessment && consult.data.assessment.painScore != null ? <KeyValue k="Pain" v={`${consult.data.assessment.painScore}/10${consult.data.assessment.painLocation ? ` · ${consult.data.assessment.painLocation}` : ""}`} /> : null}
                  {consult.data.symptoms ? <NoteLine k="Symptoms" v={consult.data.symptoms} /> : null}
                  {consult.data.historyOfIllness ? <NoteLine k="History" v={consult.data.historyOfIllness} /> : null}
                  {consult.data.clinicalImpression ? <NoteLine k="Impression" v={consult.data.clinicalImpression} /> : null}
                  {consult.data.recommendations ? <NoteLine k="Recommendations" v={consult.data.recommendations} /> : null}
                  {consult.data.assessment?.observations ? <NoteLine k="Observations" v={consult.data.assessment.observations} /> : null}
                  {consult.data.assessment?.diagnosis ? <NoteLine k="Diagnosis" v={consult.data.assessment.diagnosis} /> : null}
                </>
              ) : null}
              {planRef ? <PlanLink id={planRef.id} title={planRef.title} /> : null}
            </Card>
          ) : null}

          {/* Staff who don't see the clinical notes still see which plan came out of it. */}
          {isConsult && !(a.consultation && canClinical) ? (
            <Card>
              <H2>Diagnosis & treatment plan</H2>
              {planRef ? <PlanLink id={planRef.id} title={planRef.title} /> : <Muted>{a.consultation ? "Consultation written; no plan yet." : "Not written yet."}</Muted>}
            </Card>
          ) : null}

          {/* A finished consultation without a plan (e.g. its plan was deleted): write the plan from here */}
          {isConsult && a.consultation && !isDraft && !consultPlan && (isTreating || isAdmin) && !["CANCELLED", "NO_SHOW", "RESCHEDULED"].includes(a.status) ? (
            <Button title="Create treatment plan" variant="gold" icon="clipboard-outline" onPress={() => router.push({ pathname: "/consultation/new", params: { appointmentId: a.id } })} />
          ) : null}

          {/* Price declaration: after the plan is declared */}
          {isConsult && planId ? (
            <Card style={{ gap: space.sm }}>
              <Row style={{ justifyContent: "space-between" }}>
                <H2>Price declaration</H2>
                {canPrice ? <Button title={pricesDeclared ? "Edit" : "Declare"} variant="ghost" small icon="pricetags-outline" onPress={() => router.push({ pathname: "/plan/prices/[id]", params: { id: planId } })} /> : null}
              </Row>
              {plan.isLoading ? <Loading /> : plan.error ? <ErrorBox error={plan.error} onRetry={() => plan.refetch()} /> : plan.data ? <PriceTable items={plan.data.items} /> : null}
            </Card>
          ) : null}

          {/* Front-desk actions */}
          {isFrontDesk && open ? (
            !cancelling ? (
              <TileGrid>
                <ActionTile icon="person-add-outline" title="Present" disabled={act.isPending} onPress={() => act.mutate("check-in")} />
                <ActionTile icon="person-remove-outline" title="Absent" disabled={act.isPending} onPress={() => act.mutate("no-show")} />
                <ActionTile icon="calendar-outline" title="Reschedule" onPress={() => router.push({ pathname: "/book", params: { reschedule: a.id } })} />
                <ActionTile icon="close-circle-outline" title="Cancel" danger onPress={() => setCancelling(true)} />
              </TileGrid>
            ) : (
              <CancelVisitCard id={a.id} onClose={() => setCancelling(false)} />
            )
          ) : null}

          {/* Marked absent by mistake, or the patient turned up late */}
          {isFrontDesk && a.status === "NO_SHOW" ? (
            <Button title="Came after all? Mark present" variant="ghost" icon="person-add-outline" loading={act.isPending} onPress={() => act.mutate("check-in")} />
          ) : null}

          {/* Delete */}
          {canDelete ? (
            <View style={{ gap: space.xs }}>
              <ErrorBox error={remove.error} />
              <Button title="Delete appointment" variant="danger" icon="trash-outline" onPress={() => remove.mutate()} loading={remove.isPending} />
              {hasClinical ? <Muted style={{ fontSize: 12, textAlign: "center" }}>This visit has already happened; deleting also removes its notes.</Muted> : null}
            </View>
          ) : null}

          {!isConsult && a.history?.length ? (
            <Card>
              <H2>History</H2>
              {a.history.map((h) => (
                <View key={h.id} style={{ borderLeftWidth: 2, borderLeftColor: colors.gold300, paddingLeft: space.md, paddingVertical: 2 }}>
                  <Text weight="semibold" style={{ fontSize: 13 }}>
                    {h.fromStatus && h.fromStatus !== h.toStatus ? `${label(h.fromStatus)} → ${label(h.toStatus)}` : label(h.toStatus)}
                  </Text>
                  {h.note ? <Muted style={{ fontSize: 12 }}>{h.note}</Muted> : null}
                  <Muted style={{ fontSize: 11 }}>{date(h.createdAt)}, {time(h.createdAt)}</Muted>
                </View>
              ))}
            </Card>
          ) : null}

          {/* Edit appointment sheet */}
          <EditAppointmentSheet key={`edit-${editRun}`} a={a} open={editOpen} canEditBooking={canEditBooking} canChangeType={isAdmin} onClose={() => setEditOpen(false)} />

          {/* Consultation edit history */}
          <Sheet open={historyOpen} onClose={() => setHistoryOpen(false)} title="Consultation history">
            {history.isLoading ? (
              <Loading />
            ) : history.error ? (
              <ErrorBox error={history.error} onRetry={() => history.refetch()} />
            ) : !history.data?.length ? (
              <Muted>No changes recorded yet.</Muted>
            ) : (
              history.data.map((h) => (
                <View key={h.id} style={{ borderLeftWidth: 2, borderLeftColor: colors.gold300, paddingLeft: space.md, paddingVertical: 2 }}>
                  <Text weight="semibold" style={{ fontSize: 13 }}>
                    {h.part} {h.action.toLowerCase()} by {h.by}
                  </Text>
                  {h.fields.length ? <Muted style={{ fontSize: 12 }}>{h.fields.join(", ")}</Muted> : null}
                  <Muted style={{ fontSize: 11 }}>{dateTime(h.at)}</Muted>
                </View>
              ))
            )}
          </Sheet>

          {/* Edit consultation sheet */}
          <Sheet
            open={consultOpen}
            onClose={() => setConsultOpen(false)}
            title="Diagnosis"
            footer={<Button title="Save diagnosis" icon="save-outline" onPress={() => saveConsult.mutate()} loading={saveConsult.isPending} />}
          >
            <Field label="Diagnosis"><Input value={c.diagnosis} onChangeText={(t) => setC({ ...c, diagnosis: t })} multiline maxLength={1000} placeholder="e.g. Lumbar disc prolapse L4–L5" /></Field>
            <ErrorBox error={saveConsult.error} />
          </Sheet>
        </>
      ) : null}
    </Screen>
  );
}

/** Cancel-a-visit form. Mounted only while open, so its reason and messages start empty each time. */
function CancelVisitCard({ id, onClose }: { id: string; onClose: () => void }) {
  const [reason, setReason] = useState("");
  const cancel = useAction(() => api.post(`/appointments/${id}/cancel`, { reason: reason.trim() }), { refresh: ["appointments"], onSuccess: onClose });
  // The API wants a reason of at least 2 characters.
  const v = useValidation({ reason: minLen(reason, 2, "Reason") }, fieldErrors(cancel.error));
  return (
    <Card>
      <H2>Cancel this visit?</H2>
      <Field label="Reason" required error={v.err("reason")}>
        <Input value={reason} onChangeText={setReason} onBlur={() => v.mark("reason")} invalid={!!v.err("reason")} multiline maxLength={300} placeholder="e.g. patient unwell" />
      </Field>
      <ErrorBox error={cancel.error} />
      <FormProblem show={v.showSummary} />
      <Button title="Yes, cancel" variant="danger" onPress={() => v.attempt(() => cancel.mutate())} loading={cancel.isPending} />
      <Button title="Keep appointment" variant="ghost" onPress={onClose} />
    </Card>
  );
}

/**
 * Edit a booking (visit type, treatment plan, notes). The parent gives it a new key every time it is opened, so the
 * form and its validation messages always start fresh. A therapy session needs a treatment plan.
 */
function EditAppointmentSheet({ a, open, canEditBooking, canChangeType, onClose }: { a: Detail; open: boolean; canEditBooking: boolean; canChangeType: boolean; onClose: () => void }) {
  const startPlanId = a.treatmentPlan ? a.treatmentPlan.id : "";
  const [form, setForm] = useState<{ type: AppointmentType; planId: string; notes: string }>({ type: a.type, planId: startPlanId, notes: a.notes ?? "" });
  const plans = useActivePlans(open && canEditBooking ? a.patient.id : undefined);
  const hasPlans = !!plans.data && plans.data.length > 0;
  const saveAppt = useAction(
    () =>
      api.patch(`/appointments/${a.id}`, {
        notes: form.notes.trim() || null,
        // Only an admin changes the visit type (the API checks too); others can still change the plan.
        ...(canEditBooking ? { ...(canChangeType ? { type: form.type } : {}), treatmentPlanId: form.type === "INITIAL_CONSULTATION" ? null : form.planId || null } : {}),
      }),
    { refresh: ["appointments"], onSuccess: onClose },
  );

  const needsPlan = canEditBooking && form.type === "THERAPY_SESSION";
  const errors = { treatmentPlanId: needsPlan ? (hasPlans ? choose(form.planId, "a treatment plan") : "No active plan: create one first") : undefined };
  const v = useValidation(errors, fieldErrors(saveAppt.error));
  const started = !["SCHEDULED", "CONFIRMED"].includes(a.status);

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={`Edit ${a.appointmentNo}`}
      footer={
        <View style={{ gap: space.sm }}>
          <FormProblem show={v.showSummary} />
          <Button title="Save changes" icon="save-outline" onPress={() => v.attempt(() => saveAppt.mutate())} loading={saveAppt.isPending} />
        </View>
      }
    >
      {canEditBooking ? (
        <>
          {canChangeType ? (
            <Field label="Visit type">
              <Chips<AppointmentType> value={form.type} onChange={(t) => setForm({ ...form, type: t })} options={EDIT_TYPES} />
            </Field>
          ) : (
            <Muted style={{ fontSize: 12 }}>Visit type: {EDIT_TYPES.find((t) => t.value === form.type)?.label ?? form.type} · only an admin can change it.</Muted>
          )}
          {form.type !== "INITIAL_CONSULTATION" ? (
            plans.isLoading ? (
              <Loading />
            ) : (
              <SelectField
                label="Treatment plan"
                required={needsPlan}
                error={v.err("treatmentPlanId")}
                value={form.planId}
                onChange={(p) => setForm({ ...form, planId: p })}
                placeholder={hasPlans ? "Select plan" : "No active plan"}
                disabled={!hasPlans}
                options={[
                  ...(form.type === "THERAPY_SESSION" ? [] : [{ value: "", label: "None" }]),
                  ...(plans.data ?? []).map((p) => ({ value: p.id, label: p.title, hint: p.therapist.user.name })),
                ]}
              />
            )
          ) : null}
        </>
      ) : (
        <Muted style={{ fontSize: 12 }}>
          {a.type === "HOME_VISIT" ? "Home visit type can't be changed." : started ? "Type and plan are locked once the visit has started." : a.consultation ? "Type and plan are locked: consultation notes exist." : "Only notes can be edited."}
        </Muted>
      )}
      <Field label="Notes">
        <Input value={form.notes} onChangeText={(t) => setForm({ ...form, notes: t })} multiline maxLength={1000} placeholder="Notes for this visit" />
      </Field>
      <ErrorBox error={saveAppt.error} />
    </Sheet>
  );
}

/** A bill this visit is on: its number, status and amount, with a button to open (and edit) it. */
function BillCard({ bill }: { bill: { id: string; invoiceNo: string; status: string; totalAmount: string; dueAmount: string } }) {
  const draft = bill.status === "DRAFT";
  const owing = !draft && Number(bill.dueAmount) > 0 && ["ISSUED", "PARTIALLY_PAID"].includes(bill.status);
  return (
    <Card gold={draft}>
      <Row style={{ justifyContent: "space-between" }}>
        <H2>Bill</H2>
        <Badge status={bill.status} />
      </Row>
      <Row style={{ justifyContent: "space-between" }}>
        <Muted style={{ fontSize: 12 }}>{bill.invoiceNo}</Muted>
        <Text weight="bold" style={{ fontSize: 18, color: colors.navy700 }}>{inr(bill.totalAmount)}</Text>
      </Row>
      {draft ? <Muted style={{ fontSize: 12 }}>Drafted when this visit was booked. Check the amount, edit it if needed, then issue it.</Muted> : null}
      {owing ? <Muted style={{ fontSize: 12, color: colors.danger }}>Due {inr(bill.dueAmount)}</Muted> : null}
      <Button
        title={draft ? "Check & edit bill" : "Open bill"}
        variant={draft ? "gold" : "ghost"}
        icon={draft ? "create-outline" : "receipt-outline"}
        onPress={() => router.push({ pathname: "/invoice/[id]", params: { id: bill.id } })}
      />
    </Card>
  );
}

function NoteLine({ k, v }: { k: string; v: string }) {
  return (
    <View style={{ marginTop: 4 }}>
      <Muted style={{ fontSize: 12 }}>{k}</Muted>
      <Text>{v}</Text>
    </View>
  );
}

/** The plan that came out of the consultation; opens the plan. */
function PlanLink({ id, title }: { id: string; title: string }) {
  return (
    <Pressable onPress={() => router.push({ pathname: "/plan/[id]", params: { id } })} accessibilityRole="button">
      <KeyValue k="Plan" v={`${title} ›`} vStyle={{ color: colors.gold700 }} />
    </Pressable>
  );
}
