import { prisma, type AppointmentType } from "@movement-hub/database";
import { addDays, addMinutes, dayRange, localDateString, localDateTime } from "../../lib/time";
import { badRequest } from "../../lib/http-error";

export const CLINIC_DAY_START = "06:00";
export const CLINIC_DAY_END = "21:00";
export const SLOT_STEP_MINUTES = 30;
export const DEFAULT_SESSION_MINUTES = 60;

/**
 * Slots used to be generated from each physio's weekly template. Since 2026-12-20 physios create their own slots
 * day by day (POST /therapists/:id/slots or /slots/day-grid), so this creates nothing. It stays so the old callers
 * (nightly top-up, planner, booking, TV board) keep compiling.
 */
export async function generateSlots(_therapistId: string, from: string, to: string) {
  if (to < from) throw badRequest("'to' must be on or after 'from'");
  return { created: 0, considered: 0 };
}

/**
 * Create a full 6:00 AM – 9:00 PM grid of atomic 30-minute free pieces for each date in [from, to].
 * Why 30-min pieces?
 *   - A 1-hour session can start every 30 minutes (06:00–07:00, 06:30–07:30, ..., 20:00–21:00 → 29 windows).
 *   - When 06:00–07:00 is booked, fitSlot() locks & consumes 06:00–06:30 + 06:30–07:00 atomically, so
 *     06:30–07:30 is automatically blocked by overlap while 07:00–08:00 remains bookable.
 *   - When 06:30–07:30 is booked, both 06:00–07:00 and 07:00–08:00 are automatically blocked.
 * Skips past times, approved leaves, and any existing overlapping slot.
 */
export async function generateHalfHourDayGrid(
  therapistId: string,
  from: string,
  to: string,
  opts?: { startTime?: string; endTime?: string; stepMinutes?: number },
) {
  if (to < from) throw badRequest("'to' must be on or after 'from'");
  const startTime = opts?.startTime ?? CLINIC_DAY_START;
  const endTime = opts?.endTime ?? CLINIC_DAY_END;
  const step = opts?.stepMinutes ?? SLOT_STEP_MINUTES;
  if (startTime < CLINIC_DAY_START || endTime > CLINIC_DAY_END || startTime >= endTime) {
    throw badRequest(`Slot window must be between ${CLINIC_DAY_START} and ${CLINIC_DAY_END}`);
  }

  const rangeStart = localDateTime(from, "00:00");
  const rangeEnd = localDateTime(addDays(to, 1), "00:00");
  const [existing, leaves] = await Promise.all([
    prisma.therapistSlot.findMany({
      where: { therapistId, startAt: { lt: rangeEnd }, endAt: { gt: rangeStart } },
      select: { startAt: true, endAt: true },
    }),
    prisma.therapistLeave.findMany({
      where: { therapistId, status: "APPROVED", startDate: { lt: rangeEnd }, endDate: { gt: rangeStart } },
      select: { startDate: true, endDate: true },
    }),
  ]);

  const now = new Date();
  const rows: { therapistId: string; startAt: Date; endAt: Date }[] = [];
  let considered = 0;

  for (let d = from; d <= to; d = addDays(d, 1)) {
    for (let t = startTime; addMinutes(t, step) <= endTime; t = addMinutes(t, step)) {
      const end = addMinutes(t, step);
      const startAt = localDateTime(d, t);
      const endAt = localDateTime(d, end);
      considered++;
      if (startAt <= now) continue;
      if (leaves.some((l) => startAt < l.endDate && endAt > l.startDate)) continue;
      if (existing.some((e) => startAt < e.endAt && endAt > e.startAt)) continue;
      rows.push({ therapistId, startAt, endAt });
    }
  }

  const result = rows.length
    ? await prisma.therapistSlot.createMany({ data: rows, skipDuplicates: true })
    : { count: 0 };
  return { created: result.count, considered };
}

