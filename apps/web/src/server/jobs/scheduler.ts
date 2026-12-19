import { prisma } from "@movement-hub/database";
import { addDays, todayLocal } from "../lib/time";
import { generateSlots } from "../modules/scheduling/scheduling.service";
import { dispatch, notifyPatient, notifyUser } from "../modules/notifications/notification.service";
import {
  sendEveningWrap,
  sendLateCheckInReminders,
  sendMorningBriefings,
  sendUpcomingVisitReminders,
} from "../modules/notifications/situational.service";
import { expirePackages } from "../modules/packages/package.service";
import { sendVisitReminders } from "../modules/reminders/reminder.service";
import { localTimeString } from "../lib/time";

/**
 * In-process job runner. Runs:
 *  - every minute: send due scheduled notifications (reminders)
 *  - hourly: keep 30 days of slots generated for every active therapist
 *  - hourly: expire packages and warn about packages expiring in 7 days (once per package)
 *
 * On Vercel (serverless) these run through Vercel Cron → GET /api/v1/cron/:job instead.
 */
const SLOT_HORIZON_DAYS = 30;

async function sendDueNotifications() {
  const due = await prisma.notification.findMany({ where: { status: "QUEUED", scheduledAt: { lte: new Date() } }, take: 100, select: { id: true } });
  for (const n of due) await dispatch(n.id);
}

async function topUpSlots() {
  const therapists = await prisma.therapist.findMany({ where: { isActive: true }, select: { id: true } });
  const from = todayLocal();
  for (const t of therapists) await generateSlots(t.id, from, addDays(from, SLOT_HORIZON_DAYS));
}

async function packageHousekeeping() {
  const system = await prisma.user.findFirst({ where: { role: "SUPER_ADMIN" }, select: { id: true } });
  if (system) await expirePackages(system.id);

  const soon = new Date(`${addDays(todayLocal(), 7)}T00:00:00Z`);
  const expiring = await prisma.patientPackage.findMany({ where: { status: "ACTIVE", expiryDate: { lte: soon }, remainingSessions: { gt: 0 } }, include: { package: true } });
  for (const p of expiring) {
    const already = await prisma.notification.count({ where: { type: "PACKAGE_EXPIRY", payload: { path: ["patientPackageId"], equals: p.id } } });
    if (already) continue;
    await notifyPatient(p.patientId, "PACKAGE_EXPIRY", "package_expiry", {
      patientPackageId: p.id,
      packageName: p.package.name,
      remaining: p.remainingSessions,
      expiryDate: p.expiryDate.toISOString().slice(0, 10),
    });
    // The front desk gets a push too, so they can call the patient about renewing.
    const [patient, desk] = await Promise.all([
      prisma.patient.findUnique({ where: { id: p.patientId }, select: { firstName: true, lastName: true } }),
      prisma.user.findMany({ where: { role: { in: ["ADMIN", "RECEPTIONIST"] }, isActive: true, deletedAt: null }, select: { id: true } }),
    ]);
    const name = patient ? [patient.firstName, patient.lastName].filter(Boolean).join(" ") : "A patient";
    for (const u of desk) {
      await notifyUser(u.id, "PACKAGE_EXPIRY", "staff_package_expiring", {
        title: "Package running out",
        body: `${name} · ${p.package.name}: ${p.remainingSessions} left, expires ${p.expiryDate.toISOString().slice(0, 10)}`,
        route: `/patient/${p.patientId}`,
      });
    }
  }
}

function every(ms: number, name: string, fn: () => Promise<unknown>) {
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try {
      await fn();
    } catch (e) {
      console.error(`[job:${name}]`, e);
    } finally {
      running = false;
    }
  };
  void run();
  return setInterval(run, ms);
}

/** Jobs callable on demand — used by the /api/v1/cron/:job endpoint (Vercel Cron). */
export const jobs = {
  notifications: sendDueNotifications,
  slots: topUpSlots,
  packages: packageHousekeeping,
  morningBriefing: sendMorningBriefings,
  checkInReminder: sendLateCheckInReminders,
  eveningWrap: sendEveningWrap,
  upcomingReminders: sendUpcomingVisitReminders,
  /** Patients: WhatsApp tomorrow's visits (Vercel cron ~6 PM IST; once per visit, so re-runs are safe). */
  visitReminders: sendVisitReminders,
} as const;
export type JobName = keyof typeof jobs;

/** Long-running servers only (next dev / next start): run jobs on timers in-process. */
export function startJobs() {
  const timers = [
    every(60_000, "notifications", sendDueNotifications),
    every(5 * 60_000, "upcomingReminders", sendUpcomingVisitReminders),
    every(60 * 60_000, "slots", topUpSlots),
    every(60 * 60_000, "packages", packageHousekeeping),
    // Evening-before patient reminders: checked hourly, acts from 5 PM clinic time (each visit is reminded once).
    every(60 * 60_000, "visitReminders", () => (Number(localTimeString(new Date()).slice(0, 2)) >= 17 ? sendVisitReminders() : Promise.resolve())),
  ];
  return () => timers.forEach(clearInterval);
}
