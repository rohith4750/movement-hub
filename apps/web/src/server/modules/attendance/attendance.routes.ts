import { Router, type Request } from "../../router";
import { z } from "zod";
import { prisma, type Role } from "@movement-hub/database";
import { handler, ok } from "../../lib/http";
import { audit } from "../../lib/audit";
import { badRequest, forbidden, notFound } from "../../lib/http-error";
import { authorize, roleAllows, STAFF } from "../../middleware/auth";
import { validate } from "../../middleware/validate";
import { CLINIC_INFO } from "../../../lib/clinic-info";
import { addDays, dateOnly, dayRange, localDateString, localDateTime, localDayCode, localTimeString, todayLocal } from "../../lib/time";

/**
 * Staff attendance: each staff member checks in when they arrive and out when they leave.
 * "Late" and "absent" are not stored; they are worked out when read:
 * - a physio is expected at their first slot of that day (no slots = day off); physios create their own slots;
 * - everyone else is expected at the clinic opening time;
 * - an approved leave covering the day means "on leave", never "absent".
 */
export const attendanceRouter = Router();

/** Minutes after the expected start before a check-in counts as late. */
const LATE_GRACE_MIN = 10;
/** Roles that appear on the register. The owner (SUPER_ADMIN) only appears if they checked in. */
const REGISTER_ROLES: Role[] = ["ADMIN", "RECEPTIONIST", "PHYSIOTHERAPIST", "ACCOUNTANT"];

type Status = "PRESENT" | "LATE" | "ABSENT" | "ON_LEAVE" | "OFF" | "NOT_YET";

const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const timeStr = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

async function branchOf(req: Request) {
  return req.user!.branchId ?? (await prisma.branch.findFirstOrThrow({ orderBy: { createdAt: "asc" } })).id;
}

type Expect = { start: string | null; onLeave: boolean; off: boolean };
type TherapistDays = { slots: { startAt: Date }[]; leaves: { startDate: Date; endDate: Date }[] };

/** What a person was expected to do on `date`. Mon–Sat default to clinic opening time (or earlier booked slot); Sundays & holidays are off. */
function expectFor(t: TherapistDays | null | undefined, date: string, opening: string, isHoliday = false): Expect {
  if (localDayCode(date) === "SUN" || isHoliday) return { start: null, onLeave: false, off: true };
  if (!t) return { start: opening, onLeave: false, off: false };
  const day = dayRange(date);
  const first = t.slots.find((x) => x.startAt >= day.gte && x.startAt < day.lt);
  const onLeave = t.leaves.some((l) => l.startDate < day.lt && l.endDate >= day.gte);
  const start = first && localTimeString(first.startAt) < opening ? localTimeString(first.startAt) : opening;
  return { start, onLeave, off: false };
}

const therapistDays = (from: string, toExclusive: string) => ({
  userId: true,
  slots: { where: { startAt: { gte: dayRange(from).gte, lt: dayRange(toExclusive).gte } }, orderBy: { startAt: "asc" as const }, select: { startAt: true } },
  leaves: { where: { status: "APPROVED" as const, startDate: { lt: dayRange(toExclusive).gte }, endDate: { gte: dayRange(from).gte } }, select: { startDate: true, endDate: true } },
});

async function openingTime(branchId: string) {
  const s = await prisma.hospitalSetting.findUnique({ where: { branchId }, select: { openingTime: true } });
  return s?.openingTime ?? "09:00";
}

/** What each person was expected to do on `date`: start time, or why they were not expected. */
async function expectations(userIds: string[], date: string, branchId: string) {
  const [opening, therapists, holiday] = await Promise.all([
    openingTime(branchId),
    prisma.therapist.findMany({ where: { userId: { in: userIds } }, select: therapistDays(date, addDays(date, 1)) }),
    prisma.clinicHoliday.findUnique({ where: { branchId_date: { branchId, date: dateOnly(date) } }, select: { id: true } }),
  ]);
  const byUser = new Map(therapists.map((t) => [t.userId, t]));
  return (userId: string) => expectFor(byUser.get(userId), date, opening, !!holiday);
}

