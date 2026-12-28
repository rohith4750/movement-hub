import { Router } from "../../router";
import bcrypt from "bcryptjs";
import { randomInt } from "node:crypto";
import { z } from "zod";
import { prisma, type Prisma } from "@movement-hub/database";
import { created, handler, idParam, ok, q } from "../../lib/http";
import { audit } from "../../lib/audit";
import { badRequest, forbidden, HttpError, notFound } from "../../lib/http-error";
import { addMinutes, dayRange, localDateTime, todayLocal } from "../../lib/time";
import { authorize, STAFF } from "../../middleware/auth";
import { validate } from "../../middleware/validate";
import { phoneSchema } from "../../lib/validators";
import { createLeave, decideLeave, shapeLeave } from "../leave/leave.service";
import { deleteStaffUser } from "../users/user.service";
import { pinFields, pinSchema } from "../../lib/pin";
import { sendWelcomeEmail } from "../../lib/mailer";
import { generateHalfHourDayGrid } from "../scheduling/scheduling.service";

/** A 10-character password without look-alike characters (0/O, 1/l/I), made when the admin leaves the password out. */
function makePassword() {
  const chars = "ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
  return Array.from({ length: 10 }, () => chars[randomInt(chars.length)]).join("");
}

export const therapistRouter = Router();
export const specializationRouter = Router();
export const slotRouter = Router();

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:mm");
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const day = z.enum(["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"]);

const include = {
  user: { select: { id: true, name: true, email: true, phone: true, isActive: true, role: true } },
  specializations: { include: { specialization: true } },
} satisfies Prisma.TherapistInclude;

const therapistBody = z.object({
  registrationNo: z.string().optional(),
  qualification: z.string().min(2),
  experienceYears: z.number().int().min(0).default(0),
  bio: z.string().optional(),
  colorTag: z.string().optional(),
  isAvailableForHomeVisit: z.boolean().default(false),
  specializationIds: z.array(z.string().uuid()).default([]),
});

/* ─────────────── Therapists ─────────────── */

const listQuery = z.object({ specializationId: z.string().uuid().optional(), homeVisit: z.coerce.boolean().optional(), includeInactive: z.coerce.boolean().optional() });

therapistRouter.get(
  "/",
  validate({ query: listQuery }),
  handler(async (req, res) => {
    const query = q<z.infer<typeof listQuery>>(req);
    const list = await prisma.therapist.findMany({
      where: {
        user: { deletedAt: null },
        isActive: query.includeInactive ? undefined : true,
        isAvailableForHomeVisit: query.homeVisit,
        ...(query.specializationId ? { specializations: { some: { specializationId: query.specializationId } } } : {}),
      },
      // pinHash is read only to report whether a PIN exists; it is never sent to the client.
      include: { ...include, user: { select: { ...include.user.select, pinHash: true } } },
      orderBy: { createdAt: "asc" },
    });
    ok(res, list.map(({ user: { pinHash, ...user }, ...t }) => ({ ...t, user: { ...user, hasPin: !!pinHash } })));
  }),
);

