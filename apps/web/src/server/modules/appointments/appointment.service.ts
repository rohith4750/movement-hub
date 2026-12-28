import { Prisma, prisma, type AppointmentStatus, type AppointmentType } from "@movement-hub/database";
import { nextCode, type Tx } from "../../lib/codes";
import { badRequest, conflict, notFound, unprocessable } from "../../lib/http-error";
import { dateOnly, localDateString, localDateTime, localDayCode } from "../../lib/time";
import type { VisitTime } from "../../lib/validators";
import { discardDraftBills, draftInvoiceForAppointment } from "../billing/billing.service";
import { notifyPatient, notifyUser } from "../notifications/notification.service";

export interface BookInput {
  patientId: string;
  /** A free slot to book. Or leave it out and give `at`: the visit's clinic time, for which the slot is made. */
  slotId?: string;
  at?: VisitTime;
  type: AppointmentType;
  treatmentPlanId?: string;
  patientPackageId?: string;
  notes?: string;
  rescheduledFromId?: string;
  /** WALK_IN: the patient is at the clinic now. They may take the slot that is already running and are checked in straight away. */
  source?: "SCHEDULED" | "WALK_IN";
  /**
   * How long the visit is, chosen when booking. Physios open free time as 30-minute pieces; a longer visit joins the
   * pieces that follow (a 1-hour visit at 11:00 takes 11:00–12:00), a shorter one gives the rest back. Left out, the
   * slot is booked as it is.
   */
  minutes?: number;
}

/** Allowed status transitions. */
const TRANSITIONS: Record<AppointmentStatus, AppointmentStatus[]> = {
  SCHEDULED: ["CONFIRMED", "CHECKED_IN", "CANCELLED", "NO_SHOW", "RESCHEDULED"],
  CONFIRMED: ["CHECKED_IN", "CANCELLED", "NO_SHOW", "RESCHEDULED"],
  CHECKED_IN: ["IN_PROGRESS", "COMPLETED", "CANCELLED"],
  IN_PROGRESS: ["COMPLETED"],
  COMPLETED: [],
  CANCELLED: [],
  NO_SHOW: ["CHECKED_IN"], // marked absent by mistake, or the patient came late
  RESCHEDULED: [],
};

/** Lock the slot row so two concurrent bookings cannot both see it as AVAILABLE. */
async function lockSlot(tx: Prisma.TransactionClient, slotId: string, walkIn = false) {
  const rows = await tx.$queryRaw<{ id: string; status: string; therapistId: string; startAt: Date; endAt: Date }[]>`
    SELECT "id", "status", "therapistId", "startAt", "endAt" FROM "TherapistSlot" WHERE "id" = ${slotId} FOR UPDATE`;
  const slot = rows[0];
  if (!slot) throw notFound("Slot");
  if (slot.status !== "AVAILABLE") throw conflict("SLOT_UNAVAILABLE", "This slot was just booked. Please choose another.");
  const now = new Date();
  // A walk-in can take the slot that is running right now; anything else must start in the future.
  if (slot.endAt <= now || (!walkIn && slot.startAt <= now)) throw unprocessable("SLOT_IN_PAST", "Cannot book a slot in the past");
  return slot;
}

const MINUTE = 60_000;

/** 30-minute free pieces from `from` to `to` (a last piece shorter if the time doesn't divide). */
function pieces(therapistId: string, from: Date, to: Date) {
  const out: { therapistId: string; startAt: Date; endAt: Date }[] = [];
  for (let t = from.getTime(); t < to.getTime(); t += 30 * MINUTE) out.push({ therapistId, startAt: new Date(t), endAt: new Date(Math.min(t + 30 * MINUTE, to.getTime())) });
  return out;
}

/**
 * Make the locked slot exactly `minutes` long. Longer: it takes over the free pieces right after it (locked, so two
 * bookings can't take the same time); if the time isn't free all the way, the booking is refused. Shorter: the rest is
 * given back as free pieces.
 */
