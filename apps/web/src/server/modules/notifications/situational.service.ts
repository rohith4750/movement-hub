import { prisma } from "@movement-hub/database";
import { addDays, dateOnly, dayRange, localTimeString, todayLocal } from "../../lib/time";
import { notifyUser } from "./notification.service";

function firstName(full: string): string {
  return full.trim().split(/\s+/)[0] || full;
}

function formatTime12(hhmm: string): string {
  const [hStr, mStr] = hhmm.split(":");
  const h = Number(hStr);
  const m = Number(mStr);
  if (Number.isNaN(h) || Number.isNaN(m)) return hhmm;
  const suffix = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 || 12;
  return `${h12}:${String(m).padStart(2, "0")} ${suffix}`;
}

function inrShort(amount: number): string {
  return `₹${Math.round(amount).toLocaleString("en-IN")}`;
}

function greetingPhrase(): string {
  const hour = Number(localTimeString(new Date()).split(":")[0]);
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

function alreadySentToday(userId: string, templateKey: string, date: string) {
  return prisma.notification
    .count({
      where: {
        userId,
        templateKey,
        payload: { path: ["date"], equals: date },
      },
    })
    .then((c) => c > 0);
}

/** Internal helper so dedupe keys (date / appointmentId) are saved alongside title/body/route. */
async function pushDeduped(
  userId: string,
  type: "APPOINTMENT_REMINDER" | "FOLLOW_UP_REMINDER",
  templateKey: string,
  payload: { title: string; body: string; route?: string; [k: string]: unknown },
) {
  return notifyUser(userId, type, templateKey, payload as { title: string; body: string; route?: string });
}

/**
 * 1. Morning Kickoff (recommended: 8:45 AM IST daily)
 * Sends personalized "Good morning Naveen!" summary tailored to each role (physio vs admin/desk).
 */
export async function sendMorningBriefings() {
  const today = todayLocal();
  const range = dayRange(today);

  const [users, appointments, pendingLeaves, activeTherapists] = await Promise.all([
    prisma.user.findMany({
      where: { role: { not: "PATIENT" }, isActive: true, deletedAt: null },
      include: {
        therapist: {
          include: {
            leaves: {
              where: { status: "APPROVED", startDate: { lte: range.lt }, endDate: { gte: range.gte } },
              select: { id: true },
            },
            // Physios create their own slots day by day: their first slot today is when they start (none = day off).
            slots: { where: { startAt: range }, orderBy: { startAt: "asc" }, take: 1, select: { startAt: true } },
          },
        },
      },
    }),
    prisma.appointment.findMany({
      where: {
        startAt: { gte: range.gte, lt: range.lt },
        status: { in: ["SCHEDULED", "CONFIRMED", "CHECKED_IN", "IN_PROGRESS"] },
      },
      orderBy: { startAt: "asc" },
      select: { id: true, therapistId: true, startAt: true, type: true, source: true },
    }),
    prisma.therapistLeave.count({ where: { status: "PENDING" } }),
    prisma.therapist.count({
      where: {
        isActive: true,
        leaves: { none: { status: "APPROVED", startDate: { lte: range.lt }, endDate: { gte: range.gte } } },
      },
    }),
  ]);

  let sent = 0;
  for (const u of users) {
    if (await alreadySentToday(u.id, "morning_briefing", today)) continue;
    const name = firstName(u.name);
    const greet = greetingPhrase();

    if (u.role === "PHYSIOTHERAPIST" && u.therapist) {
      const onLeave = u.therapist.leaves.length > 0;
      if (onLeave) {
        await pushDeduped(u.id, "FOLLOW_UP_REMINDER", "morning_briefing", {
          title: `${greet}, ${name}`,
          body: "You're on approved leave today. Enjoy your day off!",
          route: "/my-leave",
          date: today,
        });
        sent++;
        continue;
      }

      const mine = appointments.filter((a) => a.therapistId === u.therapist!.id);
      if (mine.length === 0) {
        await pushDeduped(u.id, "APPOINTMENT_REMINDER", "morning_briefing", {
          title: `${greet}, ${name}`,
          body: "No visits booked yet today — open window for walk-ins or follow-ups.",
          route: "/",
          date: today,
        });
      } else {
        const first = formatTime12(localTimeString(mine[0].startAt));
        const consults = mine.filter((a) => a.type === "INITIAL_CONSULTATION").length;
        const extra = consults > 0 ? ` · ${consults} new consultation${consults === 1 ? "" : "s"}` : "";
        await pushDeduped(u.id, "APPOINTMENT_REMINDER", "morning_briefing", {
          title: `${greet}, ${name}`,
          body: `You have ${mine.length} visit${mine.length === 1 ? "" : "s"} today (first at ${first}${extra}). Don't forget to check in!`,
          route: "/",
          date: today,
        });
      }
      sent++;
    } else if (["SUPER_ADMIN", "ADMIN", "RECEPTIONIST", "ACCOUNTANT"].includes(u.role)) {
      const walkIns = appointments.filter((a) => a.source === "WALK_IN").length;
      const parts = [
        `${appointments.length} visit${appointments.length === 1 ? "" : "s"} today`,
        `${activeTherapists} physio${activeTherapists === 1 ? "" : "s"} on duty`,
      ];
      if (walkIns > 0) parts.push(`${walkIns} walk-in${walkIns === 1 ? "" : "s"}`);
      if (pendingLeaves > 0 && ["SUPER_ADMIN", "ADMIN"].includes(u.role)) {
        parts.push(`${pendingLeaves} leave request${pendingLeaves === 1 ? "" : "s"} pending`);
      }
      await pushDeduped(u.id, "APPOINTMENT_REMINDER", "morning_briefing", {
        title: `${greet}, ${name}`,
        body: `${parts.join(" · ")}.`,
        route: "/",
        date: today,
      });
      sent++;
    }
  }
  return { sent };
}

/**
 * 2. Gentle Check-In Nudge (recommended: 9:30 AM IST)
 * Reminds staff who are scheduled today and haven't checked in yet.
 */
export async function sendLateCheckInReminders() {
  const today = todayLocal();
  const range = dayRange(today);
  const todayDate = dateOnly(today);

  const [staff, attendanceRows] = await Promise.all([
    prisma.user.findMany({
      where: { role: { in: ["PHYSIOTHERAPIST", "RECEPTIONIST"] }, isActive: true, deletedAt: null },
      include: {
        therapist: {
          include: {
            leaves: {
              where: { status: "APPROVED", startDate: { lte: range.lt }, endDate: { gte: range.gte } },
              select: { id: true },
            },
            // Physios create their own slots day by day: their first slot today is when they start (none = day off).
            slots: { where: { startAt: range }, orderBy: { startAt: "asc" }, take: 1, select: { startAt: true } },
          },
        },
      },
    }),
    prisma.staffAttendance.findMany({
      where: { date: todayDate },
      select: { userId: true },
    }),
  ]);
  const checkedInSet = new Set(attendanceRows.map((a) => a.userId));
  let sent = 0;

  for (const u of staff) {
    if (checkedInSet.has(u.id)) continue;
    if (u.therapist?.leaves.length) continue;
    const sched = u.therapist?.slots[0];
    if (u.role === "PHYSIOTHERAPIST" && !sched) continue; // no slots today = day off
    if (await alreadySentToday(u.id, "checkin_reminder", today)) continue;

    const startLabel = sched ? formatTime12(localTimeString(sched.startAt)) : "9:00 AM";
    await pushDeduped(u.id, "FOLLOW_UP_REMINDER", "checkin_reminder", {
      title: `Ready to start, ${firstName(u.name)}?`,
      body: `Your shift started at ${startLabel} — tap to mark your check-in.`,
      route: "/attendance-history",
      date: today,
    });
    sent++;
  }
  return { sent };
}

/**
 * 3. Evening Wrap-Up (recommended: 8:15 PM IST daily)
 * Summarizes completed work, tomorrow's schedule, revenue (for admins/accountants), and check-out nudge.
 */
export async function sendEveningWrap() {
  const today = todayLocal();
  const tomorrow = addDays(today, 1);
  const todayRange = dayRange(today);
  const tomorrowRange = dayRange(tomorrow);
  const todayDate = dateOnly(today);

  const [users, todayAppts, tomorrowAppts, paymentsToday, dueInvoices, attendanceRows] = await Promise.all([
    prisma.user.findMany({
      where: { role: { not: "PATIENT" }, isActive: true, deletedAt: null },
      include: { therapist: { select: { id: true } } },
    }),
    prisma.appointment.findMany({
      where: { startAt: { gte: todayRange.gte, lt: todayRange.lt }, status: { not: "CANCELLED" } },
      select: { therapistId: true, status: true },
    }),
    prisma.appointment.findMany({
      where: {
        startAt: { gte: tomorrowRange.gte, lt: tomorrowRange.lt },
        status: { in: ["SCHEDULED", "CONFIRMED"] },
      },
      orderBy: { startAt: "asc" },
      select: { therapistId: true, startAt: true },
    }),
    prisma.payment.aggregate({
      where: { status: "SUCCESS", paidAt: { gte: todayRange.gte, lt: todayRange.lt } },
      _sum: { amount: true },
    }),
    prisma.invoice.count({ where: { deletedAt: null, status: { in: ["ISSUED", "PARTIALLY_PAID"] } } }),
    prisma.staffAttendance.findMany({
      where: { date: todayDate },
      select: { userId: true, checkOutAt: true },
    }),
  ]);

  const attByUser = new Map(attendanceRows.map((a) => [a.userId, a]));
  const totalCollected = Number(paymentsToday._sum.amount ?? 0);
  const totalDone = todayAppts.filter((a) => a.status === "COMPLETED").length;
  let sent = 0;

  for (const u of users) {
    if (await alreadySentToday(u.id, "evening_wrap", today)) continue;
    const name = firstName(u.name);
    const att = attByUser.get(u.id);
    const forgotOut = att && !att.checkOutAt;

    if (u.role === "PHYSIOTHERAPIST" && u.therapist) {
      const mine = todayAppts.filter((a) => a.therapistId === u.therapist!.id);
      const mineDone = mine.filter((a) => a.status === "COMPLETED").length;
      const nextDay = tomorrowAppts.filter((a) => a.therapistId === u.therapist!.id);
      if (mine.length === 0 && nextDay.length === 0 && !forgotOut) continue;

      const parts = [];
      if (mine.length > 0) parts.push(`${mineDone}/${mine.length} visits completed`);
      if (nextDay.length > 0) {
        parts.push(`Tomorrow: ${nextDay.length} starting ${formatTime12(localTimeString(nextDay[0].startAt))}`);
      }
      if (forgotOut) parts.push("Remember to check out!");

      await pushDeduped(u.id, "FOLLOW_UP_REMINDER", "evening_wrap", {
        title: `Great work today, ${name}`,
        body: parts.join(" · "),
        route: forgotOut ? "/attendance-history" : "/",
        date: today,
      });
      sent++;
    } else if (["SUPER_ADMIN", "ADMIN", "ACCOUNTANT"].includes(u.role)) {
      const parts = [
        `${totalDone}/${todayAppts.length} visits done`,
        `${inrShort(totalCollected)} collected`,
      ];
      if (dueInvoices > 0) parts.push(`${dueInvoices} due invoice${dueInvoices === 1 ? "" : "s"}`);
      await pushDeduped(u.id, "FOLLOW_UP_REMINDER", "evening_wrap", {
        title: `Today's clinic wrap, ${name}`,
        body: parts.join(" · "),
        route: "/reports",
        date: today,
      });
      sent++;
    }
  }
  return { sent };
}

/**
 * 4. Upcoming Visit Heads-Up (runs every 5 min on timers / callable by cron)
 * Notifies the physiotherapist 10–25 minutes before their next appointment.
 */
export async function sendUpcomingVisitReminders() {
  const now = Date.now();
  const windowStart = new Date(now + 10 * 60_000);
  const windowEnd = new Date(now + 25 * 60_000);

  const upcoming = await prisma.appointment.findMany({
    where: {
      startAt: { gte: windowStart, lte: windowEnd },
      status: { in: ["SCHEDULED", "CONFIRMED", "CHECKED_IN"] },
    },
    include: {
      patient: { select: { firstName: true, lastName: true } },
      therapist: { select: { userId: true, user: { select: { name: true } } } },
    },
  });

  let sent = 0;
  for (const a of upcoming) {
    const exists = await prisma.notification.count({
      where: {
        userId: a.therapist.userId,
        templateKey: "staff_visit_soon",
        payload: { path: ["appointmentId"], equals: a.id },
      },
    });
    if (exists) continue;

    const mins = Math.max(1, Math.round((a.startAt.getTime() - now) / 60_000));
    const pName = [a.patient.firstName, a.patient.lastName].filter(Boolean).join(" ");
    const when = formatTime12(localTimeString(a.startAt));
    const label = a.status === "CHECKED_IN" ? "already checked in" : a.type.replace(/_/g, " ").toLowerCase();

    await pushDeduped(a.therapist.userId, "APPOINTMENT_REMINDER", "staff_visit_soon", {
      title: `Next up in ${mins} min`,
      body: `${pName} at ${when} (${label})`,
      route: `/appointment/${a.id}`,
      appointmentId: a.id,
    });
    sent++;
  }
  return { sent };
}
