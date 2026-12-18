import { Router, type Request } from "../../router";
import { z } from "zod";
import { prisma } from "@movement-hub/database";
import { created, handler, ok } from "../../lib/http";
import { audit } from "../../lib/audit";
import { forbidden, notFound } from "../../lib/http-error";
import { localDateTime, todayLocal } from "../../lib/time";
import { authorize, roleAllows } from "../../middleware/auth";
import { validate } from "../../middleware/validate";
import { balanceFor, cancelLeave, recalcUnpaid, createLeave, decideLeave, leaveConflicts, shapeLeave } from "./leave.service";

/**
 * Leave with a yearly allowance (see leave.service.ts for the rules).
 * Physios: /leave/me (balance + my requests), apply, withdraw a waiting request.
 * Admins: the request inbox, approve / reject, balances for every physio, set yearly days, record leave for someone.
 */
export const leaveRouter = Router();

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const yearQuery = z.object({ year: z.coerce.number().int().min(2020).max(2100).optional() });
const applyBody = z.object({ startDate: date, endDate: date, halfDay: z.enum(["AM", "PM"]).nullable().optional(), reason: z.string().max(300).optional() });

const thisYear = () => Number(todayLocal().slice(0, 4));
const yearOf = (req: Request) => (req.query.year ? Number(req.query.year) : thisYear());
const isAdmin = (req: Request) => roleAllows(req.user!.role, ["ADMIN"]);
const yearRange = (year: number) => ({ gte: localDateTime(`${year}-01-01`, "00:00"), lt: localDateTime(`${year + 1}-01-01`, "00:00") });

/** My balance for the year and my requests (newest first). Physios only: other staff have no leave record. */
leaveRouter.get(
  "/me",
  authorize("PHYSIOTHERAPIST"),
  validate({ query: yearQuery }),
  handler(async (req, res) => {
    const therapistId = req.user!.therapistId;
    if (!therapistId) throw forbidden("Only physiotherapists have a leave balance");
    const year = yearOf(req);
    const [balance, leaves, schedules] = await Promise.all([
      balanceFor(therapistId, year),
      prisma.therapistLeave.findMany({ where: { therapistId, startDate: yearRange(year) }, orderBy: { startDate: "desc" } }),
      prisma.therapistSchedule.findMany({ where: { therapistId, isActive: true }, select: { dayOfWeek: true } }),
    ]);
    // Working days let the app show "uses 3 days" before sending (empty = every day counts).
    ok(res, { balance, workingDays: schedules.map((x) => x.dayOfWeek), leaves: leaves.map((l) => shapeLeave(l)) });
  }),
);

/** Ask for leave (waits for an admin). */
leaveRouter.post(
  "/me",
  authorize("PHYSIOTHERAPIST"),
  validate({ body: applyBody }),
  handler(async (req, res) => {
    const therapistId = req.user!.therapistId;
    if (!therapistId) throw forbidden("Only physiotherapists can apply for leave");
    const r = await createLeave({ ...req.body, therapistId, byAdmin: false, userId: req.user!.id });
    await audit(req, "CREATE", "TherapistLeave", r.leave.id, null, r.leave);
    created(res, r);
  }),
);

/** Withdraw: a physio their own waiting request; an admin any waiting or approved leave. */
leaveRouter.post(
  "/:id/cancel",
  authorize("ADMIN", "PHYSIOTHERAPIST"),
  validate({ params: z.object({ id: z.string().uuid() }) }),
  handler(async (req, res) => {
    const leave = await cancelLeave(req.params.id, { userId: req.user!.id, therapistId: req.user!.therapistId, isAdmin: isAdmin(req) });
    await audit(req, "UPDATE", "TherapistLeave", leave.id, null, leave);
    ok(res, leave);
  }),
);

/**
 * Admin inbox. `status=PENDING` (default) lists waiting requests, oldest first, each with the physio's balance and the
 * bookings it would clash with; `status=ALL` lists the year's leave, newest first.
 */
leaveRouter.get(
  "/requests",
  authorize("ADMIN"),
  validate({ query: yearQuery.extend({ status: z.enum(["PENDING", "ALL"]).default("PENDING") }) }),
  handler(async (req, res) => {
    const pending = req.query.status !== "ALL";
    const leaves = await prisma.therapistLeave.findMany({
      where: pending ? { status: "PENDING" } : { startDate: yearRange(yearOf(req)) },
      include: { therapist: { select: { user: { select: { name: true } } } } },
      orderBy: { startDate: pending ? "asc" : "desc" },
    });
    const rows = await Promise.all(
      leaves.map(async (l) => {
        const shaped = shapeLeave(l);
        if (!pending) return shaped;
        const [balance, conflicts] = await Promise.all([balanceFor(l.therapistId, Number(shaped.startDate.slice(0, 4))), leaveConflicts(l.therapistId, l.startDate, l.endDate)]);
        return { ...shaped, balance, conflicts };
      }),
    );
    ok(res, rows);
  }),
);

/** Approve or reject a waiting request. */
leaveRouter.post(
  "/:id/decide",
  authorize("ADMIN"),
  validate({ params: z.object({ id: z.string().uuid() }), body: z.object({ status: z.enum(["APPROVED", "REJECTED"]) }) }),
  handler(async (req, res) => {
    const r = await decideLeave(req.params.id, req.body.status, req.user!.id);
    await audit(req, "UPDATE", "TherapistLeave", r.leave.id, null, r.leave);
    ok(res, r);
  }),
);

/** Every active physio's allowance, used, waiting and left for the year. */
leaveRouter.get(
  "/balances",
  authorize("ADMIN"),
  validate({ query: yearQuery }),
  handler(async (req, res) => {
    const year = yearOf(req);
    const therapists = await prisma.therapist.findMany({
      where: { isActive: true, user: { deletedAt: null, isActive: true } },
      select: { id: true, user: { select: { name: true } } },
      orderBy: { user: { name: "asc" } },
    });
    const rows = await Promise.all(therapists.map(async (t) => ({ therapistId: t.id, name: t.user.name, ...(await balanceFor(t.id, year)) })));
    ok(res, { year, rows });
  }),
);

/** Set a physio's leave days for a year. */
leaveRouter.put(
  "/allowance",
  authorize("ADMIN"),
  validate({ body: z.object({ therapistId: z.string().uuid(), year: z.number().int().min(2020).max(2100), days: z.number().min(0).max(365).multipleOf(0.5) }) }),
  handler(async (req, res) => {
    const { therapistId, year, days } = req.body as { therapistId: string; year: number; days: number };
    const t = await prisma.therapist.findUnique({ where: { id: therapistId }, select: { id: true } });
    if (!t) throw notFound("Physiotherapist");
    const key = { therapistId_year: { therapistId, year } };
    const before = await prisma.leaveAllowance.findUnique({ where: key });
    const a = await prisma.leaveAllowance.upsert({ where: key, create: { therapistId, year, days }, update: { days } });
    await audit(req, before ? "UPDATE" : "CREATE", "LeaveAllowance", a.id, before, a);
    await recalcUnpaid(therapistId, year);
    ok(res, await balanceFor(therapistId, year));
  }),
);

/** Admin records leave for a physio (approved at once). */
leaveRouter.post(
  "/",
  authorize("ADMIN"),
  validate({ body: applyBody.extend({ therapistId: z.string().uuid() }) }),
  handler(async (req, res) => {
    const r = await createLeave({ ...req.body, byAdmin: true, userId: req.user!.id });
    await audit(req, "CREATE", "TherapistLeave", r.leave.id, null, r.leave);
    created(res, r);
  }),
);