function statusOf(
  date: string,
  exp: Expect,
  rec: { checkInAt: Date } | undefined,
): { status: Status; lateBy: number } {
  if (rec) {
    if (!exp.start) return { status: "PRESENT", lateBy: 0 };
    const lateBy = Math.round((rec.checkInAt.getTime() - localDateTime(date, exp.start).getTime()) / 60_000);
    return lateBy > LATE_GRACE_MIN ? { status: "LATE", lateBy } : { status: "PRESENT", lateBy: 0 };
  }
  if (exp.onLeave) return { status: "ON_LEAVE", lateBy: 0 };
  if (exp.off || !exp.start) return { status: "OFF", lateBy: 0 };
  const today = todayLocal();
  if (date > today) return { status: "NOT_YET", lateBy: 0 };
  if (date === today && Date.now() <= localDateTime(date, exp.start).getTime() + LATE_GRACE_MIN * 60_000) return { status: "NOT_YET", lateBy: 0 };
  return { status: "ABSENT", lateBy: 0 };
}

const shape = (r: { checkInAt: Date; checkOutAt: Date | null; markedById: string | null; note?: string | null } | null | undefined) =>
  r ? { checkInAt: r.checkInAt, checkOutAt: r.checkOutAt, checkIn: localTimeString(r.checkInAt), checkOut: r.checkOutAt ? localTimeString(r.checkOutAt) : null, markedByAdmin: !!r.markedById, note: r.note ?? null } : null;

/** My attendance today: whether I've checked in, and when I'm expected. */
attendanceRouter.get(
  "/me",
  authorize(...STAFF),
  handler(async (req, res) => {
    const date = todayLocal();
    const userId = req.user!.id;
    const [rec, expOf] = await Promise.all([
      prisma.staffAttendance.findUnique({ where: { userId_date: { userId, date: dateOnly(date) } } }),
      expectations([userId], date, await branchOf(req)),
    ]);
    const exp = expOf(userId);
    const s = statusOf(date, exp, rec ?? undefined);
    ok(res, { date, expectedStart: exp.start, onLeave: exp.onLeave, off: exp.off, ...s, record: shape(rec) });
  }),
);

/** Metres between two GPS points (haversine). */
function distanceM(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }) {
  const rad = (d: number) => (d * Math.PI) / 180;
  const h = Math.sin(rad(b.latitude - a.latitude) / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(rad(b.longitude - a.longitude) / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(h));
}

/** "850 m" / "2.3 km". */
const farText = (m: number) => (m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`);

const checkInBody = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  /** GPS accuracy radius in metres, as the phone reports it. */
  accuracy: z.number().nonnegative().optional(),
  /** Android flags positions that come from a fake-location app. */
  mocked: z.boolean().optional(),
});

/**
 * Check in now, only from the clinic: the phone's GPS position must be within CLINIC_INFO.checkInRadiusM of the
 * clinic. Up to 100 m of the phone's reported GPS error is forgiven, because a fix indoors is often that loose.
 * Tapping twice keeps the first check-in time.
 */
attendanceRouter.post(
  "/check-in",
  authorize(...STAFF),
  handler(async (req, res) => {
    const date = todayLocal();
    const userId = req.user!.id;
    const pos = checkInBody.safeParse(req.body ?? {});
    if (!pos.success) throw badRequest("Turn on location to check in. Your location is used to confirm you're at the clinic.", "LOCATION_REQUIRED");
    if (pos.data.mocked) throw badRequest("A fake-location app is on. Turn it off to check in.", "LOCATION_MOCKED");
    const away = distanceM(pos.data, CLINIC_INFO.location);
    const slack = Math.min(pos.data.accuracy ?? 0, 100);
    if (away - slack > CLINIC_INFO.checkInRadiusM) {
      throw badRequest(`You're ${farText(away)} from the clinic. Check in when you reach the clinic.`, "NOT_AT_CLINIC", { distanceM: Math.round(away) });
    }
    const rec = await prisma.staffAttendance.upsert({
      where: { userId_date: { userId, date: dateOnly(date) } },
      create: { userId, date: dateOnly(date), checkInAt: new Date() },
      update: {},
    });
    ok(res, shape(rec));
  }),
);

