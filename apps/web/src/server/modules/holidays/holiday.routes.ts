import { Router, type Request } from "../../router";
import { z } from "zod";
import { prisma } from "@movement-hub/database";
import { created, handler, idParam, ok } from "../../lib/http";
import { audit } from "../../lib/audit";
import { conflict, notFound } from "../../lib/http-error";
import { dateOnly, dayRange, localDateString } from "../../lib/time";
import { authorize, STAFF } from "../../middleware/auth";
import { validate } from "../../middleware/validate";

export const holidayRouter = Router();

const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");

async function branchOf(req: Request) {
  return req.user!.branchId ?? (await prisma.branch.findFirstOrThrow({ orderBy: { createdAt: "asc" } })).id;
}

const toYmd = (d: Date) => d.toISOString().slice(0, 10);

/** List holidays for a year (or custom from..to range). Readable by all staff for calendars & booking. */
holidayRouter.get(
  "/",
  authorize(...STAFF),
  validate({
    query: z.object({
      year: z.coerce.number().int().min(2020).max(2100).optional(),
      from: dateStr.optional(),
      to: dateStr.optional(),
    }),
  }),
  handler(async (req, res) => {
    const branchId = await branchOf(req);
    const { year, from, to } = req.query as { year?: number; from?: string; to?: string };
    const start = from ?? (year ? `${year}-01-01` : `${new Date().getUTCFullYear()}-01-01`);
    const end = to ?? (year ? `${year}-12-31` : `${new Date().getUTCFullYear() + 1}-12-31`);

    const rows = await prisma.clinicHoliday.findMany({
      where: { branchId, date: { gte: dateOnly(start), lte: dateOnly(end) } },
      orderBy: { date: "asc" },
    });

    // Attach active appointment count for each holiday so admins can spot conflicts quickly.
    const counts = new Map<string, number>();
    if (rows.length) {
      const rangeGte = dayRange(toYmd(rows[0].date)).gte;
      const rangeLt = dayRange(toYmd(rows[rows.length - 1].date)).lt;
      const appts = await prisma.appointment.findMany({
        where: {
          branchId,
          status: { in: ["SCHEDULED", "CONFIRMED", "CHECKED_IN", "IN_PROGRESS"] },
          startAt: { gte: rangeGte, lt: rangeLt },
        },
        select: { startAt: true },
      });
      for (const a of appts) {
        const k = localDateString(a.startAt);
        counts.set(k, (counts.get(k) ?? 0) + 1);
      }
    }

    ok(
      res,
      rows.map((h) => {
        const d = toYmd(h.date);
        return { id: h.id, date: d, name: h.name, bookedCount: counts.get(d) ?? 0, createdAt: h.createdAt };
      }),
    );
  }),
);

/** Add a clinic holiday. Warns with 409 HAS_BOOKINGS if visits exist on that day unless confirmed. */
holidayRouter.post(
  "/",
  authorize("ADMIN"),
  validate({
    body: z.object({
      date: dateStr,
      name: z.string().trim().min(2, "Enter holiday name").max(80),
      allowWithBookings: z.boolean().optional(),
    }),
  }),
  handler(async (req, res) => {
    const branchId = await branchOf(req);
    const { date, name, allowWithBookings } = req.body;
    const d = dateOnly(date);

    const existing = await prisma.clinicHoliday.findUnique({ where: { branchId_date: { branchId, date: d } } });
    if (existing) throw conflict("HOLIDAY_EXISTS", `${date} is already marked as "${existing.name}".`);

    const bookedCount = await prisma.appointment.count({
      where: {
        branchId,
        status: { in: ["SCHEDULED", "CONFIRMED", "CHECKED_IN", "IN_PROGRESS"] },
        startAt: dayRange(date),
      },
    });
    if (bookedCount > 0 && !allowWithBookings) {
      throw conflict("HAS_BOOKINGS", `${bookedCount} active appointment${bookedCount === 1 ? " is" : "s are"} booked on ${date}. Move or cancel them first, or confirm to mark it as a holiday anyway.`);
    }

    const row = await prisma.clinicHoliday.create({
      data: { branchId, date: d, name, createdById: req.user!.id },
    });
    await audit(req, "CREATE", "ClinicHoliday", row.id, null, { date, name, bookedCount });
    created(res, { id: row.id, date, name: row.name, bookedCount, createdAt: row.createdAt });
  }),
);

/** Remove a clinic holiday so the day reopens automatically (unless Sunday). */
holidayRouter.delete(
  "/:id",
  authorize("ADMIN"),
  validate({ params: idParam }),
  handler(async (req, res) => {
    const branchId = await branchOf(req);
    const row = await prisma.clinicHoliday.findFirst({ where: { id: req.params.id, branchId } });
    if (!row) throw notFound("Holiday");
    await prisma.clinicHoliday.delete({ where: { id: row.id } });
    await audit(req, "DELETE", "ClinicHoliday", row.id, { date: toYmd(row.date), name: row.name }, null);
    ok(res, { id: row.id });
  }),
);