async function fitSlot(tx: Prisma.TransactionClient, slot: { id: string; status: string; therapistId: string; startAt: Date; endAt: Date }, minutes: number) {
  // Rule 5: serialize overlapping bookings for the same therapist inside this transaction.
  await tx.$queryRaw`SELECT "id" FROM "Therapist" WHERE "id" = ${slot.therapistId} FOR UPDATE`;
  const want = new Date(slot.startAt.getTime() + minutes * MINUTE);
  // Rule 7: last available slot must end by 9:00 PM clinic local time.
  const dayEnd = localDateTime(localDateString(slot.startAt), "21:00");
  if (want > dayEnd) {
    throw unprocessable("OUTSIDE_CLINIC_HOURS", "Visits must end by 9:00 PM. Pick an earlier time.");
  }
  if (slot.endAt.getTime() === want.getTime()) return slot;
  if (slot.endAt > want) {
    await tx.therapistSlot.update({ where: { id: slot.id }, data: { endAt: want } });
    await tx.therapistSlot.createMany({ data: pieces(slot.therapistId, want, slot.endAt), skipDuplicates: true });
    return { ...slot, endAt: want };
  }
  // Find the pieces with Prisma (raw SQL time comparisons depend on the database's time zone), then lock them by id
  // and read their status again under the lock, so two bookings can't take the same time.
  const found = await tx.therapistSlot.findMany({ where: { therapistId: slot.therapistId, startAt: { gte: slot.endAt, lt: want } }, orderBy: { startAt: "asc" }, select: { id: true, startAt: true, endAt: true } });
  const locked = found.length
    ? await tx.$queryRaw<{ id: string; status: string }[]>`SELECT "id", "status" FROM "TherapistSlot" WHERE "id" IN (${Prisma.join(found.map((f) => f.id))}) FOR UPDATE`
    : [];
  const statusOf = new Map(locked.map((r) => [r.id, r.status]));
  const next = found.map((f) => ({ ...f, status: statusOf.get(f.id) ?? "GONE" }));
  let cursor = slot.endAt.getTime();
  const used: string[] = [];
  let tail: string | null = null;
  for (const s of next) {
    if (cursor >= want.getTime() || s.startAt.getTime() !== cursor || s.status !== "AVAILABLE") break;
    if (s.endAt.getTime() <= want.getTime()) {
      used.push(s.id);
      cursor = s.endAt.getTime();
    } else {
      tail = s.id; // reaches past the visit: it keeps the part after
      cursor = want.getTime();
    }
  }
  if (cursor < want.getTime()) {
    throw conflict("NOT_ENOUGH_TIME", `There aren't ${minutes} free minutes from this time. Pick an earlier time or a shorter visit.`);
  }
  if (used.length) await tx.therapistSlot.deleteMany({ where: { id: { in: used } } });
  if (tail) await tx.therapistSlot.update({ where: { id: tail }, data: { startAt: want } });
  await tx.therapistSlot.update({ where: { id: slot.id }, data: { endAt: want } });
  return { ...slot, endAt: want };
}

/**
 * Make the physio's slot for exactly `at` (From → To), so the front desk can book any time on the clock without the
 * physio opening free time first. Free time the visit overlaps is cut around it; anything booked or blocked in that
 * time, approved leave, or a time already passed refuses the booking.
 */
async function slotForTime(tx: Prisma.TransactionClient, at: VisitTime, walkIn: boolean) {
  if (localDayCode(at.date) === "SUN") throw unprocessable("CLINIC_CLOSED", "Clinic is closed on Sundays. Please choose Mon–Sat.");
  const startAt = localDateTime(at.date, at.from);
  const endAt = localDateTime(at.date, at.to);
  const now = new Date();
  if (endAt <= now || (!walkIn && startAt <= now)) throw unprocessable("SLOT_IN_PAST", "This time has already passed");
  // Rule 5: lock the therapist row first so two simultaneous overlapping requests (e.g. 6:00–7:00 and 6:30–7:30)
  // on an empty day are strictly serialized — only the first one succeeds.
  await tx.$queryRaw`SELECT "id" FROM "Therapist" WHERE "id" = ${at.therapistId} FOR UPDATE`;
  const therapist = await tx.therapist.findFirst({ where: { id: at.therapistId, isActive: true }, select: { id: true, branchId: true, user: { select: { name: true } } } });
  if (!therapist) throw notFound("Physiotherapist");
  const holiday = await tx.clinicHoliday.findUnique({ where: { branchId_date: { branchId: therapist.branchId, date: dateOnly(at.date) } }, select: { name: true } });
  if (holiday) throw unprocessable("CLINIC_CLOSED", `Clinic is closed on ${at.date} (${holiday.name}).`);
  const leave = await tx.therapistLeave.findFirst({ where: { therapistId: therapist.id, status: "APPROVED", startDate: { lt: endAt }, endDate: { gt: startAt } }, select: { id: true } });
  if (leave) throw conflict("THERAPIST_ON_LEAVE", `${therapist.user.name} is on leave then.`);

  // Find with Prisma (raw SQL time comparisons depend on the database's time zone), then lock by id.
  const found = await tx.therapistSlot.findMany({ where: { therapistId: therapist.id, startAt: { lt: endAt }, endAt: { gt: startAt } }, select: { id: true } });
  const over = found.length
    ? await tx.$queryRaw<{ id: string; status: string; startAt: Date; endAt: Date }[]>`SELECT "id", "status", "startAt", "endAt" FROM "TherapistSlot" WHERE "id" IN (${Prisma.join(found.map((f) => f.id))}) FOR UPDATE`
    : [];
  if (over.some((s) => s.status !== "AVAILABLE")) throw conflict("SLOT_UNAVAILABLE", `${therapist.user.name} already has a visit (or blocked time) between these times.`);

  // Cut the free time around the visit: whole pieces inside go, pieces that stick out keep the part outside.
  const inside = over.filter((s) => s.startAt >= startAt && s.endAt <= endAt).map((s) => s.id);
  if (inside.length) await tx.therapistSlot.deleteMany({ where: { id: { in: inside } } });
  for (const s of over) {
    if (inside.includes(s.id)) continue;
    if (s.startAt < startAt) {
      await tx.therapistSlot.update({ where: { id: s.id }, data: { endAt: startAt } });
      if (s.endAt > endAt) await tx.therapistSlot.createMany({ data: pieces(therapist.id, endAt, s.endAt), skipDuplicates: true });
    } else {
      await tx.therapistSlot.update({ where: { id: s.id }, data: { startAt: endAt } });
    }
  }
  const slot = await tx.therapistSlot.create({ data: { therapistId: therapist.id, startAt, endAt }, select: { id: true, status: true, therapistId: true, startAt: true, endAt: true } });
  return slot;
}