/** The old weekly-template generator. Not called anywhere; kept in case the clinic goes back to weekly patterns. */
export async function generateFromTemplate(therapistId: string, from: string, to: string) {
  if (to < from) throw badRequest("'to' must be on or after 'from'");
  const [schedules, leaves] = await Promise.all([
    prisma.therapistSchedule.findMany({ where: { therapistId, isActive: true } }),
    prisma.therapistLeave.findMany({
      where: { therapistId, status: "APPROVED", endDate: { gte: localDateTime(from, "00:00") }, startDate: { lte: localDateTime(addDays(to, 1), "00:00") } },
    }),
  ]);
  const byDay = new Map(schedules.map((s) => [s.dayOfWeek, s]));
  const rows: { therapistId: string; startAt: Date; endAt: Date }[] = [];

  for (let d = from; d <= to; d = addDays(d, 1)) {
    const s = byDay.get(localDayCodeSafe(d));
    if (!s) continue;
    for (let t = s.startTime; addMinutes(t, s.slotMinutes) <= s.endTime; t = addMinutes(t, s.slotMinutes)) {
      const end = addMinutes(t, s.slotMinutes);
      if (s.breakStart && s.breakEnd && t < s.breakEnd && end > s.breakStart) continue;
      const startAt = localDateTime(d, t);
      const endAt = localDateTime(d, end);
      if (leaves.some((l) => startAt < l.endDate && endAt > l.startDate)) continue;
      rows.push({ therapistId, startAt, endAt });
    }
  }
  const result = await prisma.therapistSlot.createMany({ data: rows, skipDuplicates: true });
  return { created: result.count, considered: rows.length };
}

const DAY_CODES = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"] as const;
const localDayCodeSafe = (d: string) => DAY_CODES[new Date(`${d}T12:00:00Z`).getUTCDay()];

/** Block unbooked slots that fall inside a leave window. */
export async function blockSlotsForLeave(therapistId: string, startDate: Date, endDate: Date) {
  return prisma.therapistSlot.updateMany({
    where: { therapistId, status: "AVAILABLE", startAt: { lt: endDate }, endAt: { gt: startDate } },
    data: { status: "BLOCKED" },
  });
}

/**
 * How far free time runs from slot `i` of a physio's day (slots sorted by start): it joins the free slots that follow
 * without a gap. A visit of N minutes fits at that start when the run is at least N minutes.
 */
export function freeRunEnd(slots: { startAt: Date; endAt: Date; status: string }[], i: number) {
  let end = slots[i].endAt.getTime();
  for (let j = i + 1; j < slots.length; j++) {
    if (slots[j].status !== "AVAILABLE" || slots[j].startAt.getTime() !== end) break;
    end = slots[j].endAt.getTime();
  }
  return end;
}

/** Free-slot count per clinic day, for the booking calendar ("Mon 29 · 29 free"). */
export async function availabilitySummary(opts: { from: string; days: number; therapistId?: string; type?: AppointmentType; minutes?: number }) {
  const to = addDays(opts.from, opts.days - 1);
  const slots = await prisma.therapistSlot.findMany({
    where: {
      startAt: { gte: dayRange(opts.from).gte, lt: dayRange(to).lt },
      therapistId: opts.therapistId,
      therapist: { isActive: true, user: { deletedAt: null }, ...(opts.type === "HOME_VISIT" ? { isAvailableForHomeVisit: true } : {}) },
    },
    orderBy: [{ therapistId: "asc" }, { startAt: "asc" }],
    select: { therapistId: true, startAt: true, endAt: true, status: true },
  });

  const now = new Date();
  const need = (opts.minutes ?? 0) * 60_000;
  const counts = new Map<string, number>();

  // Group by therapist + local day so sliding-window checks never cross therapist or day boundaries.
  const groups = new Map<string, typeof slots>();
  for (const s of slots) {
    const k = `${s.therapistId}|${localDateString(s.startAt)}`;
    const list = groups.get(k);
    if (list) list.push(s);
    else groups.set(k, [s]);
  }
  for (const [k, list] of groups) {
    const d = k.split("|")[1];
    const dayEndMs = localDateTime(d, CLINIC_DAY_END).getTime();
    let free = 0;
    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      if (s.status !== "AVAILABLE" || s.startAt <= now) continue;
      if (!need || Math.min(freeRunEnd(list, i), dayEndMs) - s.startAt.getTime() >= need) free++;
    }
    if (free > 0) counts.set(d, (counts.get(d) ?? 0) + free);
  }

  return Array.from({ length: opts.days }, (_, i) => {
    const d = addDays(opts.from, i);
    return { date: d, free: counts.get(d) ?? 0 };
  });
}