therapistRouter.post(
  "/",
  authorize("ADMIN"),
  validate({
    body: therapistBody.extend({
      name: z.string().min(2),
      email: z.string().email().toLowerCase(),
      phone: phoneSchema,
      // Optional: when left out the system makes one and emails it to the physio.
      password: z.string().min(8, "Password must be at least 8 characters").optional(),
      pin: pinSchema, // mobile-app PIN
      // PHYSIOTHERAPIST: a junior physio. SUPER_ADMIN: an MH Admin (founder) who also treats patients: full control
      // of the clinic and the juniors, and bookable like any physio. Only an MH Admin can create another.
      access: z.enum(["PHYSIOTHERAPIST", "SUPER_ADMIN"]).default("PHYSIOTHERAPIST"),
    }),
  }),
  handler(async (req, res) => {
    const { name, email, phone, password: given, pin, specializationIds, access, ...profile } = req.body;
    if (access === "SUPER_ADMIN" && req.user!.role !== "SUPER_ADMIN") throw forbidden("Only an MH Admin can add another MH Admin");
    const password: string = given ?? makePassword();
    const branchId = req.user!.branchId ?? (await prisma.branch.findFirstOrThrow()).id;
    const user = await prisma.user.create({
      data: {
        name, email, phone, role: access, branchId, passwordHash: await bcrypt.hash(password, 10), ...(await pinFields(pin)),
        therapist: {
          create: { ...profile, branchId, specializations: { create: specializationIds.map((specializationId: string) => ({ specializationId })) } },
        },
      },
      include: { therapist: { include } },
    });
    await audit(req, "CREATE", "Therapist", user.therapist!.id, null, user.therapist);
    // A made-up password is emailed to the physio. If the email can't be sent, the admin is shown it once to pass on.
    if (given) return created(res, user.therapist);
    const mail = await sendWelcomeEmail({ to: email, name, password, roleText: access === "SUPER_ADMIN" ? "an MH Admin and physiotherapist" : "a physiotherapist" });
    created(res, { ...user.therapist, emailed: mail.delivered, ...(mail.delivered ? {} : { tempPassword: password }) });
  }),
);

/**
 * An MH Admin (founder) who also treats patients: attach a physio profile to their existing login, so they can be
 * booked, add free time and treat like any physio, and keep full control. Turning it on again reuses their old profile
 * (past visits stay linked). They sign out and in once for the app to pick it up.
 */
therapistRouter.post(
  "/for-user/:userId",
  authorize("ADMIN"),
  validate({ params: z.object({ userId: z.string().uuid() }), body: therapistBody }),
  handler(async (req, res) => {
    if (req.user!.role !== "SUPER_ADMIN") throw forbidden("Only an MH Admin can do this");
    const userId = req.params.userId as string;
    const user = await prisma.user.findFirst({ where: { id: userId, deletedAt: null } });
    if (!user) throw notFound("User");
    if (user.role !== "SUPER_ADMIN") throw badRequest("Only an MH Admin can also treat patients this way. Add physios from Therapists.", "NOT_MH_ADMIN");
    const { specializationIds, ...profile } = req.body as z.infer<typeof therapistBody>;
    const existing = await prisma.therapist.findUnique({ where: { userId } });
    const t = existing
      ? await prisma.therapist.update({ where: { id: existing.id }, data: { ...profile, isActive: true } })
      : await prisma.therapist.create({
          data: { ...profile, userId, branchId: user.branchId ?? (await prisma.branch.findFirstOrThrow()).id, specializations: { create: specializationIds.map((specializationId: string) => ({ specializationId })) } },
        });
    await audit(req, existing ? "UPDATE" : "CREATE", "Therapist", t.id, existing, t);
    created(res, t);
  }),
);

/**
 * Change an existing physio's access: SUPER_ADMIN makes them an MH Admin (founder) who keeps treating their patients
 * (same login, PIN, patients, slots and visits); PHYSIOTHERAPIST makes them a junior again. Only an MH Admin can do
 * this, and not on themselves. They sign out and in once (or wait a few minutes) for the app to show the change.
 */
therapistRouter.patch(
  "/:id/access",
  authorize("ADMIN"),
  validate({ params: idParam, body: z.object({ access: z.enum(["PHYSIOTHERAPIST", "SUPER_ADMIN"]) }) }),
  handler(async (req, res) => {
    if (req.user!.role !== "SUPER_ADMIN") throw forbidden("Only an MH Admin can change access");
    const t = await prisma.therapist.findUnique({ where: { id: req.params.id as string }, include: { user: { select: { id: true, role: true } } } });
    if (!t) throw notFound("Physiotherapist");
    if (t.user.id === req.user!.id) throw badRequest("You can't change your own access", "SELF");
    const access = req.body.access as "PHYSIOTHERAPIST" | "SUPER_ADMIN";
    if (t.user.role === access) return ok(res, { role: access });
    if (access === "PHYSIOTHERAPIST" && (await prisma.user.count({ where: { role: "SUPER_ADMIN", deletedAt: null, isActive: true } })) <= 1) {
      throw badRequest("At least one MH Admin must remain", "LAST_ADMIN");
    }
    const u = await prisma.user.update({ where: { id: t.user.id }, data: { role: access }, select: { id: true, role: true } });
    await audit(req, "UPDATE", "User", u.id, { role: t.user.role }, { role: u.role });
    ok(res, u);
  }),
);