/**
 * Rule 6: A cancelled, moved or deleted visit gives its time back as free 30-minute pieces —
 * skipping any piece that still overlaps another active booking for the same therapist.
 */
export async function releaseSlot(tx: Prisma.TransactionClient, slotId: string) {
  const s = await tx.therapistSlot.findUnique({ where: { id: slotId } });
  if (!s) return;
  const activeClashes = await tx.appointment.findMany({
    where: {
      therapistId: s.therapistId,
      status: { in: ["SCHEDULED", "CONFIRMED", "CHECKED_IN", "IN_PROGRESS"] },
      startAt: { lt: s.endAt },
      endAt: { gt: s.startAt },
    },
    select: { startAt: true, endAt: true },
  });
  const allPieces = pieces(s.therapistId, s.startAt, s.endAt);
  const freePieces = allPieces.filter((p) => !activeClashes.some((c) => p.startAt < c.endAt && p.endAt > c.startAt));
  if (freePieces.length === allPieces.length) {
    const split = s.endAt.getTime() - s.startAt.getTime() > 30 * MINUTE;
    const firstEnd = new Date(s.startAt.getTime() + 30 * MINUTE);
    await tx.therapistSlot.update({ where: { id: s.id }, data: { status: "AVAILABLE", ...(split ? { endAt: firstEnd } : {}) } });
    if (split) await tx.therapistSlot.createMany({ data: pieces(s.therapistId, firstEnd, s.endAt), skipDuplicates: true });
    return;
  }
  await tx.therapistSlot.delete({ where: { id: s.id } });
  if (freePieces.length) await tx.therapistSlot.createMany({ data: freePieces, skipDuplicates: true });
}

async function assertPackageUsable(tx: Tx, patientPackageId: string, patientId: string, on: Date) {
  const pkg = await tx.patientPackage.findUnique({ where: { id: patientPackageId } });
  if (!pkg || pkg.patientId !== patientId) throw notFound("Patient package");
  if (pkg.status !== "ACTIVE") throw unprocessable("PACKAGE_INACTIVE", `Package is ${pkg.status.toLowerCase()}`);
  if (localDateString(on) > pkg.expiryDate.toISOString().slice(0, 10)) throw unprocessable("PACKAGE_EXPIRED", "Appointment date is after package expiry");
  const reserved = await tx.therapySession.count({ where: { patientPackageId, status: { in: ["SCHEDULED", "IN_PROGRESS"] } } });
  if (pkg.remainingSessions - reserved <= 0) throw conflict("PACKAGE_EXHAUSTED", "No remaining sessions in this package");
  return pkg;
}

/** Statuses that don't count as the patient having had (or having booked) a visit. */
const NOT_HELD: AppointmentStatus[] = ["CANCELLED", "NO_SHOW", "RESCHEDULED"];