/**
 * Bookable slots per physio for a day, plus booked / blocked / overlap-blocked starts so the app can
 * draw a clear Available / Booked / Blocked grid for sliding 1-hour windows (e.g. 06:00–07:00, 06:30–07:30).
 * With `walkIn`, the slot that is running right now is still bookable (the patient is at the clinic).
 */
export async function availability(opts: { date: string; therapistId?: string; specializationId?: string; type?: AppointmentType; walkIn?: boolean; minutes?: number }) {
  const now = new Date();
  const therapists = await prisma.therapist.findMany({
    where: {
      isActive: true,
      id: opts.therapistId,
      ...(opts.specializationId ? { specializations: { some: { specializationId: opts.specializationId } } } : {}),
      ...(opts.type === "HOME_VISIT" ? { isAvailableForHomeVisit: true } : {}),
    },
    include: {
      user: { select: { name: true } },
      specializations: { include: { specialization: true } },
      leaves: { where: { status: "APPROVED", startDate: { lt: dayRange(opts.date).lt }, endDate: { gt: dayRange(opts.date).gte } }, select: { id: true } },
      slots: {
        where: { startAt: dayRange(opts.date) },
        orderBy: { startAt: "asc" },
        select: { id: true, startAt: true, endAt: true, status: true },
      },
    },
    orderBy: { user: { name: "asc" } },
  });
  const bookable = (s: { startAt: Date; endAt: Date }) => (opts.walkIn ? s.endAt > now : s.startAt > now);
  return therapists.map((t) => {
    // With a visit length (e.g. 60 min), only start times with an uninterrupted free run >= `need`
    // AND ending by 9:00 PM (Rule 7) are bookable.
    const need = (opts.minutes ?? 0) * 60_000;
    const dayEndMs = localDateTime(opts.date, CLINIC_DAY_END).getTime();
    const free: typeof t.slots = [];
    const overlapBlocked: { startAt: Date; endAt: Date; reason: "OVERLAP" }[] = [];

    for (let i = 0; i < t.slots.length; i++) {
      const s = t.slots[i];
      if (s.status !== "AVAILABLE" || !bookable(s)) continue;
      const runEnd = Math.min(freeRunEnd(t.slots, i), dayEndMs);
      if (!need || runEnd - s.startAt.getTime() >= need) {
        free.push(s);
      } else {
        // Show why this 30-min start (e.g. 06:30–07:30) is blocked (overlaps 06:00–07:00 / 07:00–08:00 booking or past 9 PM).
        const endMs = s.startAt.getTime() + need;
        if (endMs <= dayEndMs) {
          overlapBlocked.push({
            startAt: s.startAt,
            endAt: new Date(endMs),
            reason: "OVERLAP",
          });
        }
      }
    }

    const taken = t.slots.filter((s) => s.status !== "AVAILABLE" && s.endAt > now);
    return {
      therapistId: t.id,
      therapistName: t.user.name,
      colorTag: t.colorTag,
      onLeave: t.leaves.length > 0,
      specializations: t.specializations.map((s) => s.specialization.name),
      slots: free.map((s) => ({ slotId: s.id, startAt: s.startAt, endAt: need ? new Date(s.startAt.getTime() + need) : s.endAt })),
      /** Actual booked or blocked times still ahead today (or on that day). */
      taken: taken.map((s) => ({ startAt: s.startAt, endAt: s.endAt, status: s.status as "BOOKED" | "BLOCKED" })),
      /** Free 30-min starts that cannot fit a `minutes`-long session because the window overlaps a booking/block/day-end. */
      overlapBlocked,
      counts: { free: free.length, booked: t.slots.filter((s) => s.status === "BOOKED").length, blocked: t.slots.filter((s) => s.status === "BLOCKED").length + overlapBlocked.length },
    };
  });
}
