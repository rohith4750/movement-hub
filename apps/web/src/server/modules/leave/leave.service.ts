import { Prisma, prisma, type TherapistLeave } from "@movement-hub/database";
import { badRequest, conflict, notFound } from "../../lib/http-error";
import { addDays, localDateString, localDateTime, localDayCode, todayLocal } from "../../lib/time";
import { notifyUser } from "../notifications/notification.service";
import { blockSlotsForLeave } from "../scheduling/scheduling.service";
import { sendLeaveEmail, type LeaveEmailKind } from "../../lib/mailer";

/**
 * Physio leave with a yearly allowance.
 * - An admin sets each physio's allowance per calendar year (LeaveAllowance). Unused days lapse.
 * - A leave uses WORKING days: days the physio's weekly schedule has them in (a physio with no schedule at all
 *   counts every day). A half day (AM / PM, single day only) uses 0.5.
 * - Asking for more than is left is allowed; the extra is stored as `unpaidDays` so the admin sees it before approving.
 * - A leave belongs to the year it starts in.
 */

export type HalfDay = "AM" | "PM";
const MIDDAY = "13:00";

const num = (d: unknown) => Number(d ?? 0);

/** The instants a leave covers. Half days split at 1 PM. */
export function leaveWindow(startDate: string, endDate: string, halfDay?: HalfDay | null) {
  if (halfDay === "AM") return { start: localDateTime(startDate, "00:00"), end: localDateTime(startDate, MIDDAY) };
  if (halfDay === "PM") return { start: localDateTime(startDate, MIDDAY), end: localDateTime(startDate, "23:59") };
  return { start: localDateTime(startDate, "00:00"), end: localDateTime(endDate, "23:59") };
}

/** The clinic is closed on Sunday; every other day counts as a working day for leave. */
export const CLINIC_WORKING_DAYS = ["MON", "TUE", "WED", "THU", "FRI", "SAT"];

/**
 * Working days between two dates (inclusive); 0.5 for a half day. Physios create their slots day by day (no weekly
 * pattern), so every day but Sunday counts. `therapistId` is kept for callers.
 */
export async function countLeaveDays(_therapistId: string, startDate: string, endDate: string, halfDay?: HalfDay | null) {
  const isWorking = (d: string) => CLINIC_WORKING_DAYS.includes(localDayCode(d));
  if (halfDay) return isWorking(startDate) ? 0.5 : 0;
  let n = 0;
  for (let d = startDate; d <= endDate; d = addDays(d, 1)) if (isWorking(d)) n++;
  return n;
}

const yearRange = (year: number) => ({ gte: localDateTime(`${year}-01-01`, "00:00"), lt: localDateTime(`${year + 1}-01-01`, "00:00") });

/** Allowance, days used (approved), days waiting (pending) and days left for one physio in one year. */
export async function balanceFor(therapistId: string, year: number) {
  const [allowance, leaves] = await Promise.all([
    prisma.leaveAllowance.findUnique({ where: { therapistId_year: { therapistId, year } } }),
    prisma.therapistLeave.findMany({
      where: { therapistId, status: { in: ["APPROVED", "PENDING"] }, startDate: yearRange(year) },
      select: { status: true, days: true },
    }),
  ]);
  const used = leaves.filter((l) => l.status === "APPROVED").reduce((t, l) => t + num(l.days), 0);
  const pending = leaves.filter((l) => l.status === "PENDING").reduce((t, l) => t + num(l.days), 0);
  const allowed = allowance ? num(allowance.days) : null;
  return { year, allowance: allowed, used, pending, left: allowed === null ? null : allowed - used - pending };
}

/**
 * Recompute which days are unpaid for a physio's year, so the figures stay right after a cancel, a rejection or a new
 * allowance. The allowance is used up by approved leave in date order first, then by waiting requests in the order they
 * were asked; whatever doesn't fit is unpaid. No allowance set = nothing is marked unpaid.
 */