/** The MH Admin stops treating patients: they leave the physio list and booking; past visits stay. */
therapistRouter.delete(
  "/for-user/:userId",
  authorize("ADMIN"),
  validate({ params: z.object({ userId: z.string().uuid() }) }),
  handler(async (req, res) => {
    if (req.user!.role !== "SUPER_ADMIN") throw forbidden("Only an MH Admin can do this");
    const t = await prisma.therapist.findUnique({ where: { userId: req.params.userId as string } });
    if (!t) throw notFound("Physio profile");
    const upcoming = await prisma.appointment.count({ where: { therapistId: t.id, status: { in: ["SCHEDULED", "CONFIRMED", "CHECKED_IN", "IN_PROGRESS"] } } });
    if (upcoming) throw badRequest(`They still have ${upcoming} upcoming ${upcoming === 1 ? "visit" : "visits"}. Reschedule them to another physio first.`, "HAS_UPCOMING");
    const off = await prisma.therapist.update({ where: { id: t.id }, data: { isActive: false } });
    await prisma.therapistSlot.deleteMany({ where: { therapistId: t.id, status: "AVAILABLE", startAt: { gt: new Date() } } });
    await audit(req, "UPDATE", "Therapist", t.id, { isActive: true }, { isActive: false });
    ok(res, off);
  }),
);

therapistRouter.get("/:id", validate({ params: idParam }), handler(async (req, res) => {
  ok(res, await prisma.therapist.findUniqueOrThrow({ where: { id: req.params.id }, include: { ...include, schedules: true } }));
}));

therapistRouter.patch(
  "/:id",
  authorize("ADMIN"),
  validate({ params: idParam, body: therapistBody.partial().extend({ name: z.string().min(2).optional(), phone: phoneSchema.optional() }) }),
  handler(async (req, res) => {
    const { specializationIds, name, phone, ...profile } = req.body;
    const t = await prisma.$transaction(async (tx) => {
      const current = await tx.therapist.findUniqueOrThrow({ where: { id: req.params.id } });
      if (name || phone) await tx.user.update({ where: { id: current.userId }, data: { name, phone } });
      if (specializationIds) {
        await tx.therapistSpecialization.deleteMany({ where: { therapistId: current.id } });
        await tx.therapistSpecialization.createMany({ data: specializationIds.map((specializationId: string) => ({ therapistId: current.id, specializationId })) });
      }
      return tx.therapist.update({ where: { id: current.id }, data: profile, include });
    });
    await audit(req, "UPDATE", "Therapist", t.id, null, req.body);
    ok(res, t);
  }),
);

therapistRouter.patch(
  "/:id/status",
  authorize("ADMIN"),
  validate({ params: idParam, body: z.object({ isActive: z.boolean() }) }),
  handler(async (req, res) => {
    const t = await prisma.therapist.update({ where: { id: req.params.id }, data: { isActive: req.body.isActive, user: { update: { isActive: req.body.isActive } } } });
    if (!req.body.isActive) {
      await prisma.therapistSlot.updateMany({ where: { therapistId: t.id, status: "AVAILABLE", startAt: { gt: new Date() } }, data: { status: "BLOCKED" } });
    }
    await audit(req, "UPDATE", "Therapist", t.id, null, { isActive: t.isActive });
    ok(res, t);
  }),
);

therapistRouter.delete(
  "/:id",
  authorize("ADMIN"),
  validate({ params: idParam }),
  handler(async (req, res) => {
    const t = await prisma.therapist.findUniqueOrThrow({ where: { id: req.params.id } });
    const result = await deleteStaffUser(t.userId, req.user!.id);
    await audit(req, "DELETE", "Therapist", t.id, null, result);
    ok(res, result);
  }),
);

