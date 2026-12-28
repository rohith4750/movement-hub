import Ionicons from "@expo/vector-icons/Ionicons";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { clock12, DobAgeFields, RegularPhysioField, useOwnTherapistId } from "@/components/form";
import { CategoryBadge, VisitLine } from "@/components/patient-visits";
import { MultiDateCalendar } from "@/components/multi-date-calendar";
import { slotStyles, SlotLegend } from "@/components/slot-legend";
import { isSundayDate, MonthDateStrip, PhysioPickCard, SlotTimelinePicker } from "@/components/slot-timeline-picker";
import { Badge, Button, Card, Chips, Empty, ErrorBox, Field, FormProblem, H2, Input, KeyValue, Loading, Muted, Row, Screen, Text, TopBar } from "@/components/ui";
import { api, ApiError, fieldErrors } from "@/lib/api";
import { hasRole, useAuth } from "@/lib/auth";
import { addDays, ageFrom, date, dayParts, fullName, hhmm, label, time, today } from "@/lib/format";
import { useActivePlans, useAppointment, usePatient, useTherapists } from "@/lib/queries";
import { qk } from "@/lib/query-keys";
import { refresh, useAction } from "@/lib/refresh";
import { PATIENT_TYPES, type AppointmentType, type AvailabilityRow, type PatientListItem, type PatientPackage, type PatientType } from "@/lib/types";
import { choose, minLen, phoneProblem, useValidation } from "@/lib/validation";
import { colors, radius, space } from "@/theme";

// In the clinic's order. A patient gets one First Consultation, so it's hidden once they have one.
const TYPES: { value: AppointmentType; label: string; hint: string }[] = [
  { value: "INITIAL_CONSULTATION", label: "First Consultation", hint: "Assessment and treatment plan" },
  { value: "THERAPY_SESSION", label: "Therapy session (In Hub)", hint: "Treatment at the clinic under a plan" },
  { value: "HOME_VISIT", label: "Home Visit", hint: "Treatment at the patient's address" },
  { value: "FOLLOW_UP_CONSULTATION", label: "Follow up", hint: "Review progress" },
];
const DAYS = 14;

type Weekday = "MON" | "TUE" | "WED" | "THU" | "FRI" | "SAT" | "SUN";
/** "HH:mm" ↔ minutes after midnight. */
const toMin = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));
const fromMin = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
/** A clinic (IST) date and time as an instant. */
const atClinic = (d: string, hm: string) => new Date(`${d}T${hm}:00+05:30`).toISOString();
/** 90 → "1 hr 30 min". */
const lengthText = (m: number) => [m >= 60 ? `${Math.floor(m / 60)} hr` : "", m % 60 ? `${m % 60} min` : ""].filter(Boolean).join(" ");
const DAY_START = "06:00";
const DAY_END = "21:00";

const WEEKDAYS: { value: Weekday; label: string }[] = [
  { value: "MON", label: "Mon" },
  { value: "TUE", label: "Tue" },
  { value: "WED", label: "Wed" },
  { value: "THU", label: "Thu" },
  { value: "FRI", label: "Fri" },
  { value: "SAT", label: "Sat" },
  { value: "SUN", label: "Sun" },
];
const DAY_CODES: Weekday[] = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
/** Whole days from one YYYY-MM-DD to another. */
const dayDiff = (a: string, b: string) => Math.round((new Date(`${b}T12:00:00Z`).getTime() - new Date(`${a}T12:00:00Z`).getTime()) / 86_400_000);
const dayCode = (d: string) => DAY_CODES[new Date(`${d}T12:00:00Z`).getUTCDay()];

type Preview = { items: { date: string; startAt: string; slotId: string | null; ok: boolean; reason: string | null }[]; available: number; packageRemaining: number | null };

type Step = "patient" | "visit" | "details" | "time" | "confirm";
const STEP_LABEL: Record<Step, string> = { patient: "Patient", visit: "Visit", details: "Details", time: "Date & time", confirm: "Confirm" };

/**
 * Staff booking as a step-by-step flow: Patient → Visit → Details (only when the visit type needs it)
 * → Date & time → Confirm. Every step moves forward on its own once its choice is made, and anything
 * missing (new patient, treatment plan, home address) can be added right here — no dead ends.
 * Opened with ?patientId=… from a patient, ?reschedule=<appointmentId> to move a visit, or
 * ?walkIn=1 for a patient who is at the clinic now (today only, checked in as it's booked).
 */