export async function recalcUnpaid(therapistId: string, year: number) {
  const [allowance, leaves] = await Promise.all([
    prisma.leaveAllowance.findUnique({ where: { therapistId_year: { therapistId, year } } }),
    prisma.therapistLeave.findMany({ where: { therapistId, startDate: yearRange(year) }, select: { id: true, status: true, days: true, unpaidDays: true, startDate: true, createdAt: true } }),
  ]);
  const queue = [
    ...leaves.filter((l) => l.status === "APPROVED").sort((x, y) => x.startDate.getTime() - y.startDate.getTime()),
    ...leaves.filter((l) => l.status === "PENDING").sort((x, y) => x.createdAt.getTime() - y.createdAt.getTime()),
  ];
  const unpaidById = new Map<string, number>();
  let left = allowance ? num(allowance.days) : Infinity;
  for (const l of queue) {
    unpaidById.set(l.id, Math.max(0, num(l.days) - Math.max(0, left)));
    left -= num(l.days);
  }
  // Rejected / cancelled leave never counts as unpaid.
  const updates = leaves
    .filter((l) => (unpaidById.get(l.id) ?? 0) !== num(l.unpaidDays))
    .map((l) => prisma.therapistLeave.update({ where: { id: l.id }, data: { unpaidDays: unpaidById.get(l.id) ?? 0 } }));
  if (updates.length) await prisma.$transaction(updates);
}

const yearOfLeave = (l: { startDate: Date }) => Number(localDateString(l.startDate).slice(0, 4));

/** Leave as the apps see it: clinic-local dates, numbers instead of decimals. */
export function shapeLeave(l: TherapistLeave & { therapist?: { user: { name: string } } }) {
  return {
    id: l.id,
    therapistId: l.therapistId,
    therapistName: l.therapist ? l.therapist.user.name : undefined,
    startDate: localDateString(l.startDate),
    endDate: localDateString(l.endDate),
    halfDay: (l.halfDay as HalfDay | null) ?? null,
    days: num(l.days),
    unpaidDays: num(l.unpaidDays),
    reason: l.reason,
    status: l.status,
    createdAt: l.createdAt,
    decidedAt: l.decidedAt,
  };
}

/** Appointments already booked during a leave window — the front desk must reschedule these. */
export function leaveConflicts(therapistId: string, startDate: Date, endDate: Date) {
  return prisma.appointment.findMany({
    where: { therapistId, startAt: { lt: endDate }, endAt: { gt: startDate }, status: { in: ["SCHEDULED", "CONFIRMED"] } },
    select: { id: true, appointmentNo: true, startAt: true, patient: { select: { firstName: true, lastName: true, phone: true } } },
    orderBy: { startAt: "asc" },
  });
}

/** After a leave is rejected or cancelled: open its future blocked slots again, unless another approved leave covers them or they hold a booking. */
async function freeSlotsForLeave(leave: TherapistLeave) {
  const [slots, others] = await Promise.all([
    prisma.therapistSlot.findMany({
      where: { therapistId: leave.therapistId, status: "BLOCKED", startAt: { lt: leave.endDate, gt: new Date() }, endAt: { gt: leave.startDate }, appointment: null },
      select: { id: true, startAt: true, endAt: true },
    }),
    prisma.therapistLeave.findMany({ where: { therapistId: leave.therapistId, status: "APPROVED", id: { not: leave.id }, startDate: { lt: leave.endDate }, endDate: { gt: leave.startDate } }, select: { startDate: true, endDate: true } }),
  ]);
  const ids = slots.filter((s) => !others.some((o) => s.startAt < o.endDate && s.endAt > o.startDate)).map((s) => s.id);
  if (ids.length) await prisma.therapistSlot.updateMany({ where: { id: { in: ids } }, data: { status: "AVAILABLE" } });
}

const range = (l: { startDate: string; endDate: string; halfDay?: HalfDay | null }) =>
  l.halfDay ? `${l.startDate} (${l.halfDay === "AM" ? "morning" : "afternoon"})` : l.startDate === l.endDate ? l.startDate : `${l.startDate} to ${l.endDate}`;