/* ─────────────── Weekly schedule ─────────────── */

const scheduleDay = z
  .object({ dayOfWeek: day, startTime: time, endTime: time, breakStart: time.optional(), breakEnd: time.optional(), slotMinutes: z.number().int().min(10).max(120).default(30) })
  .refine((d) => d.startTime < d.endTime, "startTime must be before endTime")
  .refine((d) => !d.breakStart === !d.breakEnd, "Provide both breakStart and breakEnd")
  .refine((d) => !d.breakStart || (d.breakStart >= d.startTime && d.breakEnd! <= d.endTime && d.breakStart < d.breakEnd!), "Break must be inside working hours");

therapistRouter.get("/:id/schedule", authorize(...STAFF), validate({ params: idParam }), handler(async (req, res) => {
  ok(res, await prisma.therapistSchedule.findMany({ where: { therapistId: req.params.id }, orderBy: { dayOfWeek: "asc" } }));
}));

/**
 * Weekly schedules are gone: physios create their own slots day by day (POST /:id/slots). Saving a weekly pattern
 * used to delete every future free slot and rebuild it, which would now wipe the slots physios made, so it is refused.
 */
therapistRouter.put(
  "/:id/schedule",
  authorize("ADMIN"),
  handler(async () => {
    throw new HttpError(410, "WEEKLY_SCHEDULE_REMOVED", "Weekly schedules are no longer used. Update the app, then add slots under My slots.");
  }),
);

/* ─────────────── Leaves ─────────────── */

therapistRouter.get("/:id/leaves", authorize("ADMIN", "PHYSIOTHERAPIST"), validate({ params: idParam }), handler(async (req, res) => {
  if (req.user!.role === "PHYSIOTHERAPIST" && req.user!.therapistId !== req.params.id) throw forbidden();
  const leaves = await prisma.therapistLeave.findMany({ where: { therapistId: req.params.id }, orderBy: { startDate: "desc" } });
  ok(res, leaves.map((l) => ({ ...shapeLeave(l), startDate: l.startDate, endDate: l.endDate })));
}));

/** Older app versions: apply (physio) or record (admin) leave. Same rules as /leave (allowance, working days, overlap). */
therapistRouter.post(
  "/:id/leaves",
  authorize("ADMIN", "PHYSIOTHERAPIST"),
  validate({
    params: idParam,
    body: z.object({ startDate: date, endDate: date, halfDay: z.enum(["AM", "PM"]).nullable().optional(), reason: z.string().optional() }).refine((b) => b.startDate <= b.endDate, "startDate must be before endDate"),
  }),
  handler(async (req, res) => {
    if (req.user!.role === "PHYSIOTHERAPIST" && req.user!.therapistId !== req.params.id) throw forbidden();
    const byAdmin = req.user!.role === "ADMIN" || req.user!.role === "SUPER_ADMIN";
    const r = await createLeave({ ...req.body, therapistId: req.params.id, byAdmin, userId: req.user!.id });
    await audit(req, "CREATE", "TherapistLeave", r.leave.id, null, r.leave);
    created(res, r);
  }),
);

/** Older app versions: approve / reject. */
therapistRouter.patch(
  "/:id/leaves/:leaveId",
  authorize("ADMIN"),
  validate({ params: idParam.extend({ leaveId: z.string().uuid() }), body: z.object({ status: z.enum(["APPROVED", "REJECTED"]) }) }),
  handler(async (req, res) => {
    const r = await decideLeave(req.params.leaveId, req.body.status, req.user!.id);
    await audit(req, "UPDATE", "TherapistLeave", r.leave.id, null, r.leave);
    ok(res, r);
  }),
);

/* ─────────────── Slots ─────────────── */

const rangeQuery = z.object({ from: date.default(() => todayLocal()), to: date.optional(), status: z.enum(["AVAILABLE", "BOOKED", "BLOCKED"]).optional() });