/** Check out now. Checking out again moves the time to now (e.g. you came back and stayed late). */
attendanceRouter.post(
  "/check-out",
  authorize(...STAFF),
  handler(async (req, res) => {
    const date = todayLocal();
    const userId = req.user!.id;
    const rec = await prisma.staffAttendance.findUnique({ where: { userId_date: { userId, date: dateOnly(date) } } });
    if (!rec) throw badRequest("Check in first", "NOT_CHECKED_IN");
    ok(res, shape(await prisma.staffAttendance.update({ where: { id: rec.id }, data: { checkOutAt: new Date() } })));
  }),
);

/**
 * One person's month, newest day first, with totals. Staff see their own; an admin can pass `userId` to see anyone's.
 * Days after today are left out, and so are days before tracking began for them: before the clinic's first-ever
 * check-in (when attendance went live) or before they joined, whichever is later. Those days are not "absent".
 */
attendanceRouter.get(
  "/history",
  authorize(...STAFF),
  validate({ query: z.object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional(), userId: z.string().uuid().optional() }) }),
  handler(async (req, res) => {
    const me = req.user!;
    const userId = (req.query.userId as string | undefined) ?? me.id;
    if (userId !== me.id && !roleAllows(me.role, ["ADMIN"])) throw forbidden();
    const today = todayLocal();
    const month = (req.query.month as string | undefined) ?? today.slice(0, 7);
    const first = `${month}-01`;
    const nextMonth = addDays(`${month}-28`, 4).slice(0, 7) + "-01";
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, name: true, role: true, branchId: true, createdAt: true } });
    if (!user) throw notFound("Staff member");
    const firstEver = await prisma.staffAttendance.findFirst({ orderBy: { date: "asc" }, select: { date: true } });
    const live = firstEver ? firstEver.date.toISOString().slice(0, 10) : today;
    const from = [first, live, localDateString(user.createdAt)].sort()[2];
    const last = [addDays(nextMonth, -1), today].sort()[0];
    const branchId = user.branchId ?? (await prisma.branch.findFirstOrThrow({ orderBy: { createdAt: "asc" } })).id;
    const [opening, therapist, records, holidays] = await Promise.all([
      openingTime(branchId),
      prisma.therapist.findUnique({ where: { userId }, select: therapistDays(first, nextMonth) }),
      prisma.staffAttendance.findMany({ where: { userId, date: { gte: dateOnly(first), lt: dateOnly(nextMonth) } } }),
      prisma.clinicHoliday.findMany({ where: { branchId, date: { gte: dateOnly(first), lt: dateOnly(nextMonth) } }, select: { date: true } }),
    ]);
    const recByDay = new Map(records.map((r) => [r.date.toISOString().slice(0, 10), r]));
    const holidaySet = new Set(holidays.map((h) => h.date.toISOString().slice(0, 10)));

    const dates: string[] = [];
    for (let d = last; d >= from; d = addDays(d, -1)) dates.push(d);
    const days = dates.map((d) => {
      const rec = recByDay.get(d);
      const exp = expectFor(therapist, d, opening, holidaySet.has(d));
      const worked = rec && rec.checkOutAt ? Math.round((rec.checkOutAt.getTime() - rec.checkInAt.getTime()) / 60_000) : 0;
      return { date: d, dayCode: localDayCode(d), expectedStart: exp.start, ...statusOf(d, exp, rec), workedMinutes: worked, record: shape(rec) };
    });
    const count = (s: Status) => days.filter((x) => x.status === s).length;
    const ins = days.flatMap((x) => (x.record ? [x.record.checkIn] : []));
    const avgIn = ins.length ? Math.round(ins.reduce((t, h) => t + Number(h.slice(0, 2)) * 60 + Number(h.slice(3)), 0) / ins.length) : null;
    ok(res, {
      month,
      /** First day counted this month (null when none are). */
      trackedFrom: dates.length ? from : null,
      user: { id: user.id, name: user.name, role: user.role },
      summary: {
        present: count("PRESENT") + count("LATE"),
        late: count("LATE"),
        absent: count("ABSENT"),
        onLeave: count("ON_LEAVE"),
        off: count("OFF"),
        workedMinutes: days.reduce((t, x) => t + x.workedMinutes, 0),
        averageCheckIn: avgIn === null ? null : `${String(Math.floor(avgIn / 60)).padStart(2, "0")}:${String(avgIn % 60).padStart(2, "0")}`,
      },
      days,
    });
  }),
);