/** Tell every active admin about something they need to act on. Never throws. */
async function notifyAdmins(title: string, body: string, route: string) {
  const admins = await prisma.user.findMany({ where: { role: { in: ["ADMIN", "SUPER_ADMIN"] }, isActive: true, deletedAt: null }, select: { id: true } });
  await Promise.all(admins.map((a) => notifyUser(a.id, "LEAVE_UPDATE", "leave_request", { title, body, route })));
}

type ShapedLeave = ReturnType<typeof shapeLeave>;

/**
 * Email about a leave: a new request goes to every active admin with an email; a decision goes to the staff member.
 * Never throws: email trouble must not undo the leave.
 */
async function emailLeave(kind: LeaveEmailKind, leave: ShapedLeave, staffUserId: string, decidedById?: string | null) {
  try {
    const [staff, decider, admins] = await Promise.all([
      prisma.user.findUnique({ where: { id: staffUserId }, select: { name: true, email: true } }),
      decidedById ? prisma.user.findUnique({ where: { id: decidedById }, select: { name: true } }) : null,
      kind === "request"
        ? prisma.user.findMany({ where: { role: { in: ["ADMIN", "SUPER_ADMIN"] }, isActive: true, deletedAt: null, email: { not: null } }, select: { email: true } })
        : [],
    ]);
    if (!staff) return;
    const to = kind === "request" ? admins.map((a) => a.email!) : staff.email ? [staff.email] : [];
    await sendLeaveEmail({
      kind,
      to,
      greetingName: kind === "request" ? "Admin" : staff.name,
      staffName: staff.name,
      dates: range(leave),
      days: leave.days,
      unpaidDays: leave.unpaidDays,
      reason: leave.reason,
      decidedBy: decider?.name ?? null,
    });
  } catch (err) {
    console.error("[leave email]", err);
  }
}

/**
 * Ask for (physio) or record (admin) a leave. An admin's leave is approved at once; a physio's waits for approval.
 * Refuses overlapping leave, a half day across several days, and (for physios) dates in the past.
 */
export async function createLeave(input: { therapistId: string; startDate: string; endDate: string; halfDay?: HalfDay | null; reason?: string; byAdmin: boolean; userId: string }) {
  const { therapistId, startDate, halfDay, byAdmin } = input;
  const endDate = halfDay ? startDate : input.endDate;
  if (endDate < startDate) throw badRequest("The end date can't be before the start date", "BAD_DATES");
  if (!byAdmin && startDate < todayLocal()) throw badRequest("Leave can't start in the past", "PAST_DATE");
  const therapist = await prisma.therapist.findUnique({ where: { id: therapistId }, select: { id: true, userId: true, user: { select: { name: true } } } });
  if (!therapist) throw notFound("Physiotherapist");

  const win = leaveWindow(startDate, endDate, halfDay);
  const clash = await prisma.therapistLeave.findFirst({ where: { therapistId, status: { in: ["PENDING", "APPROVED"] }, startDate: { lt: win.end }, endDate: { gt: win.start } } });
  if (clash) throw conflict("LEAVE_OVERLAP", `There is already a leave from ${localDateString(clash.startDate)} to ${localDateString(clash.endDate)}`);

  const days = await countLeaveDays(therapistId, startDate, endDate, halfDay);
  if (days === 0) throw badRequest("Those are all days off in the weekly schedule — no leave is needed", "NO_WORKING_DAYS");
  const leave = await prisma.therapistLeave.create({
    data: {
      therapistId,
      startDate: win.start,
      endDate: win.end,
      halfDay: halfDay ?? null,
      reason: input.reason?.trim() || null,
      days,
      status: byAdmin ? "APPROVED" : "PENDING",
      approvedById: byAdmin ? input.userId : null,
      decidedAt: byAdmin ? new Date() : null,
    },
  });
  await recalcUnpaid(therapistId, yearOfLeave(leave));
  const shaped = shapeLeave(await prisma.therapistLeave.findUniqueOrThrow({ where: { id: leave.id } }));
  if (byAdmin) {
    await blockSlotsForLeave(therapistId, leave.startDate, leave.endDate);
    await notifyUser(therapist.userId, "LEAVE_UPDATE", "leave_added", { title: "Leave added", body: `Leave for ${range(shaped)} was added for you.`, route: "/my-leave" });
    await emailLeave("added", shaped, therapist.userId, input.userId);
  } else {
    await notifyAdmins("Leave request", `${therapist.user.name} asked for leave: ${range(shaped)} (${days} day${days === 1 ? "" : "s"}).`, "/leave");
    await emailLeave("request", shaped, therapist.userId);
  }
  return { leave: shaped, conflicts: await leaveConflicts(therapistId, leave.startDate, leave.endDate) };
}