therapistRouter.get(
  "/:id/slots",
  validate({ params: idParam, query: rangeQuery }),
  handler(async (req, res) => {
    const query = q<z.infer<typeof rangeQuery>>(req);
    const to = query.to ?? query.from;
    ok(
      res,
      await prisma.therapistSlot.findMany({
        where: { therapistId: req.params.id, status: query.status, startAt: { gte: dayRange(query.from).gte, lt: dayRange(to).lt } },
        orderBy: { startAt: "asc" },
        include: { appointment: { select: { id: true, status: true, type: true, patient: { select: { id: true, firstName: true, lastName: true } } } } },
      }),
    );
  }),
);

/** Slots may only be from 6 AM to 9 PM, and these lengths. */
export const SLOT_DAY = { first: "06:00", last: "21:00" } as const;
/** Free time is added as 30-minute pieces, with a 15-minute piece when a window ends on a quarter hour (10:30–10:45). */
export const SLOT_LENGTHS = [15, 30, 45, 60, 90] as const;

/** The owner/admin can manage any physio's slots; a physio only their own. */
function assertCanManageSlots(user: { role: string; therapistId: string | null }, therapistId: string) {
  if (user.role === "SUPER_ADMIN" || user.role === "ADMIN") return;
  if (user.role === "PHYSIOTHERAPIST" && user.therapistId === therapistId) return;
  throw forbidden("You can only change your own slots");
}

const newSlot = z
  .object({ date, start: time, minutes: z.number().int().refine((m) => (SLOT_LENGTHS as readonly number[]).includes(m), "Slot length must be 15, 30, 45, 60 or 90 minutes") })
  .refine((x) => x.start >= SLOT_DAY.first && addMinutes(x.start, x.minutes) <= SLOT_DAY.last, "Slots must be between 6:00 AM and 9:00 PM");

/**
 * Create slots for a physio (one, or a whole day copied to other dates). A slot can't overlap another of their slots,
 * fall in approved leave, or start in the past. With skipClashes those are left out and listed; without it, nothing
 * is created if any clash.
 */
therapistRouter.post(
  "/:id/slots",
  authorize("ADMIN", "PHYSIOTHERAPIST"),
  validate({ params: idParam, body: z.object({ slots: z.array(newSlot).min(1).max(300), skipClashes: z.boolean().default(false) }) }),
  handler(async (req, res) => {
    const therapistId = req.params.id as string;
    assertCanManageSlots(req.user!, therapistId);
    const body = req.body as { slots: z.infer<typeof newSlot>[]; skipClashes: boolean };
    const therapist = await prisma.therapist.findUnique({ where: { id: therapistId }, select: { isActive: true } });
    if (!therapist?.isActive) throw notFound("Physiotherapist");

    const wanted = body.slots
      .map((x) => ({ ...x, startAt: localDateTime(x.date, x.start), endAt: localDateTime(x.date, addMinutes(x.start, x.minutes)) }))
      .sort((a, b) => a.startAt.getTime() - b.startAt.getTime());
    const lo = wanted[0].startAt;
    const hi = wanted[wanted.length - 1].endAt;
    const [existing, leaves] = await Promise.all([
      prisma.therapistSlot.findMany({ where: { therapistId, startAt: { lt: hi }, endAt: { gt: lo } }, select: { startAt: true, endAt: true } }),
      prisma.therapistLeave.findMany({ where: { therapistId, status: "APPROVED", startDate: { lt: hi }, endDate: { gt: lo } }, select: { startDate: true, endDate: true } }),
    ]);

    const now = new Date();
    const taken = existing.map((e) => ({ startAt: e.startAt, endAt: e.endAt }));
    const ok_: typeof wanted = [];
    const skipped: { date: string; start: string; reason: string }[] = [];
    for (const w of wanted) {
      const reason =
        w.startAt <= now ? "already passed"
        : leaves.some((l) => w.startAt < l.endDate && w.endAt > l.startDate) ? "on leave"
        : taken.some((t) => w.startAt < t.endAt && w.endAt > t.startAt) ? "overlaps another slot"
        : null;
      if (reason) skipped.push({ date: w.date, start: w.start, reason });
      else {
        ok_.push(w);
        taken.push({ startAt: w.startAt, endAt: w.endAt });
      }
    }
    if (skipped.length && !body.skipClashes) {
      const first = skipped[0];
      throw badRequest(`${first.date} ${first.start}: ${first.reason}.`, "SLOT_CLASH", { skipped });
    }
    const made = await prisma.therapistSlot.createMany({ data: ok_.map((w) => ({ therapistId, startAt: w.startAt, endAt: w.endAt })), skipDuplicates: true });
    await audit(req, "CREATE", "TherapistSlot", therapistId, null, { slots: ok_.map((w) => `${w.date} ${w.start} ${w.minutes}m`) });
    ok(res, { created: made.count, skipped });
  }),
);