/**
 * A patient gets one First Consultation. One that was cancelled, missed or moved (the moved-to copy counts instead)
 * doesn't count, so it can be booked again. An admin can still change a visit's type afterwards.
 */
export async function hasFirstConsultation(db: Prisma.TransactionClient | typeof prisma, patientId: string) {
  const found = await db.appointment.findFirst({ where: { patientId, type: "INITIAL_CONSULTATION", status: { notIn: NOT_HELD } }, select: { id: true } });
  return !!found;
}

/**
 * A patient treated at home: registered as a Home patient, or their First Consultation was held at their home (it has
 * a home-visit record). Some patients can't come to the hub, so their whole course is home visits.
 */
export async function treatedAtHome(db: Prisma.TransactionClient | typeof prisma, patientId: string) {
  const p = await db.patient.findUnique({ where: { id: patientId }, select: { patientType: true } });
  if (p?.patientType === "HOME") return true;
  const found = await db.appointment.findFirst({ where: { patientId, type: "INITIAL_CONSULTATION", status: { notIn: NOT_HELD }, homeVisit: { isNot: null } }, select: { id: true } });
  return !!found;
}

/** Core booking. Must run inside a transaction. */
export async function bookInTx(tx: Prisma.TransactionClient, input: BookInput, bookedById: string) {
  const walkIn = input.source === "WALK_IN";
  let slot;
  if (input.slotId) {
    const locked = await lockSlot(tx, input.slotId, walkIn);
    slot = input.minutes ? await fitSlot(tx, locked, input.minutes) : locked;
  } else if (input.at) {
    slot = await slotForTime(tx, input.at, walkIn);
  } else throw badRequest("Choose a time");
  if (walkIn && localDateString(slot.startAt) !== localDateString(new Date())) throw badRequest("A walk-in must be booked for today", "WALK_IN_NOT_TODAY");
  const patient = await tx.patient.findFirst({ where: { id: input.patientId, deletedAt: null } });
  if (!patient) throw notFound("Patient");

  // Rule 1 & 5 (belt-and-braces): therapist cannot have two overlapping active appointments, even if a slot row was missing.
  const therapistClash = await tx.appointment.findFirst({
    where: {
      therapistId: slot.therapistId,
      status: { in: ["SCHEDULED", "CONFIRMED", "CHECKED_IN", "IN_PROGRESS"] },
      startAt: { lt: slot.endAt },
      endAt: { gt: slot.startAt },
    },
    select: { appointmentNo: true },
  });
  if (therapistClash) throw conflict("SLOT_UNAVAILABLE", `This time overlaps existing appointment ${therapistClash.appointmentNo}.`);

  // Patient cannot be in two places at once.
  const clash = await tx.appointment.findFirst({
    where: { patientId: patient.id, status: { in: ["SCHEDULED", "CONFIRMED", "CHECKED_IN", "IN_PROGRESS"] }, startAt: { lt: slot.endAt }, endAt: { gt: slot.startAt } },
  });
  if (clash) throw conflict("PATIENT_DOUBLE_BOOKED", `Patient already has appointment ${clash.appointmentNo} at this time`);

  if (input.type === "INITIAL_CONSULTATION" && (await hasFirstConsultation(tx, patient.id))) {
    throw conflict("FIRST_CONSULTATION_EXISTS", "This patient already has a First Consultation. Book a follow-up instead, or ask an admin to change the visit type.");
  }

  if (input.type === "THERAPY_SESSION" && !input.treatmentPlanId) throw badRequest("treatmentPlanId is required for therapy sessions");
  let plan = null;
  if (input.treatmentPlanId) {
    plan = await tx.treatmentPlan.findUnique({ where: { id: input.treatmentPlanId } });
    if (!plan || plan.patientId !== patient.id) throw notFound("Treatment plan");
    if (plan.status !== "ACTIVE") throw unprocessable("PLAN_NOT_ACTIVE", "Treatment plan is not active");
  }
  if (input.patientPackageId) await assertPackageUsable(tx, input.patientPackageId, patient.id, slot.startAt);

  const appointment = await tx.appointment.create({
    data: {
      appointmentNo: await nextCode(tx, "appointment"),
      branchId: patient.branchId,
      patientId: patient.id,
      therapistId: slot.therapistId,
      slotId: slot.id,
      type: input.type,
      source: walkIn ? "WALK_IN" : "SCHEDULED",
      // A walk-in is already at the clinic, so they are checked in as they are booked.
      status: walkIn ? "CHECKED_IN" : "SCHEDULED",
      checkedInAt: walkIn ? new Date() : undefined,
      startAt: slot.startAt,
      endAt: slot.endAt,
      treatmentPlanId: input.treatmentPlanId,
      notes: input.notes,
      bookedById,
      rescheduledFromId: input.rescheduledFromId,
      history: {
        create: walkIn
          ? [
              { toStatus: "SCHEDULED", changedById: bookedById, note: "Walk-in booked" },
              { fromStatus: "SCHEDULED", toStatus: "CHECKED_IN", changedById: bookedById, note: "Walk-in: patient at the clinic" },
            ]
          : [{ toStatus: "SCHEDULED", changedById: bookedById, note: input.rescheduledFromId ? "Rescheduled" : "Booked" }],
      },
    },
  });
  await tx.therapistSlot.update({ where: { id: slot.id }, data: { status: "BOOKED" } });

  // Hub sessions and home visits are both treatment under a plan: each gets a numbered therapy session.
  if (input.type === "THERAPY_SESSION" || (input.type === "HOME_VISIT" && input.treatmentPlanId)) {
    const done = await tx.therapySession.count({ where: { treatmentPlanId: input.treatmentPlanId, status: { not: "CANCELLED" } } });
    await tx.therapySession.create({
      data: {
        appointmentId: appointment.id,
        patientId: patient.id,
        therapistId: slot.therapistId,
        treatmentPlanId: input.treatmentPlanId,
        patientPackageId: input.patientPackageId,
        sessionNumber: done + 1,
      },
    });
  }
  return appointment;
}

