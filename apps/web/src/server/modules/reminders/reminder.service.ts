import { prisma, type AppointmentType, type NotificationStatus } from "@movement-hub/database";
import { env } from "../../config/env";
import { CLINIC_INFO } from "../../../lib/clinic-info";
import { addDays, dayRange, localDateString, localTimeString, todayLocal } from "../../lib/time";
import { notify } from "../notifications/notification.service";

/**
 * Patient visit reminders, sent the evening before.
 *
 * - Automatic: once a day (~6 PM, see `sendVisitReminders` and the Vercel cron) every SCHEDULED / CONFIRMED visit of
 *   tomorrow gets a WhatsApp template message, if the clinic's WhatsApp Business API is connected
 *   (WHATSAPP_ACCESS_TOKEN + WHATSAPP_PHONE_NUMBER_ID). It reads tomorrow's bookings at send time, so a moved or
 *   cancelled visit can never get a reminder with an old time.
 * - Manual: the app lists the day's visits with a ready-made message; one tap opens WhatsApp on the clinic phone and
 *   records who sent it. This works with no WhatsApp Business account at all.
 *
 * Both are logged as Notification rows (type APPOINTMENT_REMINDER) carrying `_appointmentId` in the payload, so a visit
 * is reminded once whichever way it was done. Payload keys starting with "_" are bookkeeping, never template text.
 */
export const AUTO_TEMPLATE = "visit_reminder";
export const MANUAL_TEMPLATE = "visit_reminder_manual";
/** Visits still waiting to happen; others (cancelled, done, no-show…) need no reminder. */
const UPCOMING = ["SCHEDULED", "CONFIRMED"] as const;

export const whatsappAutoEnabled = () => !!(env.WHATSAPP_ACCESS_TOKEN && env.WHATSAPP_PHONE_NUMBER_ID);

const TYPE_LABEL: Record<AppointmentType, string> = {
  INITIAL_CONSULTATION: "consultation",
  FOLLOW_UP_CONSULTATION: "follow-up consultation",
  THERAPY_SESSION: "physiotherapy session",
  HOME_VISIT: "home visit",
};

/** "14:05" → "2:05 PM". */
function time12(hhmm: string) {
  const [h, m] = hhmm.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}
/** "2026-12-20" → "Sun, 20 Dec". */
const dayLabel = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
/** "tomorrow, Sun, 20 Dec" / "today, …" / "on Sun, 20 Dec". */
function whenWord(date: string) {
  const today = todayLocal();
  if (date === today) return `today, ${dayLabel(date)}`;
  if (date === addDays(today, 1)) return `tomorrow, ${dayLabel(date)}`;
  return `on ${dayLabel(date)}`;
}
/** "manoj telidevara" → "Manoj Telidevara" (names are often typed in lower case); the rest of each word is kept. */
const greetName = (name: string) => name.trim().split(/\s+/).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
/** Digits with the country code, as wa.me wants them ("+91 98765 43210" → "919876543210"). */
function waNumber(phone: string) {
  const digits = phone.replace(/\D/g, "");
  return digits.length === 10 ? `91${digits}` : digits;
}

async function upcomingVisits(date: string) {
  return prisma.appointment.findMany({
    where: { startAt: dayRange(date), status: { in: [...UPCOMING] } },
    orderBy: { startAt: "asc" },
    select: {
      id: true,
      appointmentNo: true,
      startAt: true,
      type: true,
      status: true,
      patient: { select: { id: true, userId: true, firstName: true, lastName: true, phone: true } },
      therapist: { select: { user: { select: { name: true } } } },
      homeVisit: { select: { id: true } },
    },
  });
}
type Visit = Awaited<ReturnType<typeof upcomingVisits>>[number];

const isHome = (v: Visit) => v.type === "HOME_VISIT" || !!v.homeVisit;

/** The message a patient gets (manual send; the automatic one is the approved WhatsApp template with the same facts). */
function messageFor(v: Visit) {
  const date = localDateString(v.startAt);
  const where = isHome(v) ? "at your home" : `at the clinic (${CLINIC_INFO.shortAddress})`;
  return [
    `Hi ${greetName(v.patient.firstName)}, this is a reminder from ${CLINIC_INFO.name}.`,
    ``,
    `Your ${TYPE_LABEL[v.type]} is ${whenWord(date)} at ${time12(localTimeString(v.startAt))} with ${v.therapist.user.name}, ${where}.`,
    ``,
    `Need to change it? Call or WhatsApp us on ${CLINIC_INFO.phoneDisplay}.`,
  ].join("\n");
}

type ReminderLog = { how: "auto" | "manual"; status: NotificationStatus; at: string; by: string | null; error: string | null };

/** The latest reminder per visit (auto or manual) among the given visits. */
async function remindersFor(appointmentIds: string[]) {
  const ids = new Set(appointmentIds);
  const out = new Map<string, ReminderLog>();
  if (!ids.size) return out;
  // Reminders are sent at most a day or two ahead, so a short look-back keeps this small without a JSON index.
  const rows = await prisma.notification.findMany({
    where: { type: "APPOINTMENT_REMINDER", templateKey: { in: [AUTO_TEMPLATE, MANUAL_TEMPLATE] }, createdAt: { gte: new Date(Date.now() - 14 * 86_400_000) } },
    orderBy: { createdAt: "asc" },
    select: { templateKey: true, status: true, createdAt: true, sentAt: true, error: true, payload: true },
  });
  for (const r of rows) {
    const p = (r.payload ?? {}) as Record<string, unknown>;
    const id = typeof p._appointmentId === "string" ? p._appointmentId : "";
    if (!ids.has(id)) continue;
    const manual = r.templateKey === MANUAL_TEMPLATE;
    const next: ReminderLog = {
      how: manual ? "manual" : "auto",
      status: r.status,
      at: (r.sentAt ?? r.createdAt).toISOString(),
      by: manual && typeof p._sentByName === "string" ? p._sentByName : null,
      error: r.status === "FAILED" ? r.error : null,
    };
    const prev = out.get(id);
    // A successful reminder wins over a failed one; otherwise the latest counts.
    if (!prev || prev.status === "FAILED" || next.status !== "FAILED") out.set(id, next);
  }
  return out;
}