export default function Book() {
  const qc = useQueryClient();
  const user = useAuth((s) => s.user);
  const params = useLocalSearchParams<{ reschedule?: string; patientId?: string; type?: string; walkIn?: string; therapistId?: string; date?: string }>();
  const rescheduleId = typeof params.reschedule === "string" ? params.reschedule : undefined;
  const fixedPatient = typeof params.patientId === "string" ? params.patientId : undefined;
  const walkInChoice = params.walkIn === "1";
  const [slotGone, setSlotGone] = useState<string | null>(null);

  const original = useAppointment(rescheduleId);

  const [search, setSearch] = useState("");
  const [patientChoice, setPatientChoice] = useState<string | null>(null);
  const [typeChoice, setTypeChoice] = useState<AppointmentType | null>(null);
  const [planChoice, setPlanChoice] = useState<string | null>(null);
  const [pkgChoice, setPkgChoice] = useState<string | null>(null);
  const [addressChoice, setAddressChoice] = useState<string | null>(null);
  const [therapistChoice, setTherapistChoice] = useState<string | null>(typeof params.therapistId === "string" ? params.therapistId : null);
  const [dayChoice, setDayChoice] = useState<string | null>(typeof params.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(params.date) ? params.date : null);
  // The visit's time, picked on a clock (From → To). The booking makes the physio's slot for exactly that time, so
  // physios don't have to add free time first.
  const [fromChoice, setFromChoice] = useState<string | null>(null);
  const [toChoice, setToChoice] = useState<string | null>(null);
  const [showSlotList, setShowSlotList] = useState(false);
  // A moved visit keeps its length when a new From is picked; a new one defaults to 1 hour.
  const originalLen = original.data ? Math.round((new Date(original.data.endAt).getTime() - new Date(original.data.startAt).getTime()) / 60_000) : 0;
  const defaultLen = originalLen >= 15 && originalLen <= 240 ? originalLen : 60;
  // A therapy series: "weekly" repeats chosen weekdays for N weeks; "dates" lets staff tap the exact dates on a calendar.
  const [mode, setMode] = useState<"once" | "weekly" | "dates">("once");
  const [pickedDates, setPickedDates] = useState<string[] | null>(null);
  const [repeatDays, setRepeatDays] = useState<Weekday[] | null>(null);
  const [weeksChoice, setWeeksChoice] = useState<number | null>(null);
  const [notes, setNotes] = useState("");
  const [registering, setRegistering] = useState(false);
  const [addingAddress, setAddingAddress] = useState(false);

  const patientId = original.data?.patient.id ?? fixedPatient ?? patientChoice ?? "";
  const patient = usePatient(patientId || undefined);
  const hadFirst = !!patient.data && !!patient.data.hasFirstConsultation;
  // A Home Visit patient (patient type Home, or First Consultation done at home) gets Home Visit picked for them. The
  // list keeps the same order for everyone: First Consultation, Therapy session (In Hub), Home Visit, Follow up.
  const atHome = !!patient.data && (patient.data.patientType === "HOME" || !!patient.data.treatedAtHome);
  // First Consultation only once per patient. Before it, a Home Visit is that consultation held at the patient's home.
  const typeOptions = (hadFirst ? TYPES.filter((t) => t.value !== "INITIAL_CONSULTATION") : TYPES).map((t) =>
    t.value !== "HOME_VISIT" ? t : !hadFirst ? { ...t, hint: "First consultation at the patient's home" } : atHome ? { ...t, hint: "This patient is treated at home" } : t,
  );
  const initialType = typeOptions.some((t) => t.value === params.type) ? (params.type as AppointmentType) : atHome ? "HOME_VISIT" : null;
  const typePicked = original.data?.type ?? typeChoice ?? initialType;
  const type: AppointmentType = typePicked ?? "INITIAL_CONSULTATION";
  const isConsult = type === "INITIAL_CONSULTATION";
  // A home visit for a patient with no First Consultation yet IS their First Consultation, at home: slot → diagnosis →
  // treatment → price, exactly as in the hub. After that, home visits are treatment under the plan.
  const homeConsult = type === "HOME_VISIT" && !!patient.data && !hadFirst && !rescheduleId;
  // Hub and home visits are both treatment under a plan, with the same session steps.
  const needsPlan = type === "THERAPY_SESSION" || (type === "HOME_VISIT" && !homeConsult);
  const usesPackage = needsPlan;
  // Home visits are always planned ahead; a reschedule keeps the original's source.
  const walkIn = walkInChoice && !rescheduleId && type !== "HOME_VISIT";

  const patients = useQuery({
    queryKey: qk.patients.list("book", { search: search.trim() }),
    queryFn: () => api.page<PatientListItem>("/patients", { search: search.trim() || undefined, limit: 8 }),
    enabled: !patientId && !rescheduleId,
    placeholderData: keepPreviousData,
  });
  const plans = useActivePlans(!rescheduleId && patientId ? patientId : undefined);
  const pkgs = useQuery({
    queryKey: qk.patientPackages.activeFor(patientId),
    queryFn: () => api.page<PatientPackage>("/patient-packages", { patientId, status: "ACTIVE" }),
    select: (r) => r.data,
    enabled: !!patientId && !rescheduleId,
  });
  const therapists = useTherapists({ homeVisit: type === "HOME_VISIT" });

  const planList = useMemo(() => plans.data ?? [], [plans.data]);
  // Treatment visits run under a plan, and only the First Consultation (diagnosis → treatment) makes one. Until it is
  // saved, therapy sessions and home treatment can't be booked: the screen says so instead of reaching a dead end.
  const noPlan = !rescheduleId && !!patientId && !plans.isLoading && planList.length === 0;
  const blockedType = (t: AppointmentType) => noPlan && (t === "THERAPY_SESSION" || (t === "HOME_VISIT" && hadFirst));
  const openPatient = () => router.push({ pathname: "/patient/[id]", params: { id: patientId } });
  const pkgList = useMemo(() => pkgs.data ?? [], [pkgs.data]);
  const addresses = useMemo(() => patient.data?.addresses ?? [], [patient.data]);
  const planId = isConsult || homeConsult ? "" : planChoice ?? (planList.length === 1 ? planList[0].id : "");
  const plan = planList.find((p) => p.id === planId);
  const packageId = !usesPackage ? "" : pkgChoice ?? (needsPlan && pkgList.length === 1 ? pkgList[0].id : "");
  const addressId = addressChoice ?? (addresses.find((a) => a.isDefault) ?? addresses[0])?.id ?? "";
  const ownTherapistId = useOwnTherapistId();
  // Default physio: the plan's physio, then the patient's regular physio, then (for a physio booking) themselves.
  const wanted = therapistChoice ?? plan?.therapist.id ?? original.data?.therapist.id ?? patient.data?.primaryTherapist?.id ?? ownTherapistId ?? "";
  const therapistId = !wanted || (therapists.data ?? []).some((t) => t.id === wanted) ? wanted : "";

  /* ─────────── The visit's time ─────────── */

  const day = walkIn ? today() : dayChoice ?? today();
  const nowHm = hhmm(new Date());
  // A walk-in starts now (rounded down to 5 minutes).
  const fromTime = fromChoice ?? (walkIn ? fromMin(Math.max(toMin(DAY_START), Math.floor(toMin(nowHm) / 5) * 5)) : "");
  const toTime = toChoice ?? (fromTime ? fromMin(Math.min(toMin(fromTime) + defaultLen, toMin(DAY_END))) : "");
  const minutes = fromTime && toTime ? toMin(toTime) - toMin(fromTime) : 0;
  const physio = (therapists.data ?? []).find((t) => t.id === therapistId);
  const isToday = day === today();
  const timeErrors = {
    physio: !therapistId ? "Choose the physio" : undefined,
    from: !fromTime
      ? "Pick the start time"
      : fromTime < DAY_START || fromTime >= DAY_END
        ? "Between 6:00 AM and 9:00 PM"
        : isToday && !walkIn && fromTime <= nowHm
          ? "This time has already passed"
          : undefined,
    to: !toTime
      ? "Pick the end time"
      : minutes < 15
        ? "At least 15 minutes after From"
        : minutes > 240
          ? "A visit is at most 4 hours"
          : toTime > DAY_END
            ? "By 9:00 PM"
            : isToday && toTime <= nowHm
              ? "This time has already passed"
              : undefined,
  };
  const tv = useValidation(timeErrors);
  const slot =
    therapistId && !timeErrors.physio && !timeErrors.from && !timeErrors.to
      ? { therapistId, therapist: physio?.user.name ?? "", date: day, from: fromTime, to: toTime, startAt: atClinic(day, fromTime), endAt: atClinic(day, toTime) }
      : null;
  const at = slot ? { therapistId: slot.therapistId, date: slot.date, from: slot.from, to: slot.to } : null;
  const whenText = slot ? `${clock12(slot.from)} – ${clock12(slot.to)}` : "";

  // Pass session length (default 60 min) so the server returns sliding 1-hour windows starting every 30 min
  // (06:00–07:00, 06:30–07:30, ..., 20:00–21:00) and automatically marks overlapping starts as blocked.
  const windowMinutes = minutes >= 15 && minutes <= 240 ? minutes : defaultLen;

  const summary = useQuery({
    queryKey: qk.availabilitySummary({ type, therapistId, minutes: windowMinutes }),
    queryFn: () => api.get<{ date: string; free: number; holiday?: string | null }[]>("/availability/summary", { from: today(), days: DAYS, type, therapistId: therapistId || undefined, minutes: windowMinutes }),
    enabled: !walkIn,
  });
  const avail = useQuery({
    queryKey: qk.availability({ day, type, walkIn, minutes: windowMinutes }),
    queryFn: () => api.get<AvailabilityRow[]>("/availability", { date: day, type, walkIn: walkIn ? "true" : undefined, minutes: windowMinutes }),
    // Times fill up while the front desk is choosing: keep this list current.
    refetchInterval: 60_000,
  });
  const selectedAvailRow = (avail.data ?? []).find((r) => r.therapistId === therapistId);
  const selectedHoliday = summary.data?.find((x) => x.date === day)?.holiday ?? selectedAvailRow?.holiday ?? null;
  const boardRows = (avail.data ?? []).filter((t) => (!therapistId || t.therapistId === therapistId) && (t.slots.length || t.taken?.length || t.overlapBlocked?.length));

  // If the user hasn't picked a start time yet, show the first free slot (or next 30-min mark / 06:00)
  // so the timeline pointer bracket is immediately visible and interactive.
  const effectiveFrom = fromTime || (selectedAvailRow?.slots[0] ? hhmm(selectedAvailRow.slots[0].startAt) : day === today() ? fromMin(Math.min(toMin(DAY_END) - windowMinutes, Math.max(toMin(DAY_START), Math.ceil(toMin(nowHm) / 30) * 30))) : DAY_START);

  const changeDuration = (nextLen: number) => {
    const baseFrom = effectiveFrom;
    const clampedFrom = Math.min(toMin(baseFrom), toMin(DAY_END) - nextLen);
    const startHm = fromMin(Math.max(toMin(DAY_START), clampedFrom));
    setFromChoice(startHm);
    setToChoice(fromMin(Math.min(toMin(startHm) + nextLen, toMin(DAY_END))));
    tv.mark("from");
    tv.mark("to");
    setSlotGone(null);
  };

  const physioStatusForWindow = (tId: string): "free" | "busy" | "leave" => {
    const r = (avail.data ?? []).find((x) => x.therapistId === tId);
    if (!r) return "free";
    if (r.onLeave) return "leave";
    const sMin = toMin(effectiveFrom);
    const eMin = sMin + windowMinutes;
    const hit = (r.taken ?? []).some((tk) => {
      const a = toMin(hhmm(tk.startAt));
      const b = toMin(hhmm(tk.endAt));
      return sMin < b && eMin > a;
    });
    return hit ? "busy" : "free";
  };

  /* ─────────── Steps ─────────── */

  // Details are needed only when the visit type has something to choose (plan, package, address).
  const needsDetails = !rescheduleId && !isConsult;
  const steps: Step[] = rescheduleId ? ["time", "confirm"] : [...(fixedPatient ? [] : (["patient"] as Step[])), "visit", ...(needsDetails ? (["details"] as Step[]) : []), "time", "confirm"];
  const [stepState, setStep] = useState<Step>(rescheduleId ? "time" : fixedPatient ? "visit" : "patient");
  const step: Step = steps.includes(stepState) ? stepState : steps[0];
  const index = steps.indexOf(step);
  const next = () => setStep(steps[Math.min(index + 1, steps.length - 1)]);
  const back = () => (index > 0 ? setStep(steps[index - 1]) : router.canGoBack() ? router.back() : router.replace("/appointments"));

  const detailsProblem = needsPlan && !planId
    ? "Therapy sessions need an active treatment plan"
    : type === "HOME_VISIT" && !addressId
      ? "Add the patient's address for the home visit"
      : null;

  const missing = !rescheduleId && !patientId
    ? "Choose the patient"
    : !rescheduleId && detailsProblem
      ? detailsProblem
      : !slot
        ? "Choose a date and time"
        : null;

  // A different physio, day or visit type: pick the time again.
  const resetSlot = () => {
    setFromChoice(null);
    setToChoice(null);
    tv.reset();
  };

  /* ─────────── Repeat weekly (therapy sessions) ─────────── */

  // Hub sessions and home visits book a series the same way (weekly, or picked dates).
  const canRepeat = !rescheduleId && !walkIn && (type === "THERAPY_SESSION" || type === "HOME_VISIT") && !homeConsult && !!planId;
  const repeating = canRepeat && mode !== "once" && !!slot;
  const days: Weekday[] = repeatDays ?? (slot ? [dayCode(slot.date)] : []);
  const defaultWeeks = plan ? Math.min(12, Math.max(1, Math.ceil(plan.prescribedSessions / Math.max(1, plan.frequencyPerWeek)))) : 4;
  const weeks = weeksChoice ?? defaultWeeks;

  // Pick dates: the chosen time starts the list; staff add or remove days on the calendar (up to 12 weeks ahead).
  const picked = (pickedDates ?? (slot ? [slot.date] : [])).slice().sort();
  const pickMin = today();
  const pickMax = addDays(pickMin, 83);
  const togglePicked = (ymd: string) => setPickedDates(picked.includes(ymd) ? picked.filter((x) => x !== ymd) : [...picked, ymd]);
  const byDates = mode === "dates";
  // The availability check works on a weekday + weeks range. For hand-picked dates ask about every day from the first
  // to the last chosen one (the server allows up to 12 weeks) and keep only the dates that were tapped.
  const spanWeeks = picked.length ? Math.min(12, Math.max(1, Math.ceil((dayDiff(picked[0], picked[picked.length - 1]) + 1) / 7))) : 1;
  const query = byDates
    ? { from: picked[0], weekdays: WEEKDAYS.map((d) => d.value), weeks: spanWeeks }
    : { from: slot?.date, weekdays: days, weeks };
  // Each date of the series gets the same From → To with the same physio; the check says which dates are clear.
  const preview = useQuery({
    queryKey: qk.recurringPreview({ patientId, therapistId: slot?.therapistId, time: slot?.from, end: slot?.to, from: query.from, days: query.weekdays.join(","), weeks: query.weeks, packageId }),
    queryFn: () =>
      api.post<Preview>("/appointments/recurring/preview", {
        patientId,
        therapistId: slot!.therapistId,
        time: slot!.from,
        end: slot!.to,
        from: query.from,
        weekdays: query.weekdays,
        weeks: query.weeks,
        patientPackageId: packageId || undefined,
      }),
    enabled: repeating && (byDates ? picked.length > 0 : days.length > 0),
  });
  const previewItems = (preview.data?.items ?? []).filter((i) => !byDates || picked.includes(i.date));

  const repeatDates = previewItems.filter((i) => i.ok).map((i) => i.date);
  const toggleDay = (d: Weekday) => setRepeatDays(days.includes(d) ? days.filter((x) => x !== d) : [...days, d]);

  const book = useAction(
    async (): Promise<string> => {
      if (!slot || !at) throw new Error("Choose a time");
      if (rescheduleId) return (await api.post<{ id: string }>(`/appointments/${rescheduleId}/reschedule`, { at })).id;
      if (repeating) {
        if (!repeatDates.length) throw new Error("No free dates in this series");
        const list = await api.post<{ id: string }[]>("/appointments/recurring", {
          patientId,
          treatmentPlanId: planId,
          patientPackageId: packageId || undefined,
          visits: repeatDates.map((d) => ({ ...at, date: d })),
          notes: notes.trim() || undefined,
          type,
          ...(type === "HOME_VISIT" ? { addressId } : {}),
        });
        return list[0].id;
      }
      const base = { patientId, at, treatmentPlanId: planId || undefined, patientPackageId: packageId || undefined, notes: notes.trim() || undefined };
      if (type === "HOME_VISIT") return (await api.post<{ appointmentId: string }>("/home-visits", { ...base, addressId, ...(homeConsult ? { type: "INITIAL_CONSULTATION" } : {}) })).appointmentId;
      return (await api.post<{ id: string }>("/appointments", { ...base, type, source: walkIn ? "WALK_IN" : "SCHEDULED" })).id;
    },
    {
      refresh: ["appointments"],
      // A First Consultation opens its consultation page (Diagnosis & treatment plan) and a reschedule goes back to the
      // visit; any other booking goes back to the patient's file (not to payment).
      onSuccess: (id) =>
        rescheduleId || type === "INITIAL_CONSULTATION" || homeConsult
          ? router.replace({ pathname: "/appointment/[id]", params: { id } })
          : router.dismissTo({ pathname: "/patient/[id]", params: { id: patientId } }),
      // Someone else took the time while we were confirming: show fresh times and go back a step.
      onError: (e) => {
        if (e instanceof ApiError && (e.code === "SLOT_UNAVAILABLE" || e.code === "SLOT_IN_PAST" || e.code === "THERAPIST_ON_LEAVE")) {
          setSlotGone(`${e.message} Please pick another time.`);
          void refresh(qc, "appointments");
          setStep("time");
        }
      },
    },
  );

  // The Details step: a therapy session needs a treatment plan and a home visit needs an address. Shown next to the
  // field once Next is pressed, instead of a greyed-out button.
  const detailsErrors = {
    plan: needsPlan ? choose(planId, "a treatment plan") : undefined,
    address: type === "HOME_VISIT" && !addressId ? "Add the patient's address" : undefined,
  };
  const v = useValidation(detailsErrors);

  if (!hasRole(user, "ADMIN", "RECEPTIONIST")) {
    return (
      <Screen edges={["top", "bottom"]}>
        <TopBar title="Book appointment" onBack={() => router.back()} />
        <Empty icon="lock-closed-outline" title="Reception or admin only" message="Ask the front desk to book or move appointments." />
      </Screen>
    );
  }

  return (
    <Screen edges={["top", "bottom"]}>
      <TopBar title={rescheduleId ? "Reschedule" : "Book appointment"} onBack={back} />

      {/* Progress: tap a finished step to go back to it */}
      <View style={styles.stepper}>
        {steps.map((st, i) => {
          const done = i < index;
          const on = i === index;
          return (
            <Pressable key={st} disabled={!done} onPress={() => setStep(st)} accessibilityRole="button" accessibilityState={{ selected: on }} style={styles.stepItem}>
              <View style={styles.stepTrack}>
                <View style={[styles.stepLine, i === 0 && { opacity: 0 }, (done || on) && styles.stepLineOn]} />
                <View style={[styles.stepDot, (on || done) && styles.stepDotOn]}>
                  {done ? (
                    <Ionicons name="checkmark" size={15} color={colors.navy950} />
                  ) : (
                    <Text weight="bold" style={{ fontSize: 13, color: on ? colors.navy950 : colors.muted }}>{i + 1}</Text>
                  )}
                </View>
                <View style={[styles.stepLine, i === steps.length - 1 && { opacity: 0 }, done && styles.stepLineOn]} />
              </View>
              <Text weight="semibold" style={{ fontSize: 11, color: on ? colors.navy800 : colors.muted }} numberOfLines={1}>{STEP_LABEL[st]}</Text>
            </Pressable>
          );
        })}
      </View>

      {rescheduleId && original.data ? (
        <Card style={{ backgroundColor: colors.navy50 }}>
          <Text weight="semibold">{fullName(original.data.patient)} · {label(original.data.type)}</Text>
          <Muted>Now: {date(original.data.startAt)}, {time(original.data.startAt)} with {original.data.therapist.user.name}</Muted>
        </Card>
      ) : null}

      {/* Chosen so far */}
      {!rescheduleId && step !== "patient" && patient.data ? (
        <Card style={{ backgroundColor: colors.navy50 }}>
          <Text weight="semibold">{fullName(patient.data)}{ageFrom(patient.data.dateOfBirth) !== null ? ` · ${ageFrom(patient.data.dateOfBirth)} yrs` : ""}</Text>
          <Muted style={{ fontSize: 12 }}>
            {patient.data.patientCode}
            {step !== "visit" && typePicked ? ` · ${label(type)}` : ""}
            {plan && step !== "details" ? ` · ${plan.title}` : ""}
            {walkIn && step !== "visit" ? " · Walk-in" : ""}
          </Muted>
        </Card>
      ) : null}

      {/* 1. Patient */}
      {step === "patient" ? (
        <Card>
          <H2>Who is the appointment for?</H2>
          {registering ? (
            <QuickPatientForm
              onCreated={(id) => {
                setRegistering(false);
                setPatientChoice(id);
                setStep("visit");
              }}
              onCancel={() => setRegistering(false)}
            />
          ) : (
            <>
              <Input value={search} onChangeText={setSearch} placeholder="Search name, phone or MH-P code" autoCorrect={false} />
              {patients.isLoading ? (
                <Loading />
              ) : (
                (patients.data?.data ?? []).map((p) => (
                  <Pressable
                    key={p.id}
                    onPress={() => {
                      setPatientChoice(p.id);
                      setPlanChoice(null);
                      setPkgChoice(null);
                      setAddressChoice(null);
                      setTherapistChoice(null);
                      resetSlot();
                      setStep("visit");
                    }}
                    accessibilityRole="button"
                    style={styles.pick}
                  >
                    <View style={{ flex: 1, gap: 2 }}>
                      <Row style={{ justifyContent: "space-between" }}>
                        <Text weight="semibold" style={{ flex: 1 }} numberOfLines={1}>{fullName(p)}</Text>
                        <CategoryBadge visits={p.visits} />
                      </Row>
                      <Muted style={{ fontSize: 12 }}>{p.patientCode}{ageFrom(p.dateOfBirth) !== null ? ` · ${ageFrom(p.dateOfBirth)} yrs` : ""}{p.primaryTherapist ? ` · ${p.primaryTherapist.user.name}` : ""}</Muted>
                      <VisitLine visits={p.visits} />
                    </View>
                  </Pressable>
                ))
              )}
              {patients.data?.data.length === 0 ? <Muted style={{ fontSize: 12 }}>No patient found.</Muted> : null}
              <Button title="Register new patient" variant="ghost" icon="person-add-outline" onPress={() => setRegistering(true)} />
            </>
          )}
        </Card>
      ) : null}

      {/* 2. Visit type — picking one moves on */}
      {step === "visit" ? (
        <Card>
          <H2>What kind of visit?</H2>
          {typeOptions.map((t) => {
            const on = typePicked === t.value;
            const blocked = blockedType(t.value);
            return (
              <Pressable
                key={t.value}
                disabled={blocked}
                onPress={() => {
                  setTypeChoice(t.value);
                  setTherapistChoice(null);
                  setDayChoice(null);
                  resetSlot();
                  v.reset(); // a different visit type needs different details: start the Details step without old messages
                  setStep(t.value === "INITIAL_CONSULTATION" ? "time" : "details");
                }}
                accessibilityRole="button"
                accessibilityState={{ selected: on, disabled: blocked }}
                style={[styles.typeRow, on && !blocked && styles.typeOn, blocked && { opacity: 0.5 }]}
              >
                <View style={{ flex: 1 }}>
                  <Text weight="semibold" style={{ color: colors.navy700 }}>{t.label}</Text>
                  <Muted style={{ fontSize: 12 }}>{blocked ? "Needs a treatment plan: finish the First Consultation first" : t.hint}</Muted>
                </View>
                {blocked ? null : <Text style={{ color: colors.gold700, fontSize: 18 }}>›</Text>}
              </Pressable>
            );
          })}
          {noPlan && hadFirst ? (
            <View style={{ gap: space.sm }}>
              <Muted style={{ fontSize: 12 }}>
                {patient.data ? patient.data.firstName : "This patient"} has a First Consultation but no treatment plan yet. Open it from the patient&apos;s file and save the diagnosis and treatment; then therapy sessions can be booked.
              </Muted>
              <Button title="Open patient file" variant="ghost" icon="person-outline" onPress={openPatient} />
            </View>
          ) : null}
        </Card>
      ) : null}

      {/* 3. Details for this visit type */}
      {step === "details" ? (
        <Card>
          <H2>{label(type)} details</H2>

          {homeConsult ? (
            <Muted>This is the patient&apos;s First Consultation, at home. After booking: diagnosis, treatment and price, as in the clinic.</Muted>
          ) : (
            <Field label={`Treatment plan${needsPlan ? "" : " (optional)"}`} required={needsPlan} error={v.err("plan")}>
              {plans.isLoading ? (
                <Loading />
              ) : (
                <View style={{ gap: space.sm }}>
                  {planList.length ? (
                    <Chips
                      value={planId}
                      onChange={(v) => {
                        setPlanChoice(v);
                        setTherapistChoice(null);
                        resetSlot();
                      }}
                      options={[...(needsPlan ? [] : [{ value: "", label: "None" }]), ...planList.map((p) => ({ value: p.id, label: `${p.title} · ${p.therapist.user.name}` }))]}
                    />
                  ) : (
                    // One appointment, one plan: plans come only from the First Consultation.
                    <Muted style={{ fontSize: 12 }}>No active treatment plan yet. It&apos;s created in the patient&apos;s First Consultation.</Muted>
                  )}
                </View>
              )}
            </Field>
          )}

          {usesPackage && pkgList.length ? (
            <Field label="Payment">
              <Chips value={packageId} onChange={setPkgChoice} options={[{ value: "", label: "Pay per visit" }, ...pkgList.map((p) => ({ value: p.id, label: `${p.package.name} · ${p.remainingSessions} left` }))]} />
            </Field>
          ) : null}

          {type === "HOME_VISIT" ? (
            <Field label="Visit address" required error={addingAddress ? undefined : v.err("address")}>
              {addingAddress ? (
                <QuickAddressForm
                  patientId={patientId}
                  onCreated={(id) => {
                    setAddingAddress(false);
                    setAddressChoice(id);
                  }}
                  onCancel={() => setAddingAddress(false)}
                />
              ) : (
                <View style={{ gap: space.sm }}>
                  {addresses.length ? (
                    <Chips value={addressId} onChange={setAddressChoice} options={addresses.map((a) => ({ value: a.id, label: `${a.label}: ${a.line1}` }))} />
                  ) : (
                    <Muted style={{ fontSize: 12 }}>No address on file yet.</Muted>
                  )}
                  <Button title="Add address" variant="ghost" small icon="location-outline" onPress={() => setAddingAddress(true)} />
                </View>
              )}
            </Field>
          ) : null}

          {!addingAddress ? (
            <>
              <FormProblem show={v.showSummary} />
              {needsPlan && noPlan ? (
                <Button title="Open patient file" variant="ghost" icon="person-outline" onPress={openPatient} />
              ) : (
                <Button title="Next: date & time" icon="arrow-forward-outline" onPress={() => v.attempt(next)} />
              )}
            </>
          ) : null}
        </Card>
      ) : null}

      {/* 4. Playo-style timeline slot picker in Movement Hub branding */}
      {step === "time" ? (
        <View style={{ gap: space.md }}>
          <View style={styles.timeHeader}>
            <H2>{rescheduleId ? "New date & time" : "Select Slots"}</H2>
            <View style={styles.visitPill}>
              <Text weight="semibold" style={{ fontSize: 12, color: colors.navy800 }}>{label(type)}</Text>
            </View>
          </View>
          {walkIn ? (
            <Card style={{ backgroundColor: colors.gold100, borderColor: colors.creamBorder, paddingVertical: space.sm }}>
              <Muted style={{ fontSize: 12, color: colors.gold700 }}>Today only · The patient is checked in as soon as you book.</Muted>
            </Card>
          ) : null}
          {slotGone ? (
            <Card style={{ backgroundColor: colors.warningBg, borderColor: colors.warning, paddingVertical: space.sm }}>
              <Muted style={{ fontSize: 12, color: colors.warning }}>{slotGone}</Muted>
            </Card>
          ) : null}

          {walkIn ? null : (
            <MonthDateStrip
              days={summary.data ?? Array.from({ length: DAYS }, (_, i) => ({ date: addDays(today(), i), free: 0 }))}
              selected={day}
              onSelect={(d) => {
                setDayChoice(d);
                setSlotGone(null);
              }}
            />
          )}

          <SlotTimelinePicker
            day={day}
            fromTime={effectiveFrom}
            duration={windowMinutes}
            availabilityRow={selectedAvailRow}
            onChangeFrom={(v) => {
              setFromChoice(v);
              setToChoice(fromMin(Math.min(toMin(v) + windowMinutes, toMin(DAY_END))));
              tv.mark("from");
              setSlotGone(null);
            }}
            onChangeDuration={changeDuration}
          />

          <View style={{ gap: space.sm }}>
            <Text weight="bold" style={{ fontSize: 14, color: colors.navy900 }}>Physiotherapist</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm, paddingVertical: 2 }}>
              {(therapists.data ?? []).map((t) => {
                const row = (avail.data ?? []).find((x) => x.therapistId === t.id);
                return (
                  <PhysioPickCard
                    key={t.id}
                    name={t.user.name}
                    colorTag={t.colorTag}
                    isPlanPhysio={plan?.therapist.id === t.id}
                    selected={therapistId === t.id}
                    status={physioStatusForWindow(t.id)}
                    freeCount={row?.slots.length}
                    onPress={() => {
                      setTherapistChoice(t.id);
                      if (!fromChoice) {
                        setFromChoice(effectiveFrom);
                        setToChoice(fromMin(Math.min(toMin(effectiveFrom) + windowMinutes, toMin(DAY_END))));
                      }
                      setSlotGone(null);
                    }}
                  />
                );
              })}
            </ScrollView>
            {tv.err("physio") ? <Muted style={{ fontSize: 12, color: colors.danger }}>{tv.err("physio")}</Muted> : null}
          </View>

          <Card style={{ gap: space.sm }}>
            {minutes >= 15 ? (
              <Muted style={{ fontSize: 13, color: colors.navy800 }}>
                {lengthText(minutes)} · {clock12(fromTime)} – {clock12(toTime)}{physio ? ` with ${physio.user.name}` : ""} · {date(`${day}T06:00:00Z`)}
              </Muted>
            ) : (
              <Muted style={{ fontSize: 12 }}>Tap a 30-minute mark on the timeline above to choose your start time.</Muted>
            )}
            {isSundayDate(day) || selectedHoliday ? (
              <Muted style={{ fontSize: 12, color: colors.danger }}>
                {selectedHoliday ? `Clinic is closed for ${selectedHoliday}. Please pick another day.` : "Clinic is closed on Sundays. Please pick Mon–Sat."}
              </Muted>
            ) : tv.err("from") ?? tv.err("to") ? (
              <Muted style={{ fontSize: 12, color: colors.danger }}>{tv.err("from") ?? tv.err("to")}</Muted>
            ) : therapistId && fromTime && physioStatusForWindow(therapistId) !== "free" ? (
              <Muted style={{ fontSize: 12, color: colors.danger }}>
                {physioStatusForWindow(therapistId) === "leave"
                  ? "This physiotherapist is on leave today. Please pick another physio or date."
                  : "This slot overlaps an existing booking. Tap a green slot or adjust the duration."}
              </Muted>
            ) : null}
            <FormProblem show={tv.showSummary} />
            <Button
              title="Next: confirm"
              icon="arrow-forward-outline"
              onPress={() => {
                if (isSundayDate(day) || selectedHoliday) return;
                if (therapistId && fromTime && physioStatusForWindow(therapistId) !== "free") return;
                tv.attempt(() => { setRepeatDays(null); setPickedDates(null); next(); });
              }}
            />
          </Card>

          {/* The day so far is folded away so it doesn't repeat the timeline bar above */}
          {avail.isLoading ? (
            <Loading />
          ) : avail.error && !avail.data ? (
            <ErrorBox error={avail.error} onRetry={() => avail.refetch()} />
          ) : boardRows.length ? (
            <View style={{ gap: space.sm }}>
              <Button
                title={showSlotList ? "Hide slot list" : "Show slot list"}
                variant="ghost"
                small
                icon={showSlotList ? "chevron-up" : "chevron-down"}
                onPress={() => setShowSlotList((v) => !v)}
              />
              {showSlotList ? (
                <Card style={{ gap: space.sm }}>
                  <Text weight="semibold" style={{ fontSize: 13, color: colors.navy700 }}>The day so far</Text>
                  <SlotLegend />
                  {boardRows.map((t) => {
                    const cells = [
                      ...t.slots.map((s) => ({ key: s.slotId, startAt: s.startAt, endAt: s.endAt, state: "free" as const })),
                      ...(t.overlapBlocked ?? []).map((s) => ({ key: `ov-${s.startAt}`, startAt: s.startAt, endAt: s.endAt, state: "overlap" as const })),
                      ...(t.taken ?? []).map((s) => ({ key: `tk-${s.startAt}`, startAt: s.startAt, endAt: s.endAt, state: s.status === "BOOKED" ? ("booked" as const) : ("off" as const) })),
                    ].sort((a, b) => a.startAt.localeCompare(b.startAt));
                    return (
                      <View key={t.therapistId} style={{ gap: space.sm }}>
                        <Row gap={6}>
                          <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: t.colorTag ?? colors.gold500 }} />
                          <Text weight="semibold" style={{ flex: 1 }}>{t.therapistName}</Text>
                          {t.onLeave ? <Badge status="CANCELLED" text="On leave" /> : t.counts ? <Muted style={{ fontSize: 12 }}>{t.slots.length} open · {t.counts.booked} booked</Muted> : null}
                        </Row>
                        <View style={styles.slots}>
                          {cells.map((s) => {
                            const free = s.state === "free";
                            const on = free && t.therapistId === therapistId && hhmm(s.startAt) === fromTime;
                            const labelText = free || s.state === "overlap" ? `${time(s.startAt)}–${time(s.endAt)}` : time(s.startAt);
                            const stateWord = free ? "free" : s.state === "booked" ? "booked" : s.state === "overlap" ? "blocked (overlap)" : "unavailable";
                            return (
                              <Pressable
                                key={s.key}
                                disabled={!free}
                                onPress={() => {
                                  setTherapistChoice(t.therapistId);
                                  setFromChoice(hhmm(s.startAt));
                                  setToChoice(hhmm(s.endAt));
                                  setSlotGone(null);
                                }}
                                accessibilityRole="button"
                                accessibilityState={{ selected: on, disabled: !free }}
                                accessibilityLabel={`${labelText} ${stateWord}`}
                                style={[styles.slot, free ? slotStyles.free : s.state === "booked" ? slotStyles.booked : slotStyles.off, on && slotStyles.selected]}
                              >
                                <Text weight="semibold" style={{ fontSize: 12, color: on ? colors.white : free ? colors.navy700 : colors.muted, textDecorationLine: free ? "none" : "line-through" }}>{labelText}</Text>
                                {s.state === "overlap" ? <Text style={{ fontSize: 9, color: colors.muted }}>Blocked</Text> : null}
                              </Pressable>
                            );
                          })}
                        </View>
                      </View>
                    );
                  })}
                </Card>
              ) : null}
            </View>
          ) : null}
        </View>
      ) : null}

      {/* 5. Confirm */}
      {step === "confirm" ? (
        <Card gold>
          <H2>Confirm</H2>
          <KeyValue k="Patient" v={patient.data ? fullName(patient.data) : original.data ? fullName(original.data.patient) : "—"} />
          <KeyValue k="Visit" v={label(type)} />
          {!rescheduleId ? <KeyValue k="Source" v={walkIn ? "Walk-in (checked in on booking)" : "Booked ahead"} /> : null}
          {!rescheduleId && !isConsult && !homeConsult ? <KeyValue k="Plan" v={plan?.title ?? (needsPlan ? "Required" : "None")} /> : null}
          {type === "HOME_VISIT" && !rescheduleId ? <KeyValue k="Address" v={addresses.find((a) => a.id === addressId)?.line1 ?? "—"} /> : null}
          <KeyValue k="When" v={slot ? `${date(slot.startAt)}, ${whenText}` : "—"} />
          <KeyValue k="Physio" v={slot?.therapist ?? "—"} />
          {canRepeat && slot ? (
            <View style={{ gap: space.sm }}>
              <Chips<"once" | "weekly" | "dates">
                value={mode}
                onChange={setMode}
                options={[
                  { value: "once", label: "One visit" },
                  { value: "weekly", label: "Repeat weekly" },
                  { value: "dates", label: "Pick dates" },
                ]}
              />
              {byDates ? (
                <Field label={`Tap the dates you want · ${picked.length} selected`}>
                  <MultiDateCalendar selected={picked} onToggle={togglePicked} min={pickMin} max={pickMax} />
                </Field>
              ) : mode === "weekly" ? (
                <>
                  <Field label="On these days">
                    <View style={styles.multi}>
                      {WEEKDAYS.map((d) => {
                        const on = days.includes(d.value);
                        return (
                          <Pressable key={d.value} onPress={() => toggleDay(d.value)} accessibilityRole="checkbox" accessibilityState={{ checked: on }} style={[styles.dayChip, on && styles.dayChipOn]}>
                            <Text weight="semibold" style={{ fontSize: 13, color: on ? colors.white : colors.navy700 }}>{d.label}</Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </Field>
                  <Field label={`For ${weeks} week${weeks === 1 ? "" : "s"}`}>
                    <Row gap={space.sm}>
                      <Button title="−" variant="ghost" small onPress={() => setWeeksChoice(Math.max(1, weeks - 1))} disabled={weeks <= 1} />
                      <Text weight="bold" style={{ minWidth: 28, textAlign: "center", color: colors.navy700 }}>{weeks}</Text>
                      <Button title="+" variant="ghost" small onPress={() => setWeeksChoice(Math.min(12, weeks + 1))} disabled={weeks >= 12} />
                    </Row>
                  </Field>
                </>
              ) : null}
              {repeating ? (
                <>
                  <Muted style={{ fontSize: 12 }}>Every date is {whenText} with {slot.therapist}.</Muted>
                  {(byDates ? !picked.length : !days.length) ? (
                    <Muted style={{ fontSize: 12, color: colors.warning }}>{byDates ? "Pick at least one date." : "Pick at least one day."}</Muted>
                  ) : preview.isLoading ? (
                    <Loading label="Checking dates…" />
                  ) : preview.error && !preview.data ? (
                    <ErrorBox error={preview.error} onRetry={() => preview.refetch()} />
                  ) : preview.data ? (
                    <View style={{ gap: 4 }}>
                      {previewItems.map((i) => (
                        <Row key={i.date} style={{ justifyContent: "space-between" }}>
                          <Text style={{ color: i.ok ? colors.navy700 : colors.muted }}>{dayParts(i.date).weekday}, {date(i.startAt)}</Text>
                          {i.ok ? (
                            <Text weight="bold" style={{ color: colors.success }}>✓</Text>
                          ) : (
                            <Muted style={{ fontSize: 12, color: colors.warning, flexShrink: 1, textAlign: "right", marginLeft: space.sm }}>{i.reason}</Muted>
                          )}
                        </Row>
                      ))}
                      <Muted style={{ fontSize: 12 }}>{repeatDates.length} of {previewItems.length} dates are clear. Only those will be booked.</Muted>
                      {preview.data.packageRemaining !== null && repeatDates.length > preview.data.packageRemaining ? (
                        <Muted style={{ fontSize: 12, color: colors.warning }}>
                          The package has only {preview.data.packageRemaining} session{preview.data.packageRemaining === 1 ? "" : "s"} left — sessions beyond that will need to be paid per visit.
                        </Muted>
                      ) : null}
                    </View>
                  ) : null}
                </>
              ) : null}
            </View>
          ) : null}
          {!rescheduleId ? (
            <Field label="Notes (optional)">
              <Input value={notes} onChangeText={setNotes} multiline maxLength={500} placeholder="Reason for visit, special requests" />
            </Field>
          ) : null}
          <ErrorBox error={book.error} />
          {missing ? <Muted style={{ fontSize: 12, color: colors.warning }}>{missing}</Muted> : null}
          <Button
            title={rescheduleId ? "Move appointment" : repeating ? `Book ${repeatDates.length} session${repeatDates.length === 1 ? "" : "s"}` : "Confirm booking"}
            icon="checkmark-circle-outline"
            onPress={() => book.mutate()}
            disabled={!!missing || (repeating && (!repeatDates.length || preview.isFetching))}
            loading={book.isPending}
          />
          <Button title="Change time" variant="ghost" small onPress={() => setStep("time")} />
        </Card>
      ) : null}
    </Screen>
  );
}

/* ─────────── Inline forms so booking never has to stop ─────────── */

type Gender = "MALE" | "FEMALE" | "OTHER";

function QuickPatientForm({ onCreated, onCancel }: { onCreated: (id: string) => void; onCancel: () => void }) {
  const [f, setF] = useState({ firstName: "", lastName: "", phone: "", dateOfBirth: "" });
  const [gender, setGender] = useState<Gender>("FEMALE");
  const [patientType, setPatientType] = useState<PatientType>("HUB");
  const ownTherapist = useOwnTherapistId();
  const [physio, setPhysio] = useState<string | null>(null);
  const primaryTherapistId = physio ?? ownTherapist;
  const save = useAction(
    () =>
      api.post<{ id: string }>("/patients", {
        firstName: f.firstName.trim() || undefined,
        lastName: f.lastName.trim() || undefined,
        gender,
        patientType,
        dateOfBirth: f.dateOfBirth || undefined,
        phone: f.phone.trim(),
        primaryTherapistId: primaryTherapistId || null,
        consentGiven: true,
      }),
    {
      refresh: ["patients"],
      onSuccess: (p) => onCreated(p.id),
    },
  );
  // Only the mobile number is required (the API fills in a missing name). A server message such as
  // "This mobile number is already in use" shows under the same field.
  const v = useValidation({ phone: phoneProblem(f.phone) }, fieldErrors(save.error));

  return (
    <View style={{ gap: space.md }}>
      <Row gap={space.sm}>
        <View style={{ flex: 1 }}><Field label="First name"><Input value={f.firstName} onChangeText={(t) => setF({ ...f, firstName: t })} autoFocus /></Field></View>
        <View style={{ flex: 1 }}><Field label="Last name"><Input value={f.lastName} onChangeText={(t) => setF({ ...f, lastName: t })} /></Field></View>
      </Row>
      <Field label="Mobile" required error={v.err("phone")}><Input value={f.phone} onChangeText={(t) => setF({ ...f, phone: t })} onBlur={() => v.mark("phone")} invalid={!!v.err("phone")} keyboardType="phone-pad" placeholder="98765 43210" maxLength={18} /></Field>
      <Field label="Patient type" required>
        <Chips<PatientType> value={patientType} onChange={setPatientType} options={PATIENT_TYPES} />
      </Field>
      <Field label="Gender">
        <Chips<Gender> value={gender} onChange={setGender} options={[{ value: "FEMALE", label: "Female" }, { value: "MALE", label: "Male" }, { value: "OTHER", label: "Other" }]} />
      </Field>
      <DobAgeFields dob={f.dateOfBirth} onDob={(d) => setF({ ...f, dateOfBirth: d })} />
      <RegularPhysioField value={primaryTherapistId} onChange={setPhysio} />
      <ErrorBox error={save.error} />
      <FormProblem show={v.showSummary} />
      <Row>
        <Button title="Cancel" variant="ghost" onPress={onCancel} style={{ flex: 1 }} />
        <Button title="Register & continue" onPress={() => v.attempt(() => save.mutate())} loading={save.isPending} style={{ flex: 1 }} />
      </Row>
    </View>
  );
}

function QuickAddressForm({ patientId, onCreated, onCancel }: { patientId: string; onCreated: (id: string) => void; onCancel: () => void }) {
  const qc = useQueryClient();
  const [line1, setLine1] = useState("");
  const save = useAction(
    () => api.post<{ id: string }>(`/patients/${patientId}/addresses`, { label: "Home", line1: line1.trim(), isDefault: true }),
    {
      // The new address must be in the patient record before it's selected, so wait for it.
      confirm: () => ({ title: "Save this address?", message: line1.trim(), ok: "Save" }),
      onSuccess: (a) => void qc.invalidateQueries({ queryKey: qk.patient(patientId) }).then(() => onCreated(a.id)),
    },
  );
  // One free-text block (2+ characters); city, state and pincode go in it.
  const errors = { line1: minLen(line1, 2, "Address") };
  const v = useValidation(errors, fieldErrors(save.error));

  return (
    <View style={{ gap: space.sm }}>
      <Field label="Address" required error={v.err("line1")}>
        <Input value={line1} onChangeText={setLine1} onBlur={() => v.mark("line1")} invalid={!!v.err("line1")} multiline placeholder="House, street, area, city, pincode" autoFocus />
      </Field>
      <ErrorBox error={save.error} />
      <FormProblem show={v.showSummary} />
      <Row>
        <Button title="Cancel" variant="ghost" onPress={onCancel} style={{ flex: 1 }} />
        <Button title="Save address" onPress={() => v.attempt(() => save.mutate())} loading={save.isPending} style={{ flex: 1 }} />
      </Row>
    </View>
  );
}

const styles = StyleSheet.create({
  pick: { flexDirection: "row", alignItems: "center", gap: space.sm, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.divider },
  stepper: { flexDirection: "row" },
  stepItem: { flex: 1, alignItems: "center", gap: 4 },
  stepTrack: { flexDirection: "row", alignItems: "center", width: "100%" },
  stepLine: { flex: 1, height: 2, backgroundColor: colors.border },
  stepLineOn: { backgroundColor: colors.gold500 },
  stepDot: { width: 30, height: 30, borderRadius: 15, borderWidth: 2, borderColor: colors.border, backgroundColor: colors.white, alignItems: "center", justifyContent: "center" },
  stepDotOn: { backgroundColor: colors.gold500, borderColor: colors.gold500 },
  typeRow: { flexDirection: "row", alignItems: "center", gap: space.sm, padding: space.md, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white },
  typeOn: { borderColor: colors.gold500, backgroundColor: colors.gold100 },
  chip: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white },
  chipOn: { backgroundColor: colors.navy700, borderColor: colors.navy700 },
  day: { width: 60, paddingVertical: 8, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, alignItems: "center", backgroundColor: colors.white },
  dayOn: { backgroundColor: colors.navy700, borderColor: colors.navy700 },
  dayFull: { backgroundColor: "#DDE1EC", borderColor: colors.divider },
  slots: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  slot: { paddingHorizontal: 10, paddingVertical: 8, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white, minWidth: 132, alignItems: "center" },
  slotOn: { backgroundColor: colors.navy700, borderColor: colors.navy700 },
  multi: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  dayChip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white, minWidth: 48, alignItems: "center" },
  dayChipOn: { backgroundColor: colors.navy700, borderColor: colors.navy700 },
  timeHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.sm },
  visitPill: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: radius.pill, backgroundColor: colors.cream, borderWidth: 1, borderColor: colors.creamBorder },
});