const whenText = (d: Date) => d.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" });
const patientName = (p: { firstName: string; lastName?: string | null }) => [p.firstName, p.lastName].filter(Boolean).join(" ");

export async function book(input: BookInput, bookedById: string) {
  const appointment = await prisma.$transaction((tx) => bookInTx(tx, input, bookedById));
  await afterBooked(appointment.id);
  return appointment;
}

export async function afterBooked(appointmentId: string) {
  // A draft bill for the visit, for staff to check, edit and issue. A billing problem never undoes a booking.
  await draftInvoiceForAppointment(appointmentId).catch((e) => console.warn("[billing] could not draft a bill for", appointmentId, (e as Error)?.message ?? e));
  const a = await prisma.appointment.findUniqueOrThrow({ where: { id: appointmentId }, include: { therapist: { include: { user: true } }, patient: { select: { firstName: true, lastName: true } } } });
  const when = a.startAt.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" });
  await notifyPatient(a.patientId, "APPOINTMENT_CONFIRMATION", "appointment_confirmation", { appointmentNo: a.appointmentNo, when, therapist: a.therapist.user.name });
  await notifyUser(a.therapist.userId, "APPOINTMENT_CONFIRMATION", a.source === "WALK_IN" ? "staff_walkin_assigned" : "staff_visit_assigned", {
    title: a.source === "WALK_IN" ? "Walk-in patient assigned" : "New visit assigned",
    body: `${patientName(a.patient)} · ${when}`,
    route: `/appointment/${a.id}`,
  });
  // The patient's reminder is not queued here: the evening-before job (modules/reminders) reads tomorrow's bookings
  // when it runs, so a visit moved or cancelled after booking never gets a reminder with an out-of-date time.
}

/**
 * Move an appointment's status with history, enforcing the transition table.
 * The row is locked first, so two concurrent requests (double tap, network retry) can't both
 * pass the status check: the second waits, then sees the new status and is refused.
 */
export async function transition(tx: Tx, appointmentId: string, to: AppointmentStatus, userId: string, note?: string, extra: Prisma.AppointmentUpdateInput = {}) {
  await tx.$queryRaw`SELECT "id" FROM "Appointment" WHERE "id" = ${appointmentId} FOR UPDATE`;
  const a = await tx.appointment.findUnique({ where: { id: appointmentId } });
  if (!a) throw notFound("Appointment");
  if (!TRANSITIONS[a.status].includes(to)) throw unprocessable("INVALID_STATUS", `Cannot change appointment from ${a.status} to ${to}`);
  return tx.appointment.update({
    where: { id: a.id },
    data: { ...extra, status: to, history: { create: { fromStatus: a.status, toStatus: to, changedById: userId, note } } },
  });
}