/** The day's visits (default: tomorrow) with their reminder state and the ready-made WhatsApp message. */
export async function listReminders(date = addDays(todayLocal(), 1)) {
  const visits = await upcomingVisits(date);
  const logs = await remindersFor(visits.map((v) => v.id));
  return {
    date,
    autoEnabled: whatsappAutoEnabled(),
    items: visits.map((v) => {
      const message = messageFor(v);
      return {
        appointmentId: v.id,
        appointmentNo: v.appointmentNo,
        startAt: v.startAt,
        time: time12(localTimeString(v.startAt)),
        type: v.type,
        typeLabel: TYPE_LABEL[v.type],
        home: isHome(v),
        patient: { id: v.patient.id, name: [v.patient.firstName, v.patient.lastName].filter(Boolean).join(" "), phone: v.patient.phone },
        therapist: v.therapist.user.name,
        reminder: logs.get(v.id) ?? null,
        message,
        whatsappUrl: `https://wa.me/${waNumber(v.patient.phone)}?text=${encodeURIComponent(message)}`,
      };
    }),
  };
}

/** Staff sent the reminder themselves (WhatsApp on the clinic phone). Recorded once per visit; a repeat is a no-op. */
export async function recordManualReminder(appointmentId: string, by: { id: string; name: string }) {
  const v = await prisma.appointment.findUnique({ where: { id: appointmentId }, select: { id: true, patient: { select: { userId: true, phone: true } } } });
  if (!v) return null;
  const existing = (await remindersFor([v.id])).get(v.id);
  if (existing && existing.how === "manual" && existing.status !== "FAILED") return existing;
  await prisma.notification.create({
    data: {
      userId: v.patient.userId ?? undefined,
      phone: v.patient.phone,
      channel: "WHATSAPP",
      type: "APPOINTMENT_REMINDER",
      templateKey: MANUAL_TEMPLATE,
      payload: { _appointmentId: v.id, _sentById: by.id, _sentByName: by.name },
      status: "SENT",
      sentAt: new Date(),
    },
  });
  return (await remindersFor([v.id])).get(v.id) ?? null;
}

/** Undo "sent" (tapped by mistake, or the message wasn't actually sent). Only manual records are removed. */
export async function clearManualReminder(appointmentId: string) {
  const rows = await prisma.notification.findMany({
    where: { type: "APPOINTMENT_REMINDER", templateKey: MANUAL_TEMPLATE, createdAt: { gte: new Date(Date.now() - 14 * 86_400_000) } },
    select: { id: true, payload: true },
  });
  const ids = rows.filter((r) => ((r.payload ?? {}) as Record<string, unknown>)._appointmentId === appointmentId).map((r) => r.id);
  if (ids.length) await prisma.notification.deleteMany({ where: { id: { in: ids } } });
  return { removed: ids.length };
}

/**
 * Evening job: WhatsApp every visit of tomorrow that has no reminder yet. Needs the WhatsApp Business API; without it
 * this does nothing and the app's list shows every visit as "not sent" for the front desk.
 * Also retires reminders queued at booking time by older versions (they could carry an out-of-date time).
 */
export async function sendVisitReminders() {
  await prisma.notification.updateMany({
    where: { status: "QUEUED", type: "APPOINTMENT_REMINDER", templateKey: "appointment_reminder" },
    data: { status: "FAILED", error: "Replaced by the evening-before reminder" },
  });
  if (!whatsappAutoEnabled()) return { sent: 0, skipped: "WhatsApp Business API is not set up" };

  const date = addDays(todayLocal(), 1);
  const visits = await upcomingVisits(date);
  const logs = await remindersFor(visits.map((v) => v.id));
  const tried: string[] = [];
  for (const v of visits) {
    const done = logs.get(v.id);
    if (done && done.status !== "FAILED") continue;
    // Template "visit_reminder" body: Hi {{1}}, … your visit {{2}} with {{3}} {{4}}. … (params in this order).
    // notify() sends at once and never throws (a failed send is stored as FAILED); null = patient turned WhatsApp off.
    const n = await notify({
      userId: v.patient.userId,
      phone: v.patient.phone,
      channel: "WHATSAPP",
      type: "APPOINTMENT_REMINDER",
      templateKey: AUTO_TEMPLATE,
      payload: {
        name: greetName(v.patient.firstName),
        when: `${whenWord(date)} at ${time12(localTimeString(v.startAt))}`,
        therapist: v.therapist.user.name,
        place: isHome(v) ? "at your home" : "at the clinic",
        _appointmentId: v.id,
      },
    });
    if (n) tried.push(v.id);
  }
  // Count this run's outcome from the log rather than assuming every attempt went through.
  const after = await remindersFor(tried);
  const failed = [...after.values()].filter((r) => r.status === "FAILED").length;
  return { date, visits: visits.length, tried: tried.length, sent: tried.length - failed, failed };
}