/**
 * One-click 6:00 AM – 9:00 PM half-hour slot grid (30-min atomic pieces so 1-hour sessions
 * can start every 30 minutes: 06:00–07:00, 06:30–07:30, ..., 20:00–21:00).
 * Booking either overlapping window automatically locks & blocks its conflicting neighbours.
 */
therapistRouter.post(
  "/:id/slots/day-grid",
  authorize("ADMIN", "PHYSIOTHERAPIST"),
  validate({
    params: idParam,
    body: z.object({
      from: date.default(() => todayLocal()),
      to: date.optional(),
      startTime: time.optional(),
      endTime: time.optional(),
    }),
  }),
  handler(async (req, res) => {
    const therapistId = req.params.id as string;
    assertCanManageSlots(req.user!, therapistId);
    const body = req.body as { from: string; to?: string; startTime?: string; endTime?: string };
    const therapist = await prisma.therapist.findUnique({ where: { id: therapistId }, select: { isActive: true } });
    if (!therapist?.isActive) throw notFound("Physiotherapist");
    const result = await generateHalfHourDayGrid(therapistId, body.from, body.to ?? body.from, {
      startTime: body.startTime,
      endTime: body.endTime,
    });
    await audit(req, "CREATE", "TherapistSlot", therapistId, null, { dayGrid: true, from: body.from, to: body.to ?? body.from, created: result.created });
    ok(res, result);
  }),
);

/** Remove a free slot (a physio their own, or the owner/admin). A booked slot must be cancelled or moved first. */
slotRouter.delete(
  "/:id",
  authorize("ADMIN", "PHYSIOTHERAPIST"),
  validate({ params: idParam }),
  handler(async (req, res) => {
    const slot = await prisma.therapistSlot.findUnique({ where: { id: req.params.id as string }, include: { appointment: { select: { id: true } } } });
    if (!slot) throw notFound("Slot");
    assertCanManageSlots(req.user!, slot.therapistId);
    if (slot.appointment) throw badRequest("This slot has a visit booked. Cancel or move the visit first.", "SLOT_BOOKED");
    await prisma.therapistSlot.delete({ where: { id: slot.id } });
    await audit(req, "DELETE", "TherapistSlot", slot.id, slot, null);
    ok(res, { deleted: true });
  }),
);

slotRouter.patch(
  "/:id",
  authorize("ADMIN", "RECEPTIONIST"),
  validate({ params: idParam, body: z.object({ status: z.enum(["AVAILABLE", "BLOCKED"]) }) }),
  handler(async (req, res) => {
    const slot = await prisma.therapistSlot.findUniqueOrThrow({ where: { id: req.params.id }, include: { appointment: true } });
    if (slot.appointment) throw forbidden("Slot has an appointment. Cancel or reschedule it first.");
    ok(res, await prisma.therapistSlot.update({ where: { id: slot.id }, data: { status: req.body.status } }));
  }),
);

/* ─────────────── Specializations ─────────────── */

specializationRouter.get("/", handler(async (_req, res) => ok(res, await prisma.specialization.findMany({ orderBy: { name: "asc" } }))));

specializationRouter.post(
  "/",
  authorize("ADMIN"),
  validate({ body: z.object({ name: z.string().min(2), description: z.string().optional() }) }),
  handler(async (req, res) => created(res, await prisma.specialization.create({ data: req.body }))),
);