/** Cancel and release the slot. */
export async function cancel(appointmentId: string, userId: string, reason: string, opts: { enforceWindow: boolean }) {
  const updated = await prisma.$transaction(async (tx) => {
    const a = await tx.appointment.findUniqueOrThrow({ where: { id: appointmentId } });
    if (opts.enforceWindow) {
      const settings = await tx.hospitalSetting.findUnique({ where: { branchId: a.branchId } });
      const hours = settings?.cancellationHours ?? 4;
      if (a.startAt.getTime() - Date.now() < hours * 3_600_000) {
        throw unprocessable("CANCELLATION_WINDOW", `Appointments can only be cancelled online ${hours}+ hours in advance. Please call the clinic.`);
      }
    }
    const res = await transition(tx, a.id, "CANCELLED", userId, reason, { cancelReason: reason, cancelledAt: new Date(), slot: { disconnect: true } });
    if (a.slotId) await releaseSlot(tx, a.slotId);
    await tx.therapySession.updateMany({ where: { appointmentId: a.id }, data: { status: "CANCELLED" } });
    await tx.homeVisit.updateMany({ where: { appointmentId: a.id }, data: { status: "CANCELLED" } });
    await discardDraftBills(tx, a.id); // the unissued bill drafted for this visit is no longer needed
    return res;
  });
  await prisma.notification.updateMany({
    where: { status: "QUEUED", type: "APPOINTMENT_REMINDER", payload: { path: ["appointmentNo"], equals: updated.appointmentNo } },
    data: { status: "FAILED", error: "Appointment cancelled" },
  });
  await notifyPatient(updated.patientId, "APPOINTMENT_CANCELLED", "appointment_cancelled", { appointmentNo: updated.appointmentNo });
  const gone = await prisma.appointment.findUnique({ where: { id: updated.id }, include: { therapist: { select: { userId: true } }, patient: { select: { firstName: true, lastName: true } } } });
  if (gone) {
    await notifyUser(gone.therapist.userId, "APPOINTMENT_CANCELLED", "staff_visit_cancelled", {
      title: "Visit cancelled",
      body: `${patientName(gone.patient)} · ${whenText(gone.startAt)}`,
      route: `/appointment/${gone.id}`,
    });
  }
  await offerToWaitlist(updated.therapistId, updated.startAt, updated.type);
  return updated;
}

/** Book the new slot and mark the old appointment RESCHEDULED, atomically. */
export async function reschedule(appointmentId: string, target: { slotId?: string; at?: VisitTime }, userId: string, reason?: string, minutes?: number) {
  const fresh = await prisma.$transaction(async (tx) => {
    const old = await tx.appointment.findUniqueOrThrow({ where: { id: appointmentId }, include: { therapySession: true } });
    if (!["SCHEDULED", "CONFIRMED"].includes(old.status)) throw unprocessable("INVALID_STATUS", `Cannot reschedule a ${old.status} appointment`);
    await transition(tx, old.id, "RESCHEDULED", userId, reason, { slot: { disconnect: true } });
    if (old.slotId) await releaseSlot(tx, old.slotId);
    await tx.therapySession.updateMany({ where: { appointmentId: old.id }, data: { status: "CANCELLED" } });
    // Moved to a free slot, the visit keeps its length unless a new one is given. Moved to a clock time, it takes that time.
    const length = target.at ? undefined : minutes ?? Math.round((old.endAt.getTime() - old.startAt.getTime()) / MINUTE);
    const created = await bookInTx(
      tx,
      {
        patientId: old.patientId,
        slotId: target.slotId,
        at: target.at,
        type: old.type,
        treatmentPlanId: old.treatmentPlanId ?? undefined,
        patientPackageId: old.therapySession?.patientPackageId ?? undefined,
        notes: old.notes ?? undefined,
        rescheduledFromId: old.id,
        minutes: length,
      },
      userId,
    );
    const visit = await tx.homeVisit.findUnique({ where: { appointmentId: old.id } });
    if (visit) {
      await tx.homeVisit.update({ where: { id: visit.id }, data: { appointmentId: created.id, therapistId: created.therapistId } });
    }
    // The draft bill follows the visit to its new time (an issued bill stays where it is).
    await tx.invoiceItem.updateMany({ where: { appointmentId: old.id, invoice: { status: "DRAFT" } }, data: { appointmentId: created.id } });
    return created;
  });
  await notifyPatient(fresh.patientId, "APPOINTMENT_RESCHEDULED", "appointment_rescheduled", {
    appointmentNo: fresh.appointmentNo,
    when: whenText(fresh.startAt),
  });
  const moved = await prisma.appointment.findUnique({ where: { id: fresh.id }, include: { therapist: { select: { userId: true } }, patient: { select: { firstName: true, lastName: true } } } });
  if (moved) {
    await notifyUser(moved.therapist.userId, "APPOINTMENT_RESCHEDULED", "staff_visit_rescheduled", {
      title: "Visit moved",
      body: `${patientName(moved.patient)} · now ${whenText(moved.startAt)}`,
      route: `/appointment/${moved.id}`,
    });
  }
  return fresh;
}