/** The day's register for the admin: every staff member with their status. */
attendanceRouter.get(
  "/",
  authorize("ADMIN"),
  validate({ query: z.object({ date: dateStr.optional() }) }),
  handler(async (req, res) => {
    const date = (req.query.date as string | undefined) ?? todayLocal();
    const branchId = await branchOf(req);
    const [users, records] = await Promise.all([
      prisma.user.findMany({
        where: {
          isActive: true,
          deletedAt: null,
          OR: [{ branchId }, { branchId: null }],
          role: { in: REGISTER_ROLES },
          NOT: { therapist: { isActive: false } },
        },
        select: { id: true, name: true, role: true },
        orderBy: { name: "asc" },
      }),
      prisma.staffAttendance.findMany({ where: { date: dateOnly(date) }, include: { user: { select: { id: true, name: true, role: true } } } }),
    ]);
    const recByUser = new Map(records.map((r) => [r.userId, r]));
    // Anyone who checked in (e.g. the owner) is listed even if their role isn't on the register.
    const people = [...users, ...records.filter((r) => !users.some((u) => u.id === r.userId)).map((r) => r.user)];
    const expOf = await expectations(people.map((p) => p.id), date, branchId);

    const staff = people.map((p) => {
      const rec = recByUser.get(p.id);
      const exp = expOf(p.id);
      return { userId: p.id, name: p.name, role: p.role, expectedStart: exp.start, ...statusOf(date, exp, rec), record: shape(rec) };
    });
    const ORDER: Record<Status, number> = { LATE: 0, ABSENT: 1, NOT_YET: 2, PRESENT: 3, ON_LEAVE: 4, OFF: 5 };
    staff.sort((a, b) => ORDER[a.status] - ORDER[b.status] || a.name.localeCompare(b.name));
    const count = (s: Status) => staff.filter((x) => x.status === s).length;
    ok(res, {
      date,
      summary: { present: count("PRESENT") + count("LATE"), late: count("LATE"), absent: count("ABSENT"), notYet: count("NOT_YET"), onLeave: count("ON_LEAVE"), off: count("OFF") },
      staff,
    });
  }),
);

/** Admin correction: record or fix someone's times (forgot their phone, forgot to check out). */
attendanceRouter.put(
  "/",
  authorize("ADMIN"),
  validate({ body: z.object({ userId: z.string().uuid(), date: dateStr, checkIn: timeStr, checkOut: timeStr.nullable().optional() }) }),
  handler(async (req, res) => {
    const { userId, date, checkIn, checkOut } = req.body as { userId: string; date: string; checkIn: string; checkOut?: string | null };
    if (date > todayLocal()) throw badRequest("Can't record attendance for a future day", "FUTURE_DATE");
    if (checkOut && checkOut <= checkIn) throw badRequest("Check-out must be after check-in", "BAD_TIMES");
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true } });
    if (!user) throw notFound("Staff member");
    const key = { userId_date: { userId, date: dateOnly(date) } };
    const before = await prisma.staffAttendance.findUnique({ where: key });
    const data = { checkInAt: localDateTime(date, checkIn), checkOutAt: checkOut ? localDateTime(date, checkOut) : null, markedById: req.user!.id };
    const rec = await prisma.staffAttendance.upsert({ where: key, create: { userId, date: dateOnly(date), ...data }, update: data });
    await audit(req, before ? "UPDATE" : "CREATE", "StaffAttendance", rec.id, before, rec);
    ok(res, shape(rec));
  }),
);

/** Admin correction: remove a check-in made by mistake. */
attendanceRouter.post(
  "/clear",
  authorize("ADMIN"),
  validate({ body: z.object({ userId: z.string().uuid(), date: dateStr }) }),
  handler(async (req, res) => {
    const { userId, date } = req.body as { userId: string; date: string };
    const before = await prisma.staffAttendance.findUnique({ where: { userId_date: { userId, date: dateOnly(date) } } });
    if (before) {
      await prisma.staffAttendance.delete({ where: { id: before.id } });
      await audit(req, "DELETE", "StaffAttendance", before.id, before, null);
    }
    ok(res, { cleared: !!before });
  }),
);