/** Admin approves or rejects a waiting request. Approving blocks the slots and re-checks the unpaid part. */
export async function decideLeave(leaveId: string, status: "APPROVED" | "REJECTED", adminId: string) {
  const l = await prisma.therapistLeave.findUnique({ where: { id: leaveId }, include: { therapist: { select: { userId: true } } } });
  if (!l) throw notFound("Leave");
  if (l.status !== "PENDING") throw conflict("LEAVE_DECIDED", `This leave is already ${l.status.toLowerCase()}`);
  const updated = await prisma.therapistLeave.update({ where: { id: l.id }, data: { status, approvedById: adminId, decidedAt: new Date() } });
  if (status === "APPROVED") await blockSlotsForLeave(updated.therapistId, updated.startDate, updated.endDate);
  await recalcUnpaid(updated.therapistId, yearOfLeave(updated));
  const leave = await prisma.therapistLeave.findUniqueOrThrow({ where: { id: l.id } });
  const shaped = shapeLeave(leave);
  await notifyUser(l.therapist.userId, "LEAVE_UPDATE", status === "APPROVED" ? "leave_approved" : "leave_rejected", {
    title: status === "APPROVED" ? "Leave approved" : "Leave not approved",
    body: `Your leave for ${range(shaped)} was ${status === "APPROVED" ? "approved" : "not approved"}.`,
    route: "/my-leave",
  });
  await emailLeave(status === "APPROVED" ? "approved" : "rejected", shaped, l.therapist.userId, adminId);
  return { leave: shaped, conflicts: status === "APPROVED" ? await leaveConflicts(leave.therapistId, leave.startDate, leave.endDate) : [] };
}

/** Withdraw a leave. A physio may withdraw their own waiting request; an admin may also cancel an approved one (its slots open again). */
export async function cancelLeave(leaveId: string, by: { userId: string; therapistId: string | null; isAdmin: boolean }) {
  const l = await prisma.therapistLeave.findUnique({ where: { id: leaveId }, include: { therapist: { select: { userId: true, user: { select: { name: true } } } } } });
  if (!l) throw notFound("Leave");
  const own = by.therapistId === l.therapistId;
  if (!by.isAdmin && !own) throw notFound("Leave");
  const allowed = l.status === "PENDING" || (by.isAdmin && l.status === "APPROVED");
  if (!allowed) throw conflict("LEAVE_DECIDED", l.status === "APPROVED" ? "Approved leave can only be cancelled by an admin" : `This leave is already ${l.status.toLowerCase()}`);
  const leave = await prisma.therapistLeave.update({ where: { id: l.id }, data: { status: "CANCELLED", decidedAt: new Date() } });
  if (l.status === "APPROVED") await freeSlotsForLeave(leave);
  await recalcUnpaid(leave.therapistId, yearOfLeave(leave));
  const shaped = shapeLeave({ ...leave, unpaidDays: new Prisma.Decimal(0) });
  if (by.isAdmin && !own) {
    await notifyUser(l.therapist.userId, "LEAVE_UPDATE", "leave_cancelled", { title: "Leave cancelled", body: `Your leave for ${range(shaped)} was cancelled by the clinic.`, route: "/my-leave" });
    await emailLeave("cancelled", shaped, l.therapist.userId, by.userId);
  }
  return shaped;
}