/**
 * Permanently delete an appointment that holds no clinical or billing data
 * (e.g. booked by mistake, duplicate, cancelled, no-show). Frees the slot.
 * Completed visits, consultations, started sessions and billed appointments are medical/financial
 * records and are refused — cancel those instead.
 *
 * `record` receives a full snapshot (consultation + assessment, session + exercises, home visit,
 * status history) and runs inside the same transaction, so the audit copy is guaranteed to exist
 * if, and only if, the delete happens.
 */
export async function deleteAppointment(
  appointmentId: string,
  opts: { force: boolean; userId: string; record: (snapshot: unknown, tx: Tx) => Promise<void> },
) {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Appointment" WHERE "id" = ${appointmentId} FOR UPDATE`;
    const a = await tx.appointment.findUnique({
      where: { id: appointmentId },
      include: {
        consultation: { include: { assessment: true } },
        therapySession: { include: { exercises: true } },
        homeVisit: true,
        history: { orderBy: { createdAt: "asc" } },
        rescheduledTo: { select: { id: true } },
      },
    });
    if (!a) throw notFound("Appointment");
    // An unissued draft bill goes with the visit; an issued or cancelled invoice is a financial record,
    // so the visit stays until that invoice is dealt with. (A refusal below rolls this removal back.)
    await discardDraftBills(tx, a.id);
    if (await tx.invoiceItem.count({ where: { appointmentId: a.id } })) throw unprocessable("APPOINTMENT_BILLED", "This appointment is on an invoice. Cancel the invoice first.");

    if (!opts.force) {
      // Receptionists may only delete bookings that hold no clinical data.
      if (["COMPLETED", "IN_PROGRESS", "CHECKED_IN"].includes(a.status)) {
        throw unprocessable("APPOINTMENT_HAS_RECORDS", `A ${a.status.toLowerCase().replace("_", " ")} appointment holds clinical records. Ask an Admin to delete it.`);
      }
      if (a.consultation) throw unprocessable("APPOINTMENT_HAS_RECORDS", "This appointment has consultation notes. Ask an Admin to delete it.");
      if (a.therapySession && ["IN_PROGRESS", "COMPLETED"].includes(a.therapySession.status)) {
        throw unprocessable("APPOINTMENT_HAS_RECORDS", "This therapy session has treatment notes. Ask an Admin to delete it.");
      }
      if (a.homeVisit && ["CHECKED_IN", "COMPLETED"].includes(a.homeVisit.status)) {
        throw unprocessable("APPOINTMENT_HAS_RECORDS", "This home visit was already carried out. Ask an Admin to delete it.");
      }
    }

    // Unlink anything that points at this appointment, then remove it.
    if (a.rescheduledTo) await tx.appointment.update({ where: { id: a.rescheduledTo.id }, data: { rescheduledFromId: null } });
    if (a.consultation) {
      // Keep any treatment plan written from it; just detach. Assessment rows cascade.
      await tx.treatmentPlan.updateMany({ where: { consultationId: a.consultation.id }, data: { consultationId: null } });
      await tx.consultation.delete({ where: { id: a.consultation.id } });
    }
    if (a.therapySession) {
      // A completed session that used a package gets its session given back.
      const used = await tx.packageTransaction.findFirst({ where: { therapySessionId: a.therapySession.id, type: "SESSION_USED" } });
      if (used) {
        const pkg = await tx.patientPackage.findUniqueOrThrow({ where: { id: used.patientPackageId } });
        const remaining = pkg.remainingSessions + 1;
        await tx.patientPackage.update({
          where: { id: pkg.id },
          data: { remainingSessions: remaining, usedSessions: { decrement: 1 }, status: pkg.status === "EXHAUSTED" ? "ACTIVE" : pkg.status },
        });
        await tx.packageTransaction.create({
          data: { patientPackageId: pkg.id, type: "SESSION_RESTORED", sessionsDelta: 1, balanceAfter: remaining, performedById: opts.userId, note: `Appointment ${a.appointmentNo} deleted` },
        });
      }
      await tx.packageTransaction.updateMany({ where: { therapySessionId: a.therapySession.id }, data: { therapySessionId: null } });
      await tx.therapySession.delete({ where: { id: a.therapySession.id } });
    }
    if (a.homeVisit) await tx.homeVisit.delete({ where: { id: a.homeVisit.id } });
    await tx.appointment.delete({ where: { id: a.id } }); // history rows cascade
    // Free the slot only if it's still in the future
    if (a.slotId && a.startAt > new Date()) await releaseSlot(tx, a.slotId);
    await tx.notification.updateMany({
      where: { status: "QUEUED", payload: { path: ["appointmentNo"], equals: a.appointmentNo } },
      data: { status: "FAILED", error: "Appointment deleted" },
    });
    await opts.record(a, tx);
    return { appointmentNo: a.appointmentNo, patientId: a.patientId, therapistId: a.therapistId, type: a.type, status: a.status, startAt: a.startAt };
  });
}

export interface AppointmentEdit {
  notes?: string | null;
  type?: AppointmentType;
  treatmentPlanId?: string | null;
}

/**
 * Edit appointment details. Notes can always be edited.
 * Type and treatment plan can only change before the visit starts (SCHEDULED / CONFIRMED).
 * Date, time and physiotherapist are changed with Reschedule.
 */
export async function editAppointment(appointmentId: string, edit: AppointmentEdit, userId: string) {
  return prisma.$transaction(async (tx) => {
    const a = await tx.appointment.findUnique({ where: { id: appointmentId }, include: { therapySession: true, homeVisit: true, consultation: true } });
    if (!a) throw notFound("Appointment");
    const open = a.status === "SCHEDULED" || a.status === "CONFIRMED";
    const type = edit.type ?? a.type;
    const planId = edit.treatmentPlanId === undefined ? a.treatmentPlanId : edit.treatmentPlanId;
    const changesBooking = type !== a.type || planId !== a.treatmentPlanId;

    if (changesBooking) {
      if (!open) throw unprocessable("APPOINTMENT_STARTED", "Type and treatment plan can only be changed before the visit starts.");
      if ((type === "HOME_VISIT") !== (a.type === "HOME_VISIT")) throw unprocessable("TYPE_CHANGE", "Home visits can't be switched to clinic visits (or back). Delete and book again.");
      if (a.consultation) throw unprocessable("TYPE_CHANGE", "This appointment already has consultation notes.");
      if (type === "THERAPY_SESSION" && !planId) throw badRequest("A therapy session needs a treatment plan");
      if (planId) {
        const plan = await tx.treatmentPlan.findUnique({ where: { id: planId } });
        if (!plan || plan.patientId !== a.patientId) throw notFound("Treatment plan");
        if (plan.status !== "ACTIVE") throw unprocessable("PLAN_NOT_ACTIVE", "Treatment plan is not active");
      }

      // Keep the linked therapy-session record in step with the type
      if (type === "THERAPY_SESSION" && !a.therapySession) {
        const done = await tx.therapySession.count({ where: { treatmentPlanId: planId, status: { not: "CANCELLED" } } });
        await tx.therapySession.create({ data: { appointmentId: a.id, patientId: a.patientId, therapistId: a.therapistId, treatmentPlanId: planId, sessionNumber: done + 1 } });
      } else if (type === "THERAPY_SESSION" && a.therapySession && planId !== a.therapySession.treatmentPlanId) {
        await tx.therapySession.update({ where: { id: a.therapySession.id }, data: { treatmentPlanId: planId } });
      } else if (type !== "THERAPY_SESSION" && a.therapySession && a.type === "THERAPY_SESSION") {
        await tx.therapySession.delete({ where: { id: a.therapySession.id } });
      }
    }

    return tx.appointment.update({
      where: { id: a.id },
      data: {
        notes: edit.notes === undefined ? undefined : edit.notes || null,
        type,
        treatmentPlanId: planId,
        ...(changesBooking
          ? { history: { create: { fromStatus: a.status, toStatus: a.status, changedById: userId, note: `Edited: ${type !== a.type ? `type ${a.type} → ${type}` : "treatment plan changed"}` } } }
          : {}),
      },
    });
  });
}

async function offerToWaitlist(therapistId: string, startAt: Date, type: AppointmentType) {
  const date = new Date(`${localDateString(startAt)}T00:00:00Z`);
  const entries = await prisma.waitlist.findMany({
    where: { isFulfilled: false, preferredDate: date, type, OR: [{ therapistId }, { therapistId: null }] },
    orderBy: { createdAt: "asc" },
    take: 3,
  });
  for (const w of entries) {
    await notifyPatient(w.patientId, "APPOINTMENT_RESCHEDULED", "waitlist_slot_open", {
      when: startAt.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" }),
    });
  }
}
