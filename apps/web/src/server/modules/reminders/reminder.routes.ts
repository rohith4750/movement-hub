import { Router } from "../../router";
import { z } from "zod";
import { prisma } from "@movement-hub/database";
import { handler, ok, q } from "../../lib/http";
import { notFound } from "../../lib/http-error";
import { authorize } from "../../middleware/auth";
import { validate } from "../../middleware/validate";
import { clearManualReminder, listReminders, recordManualReminder } from "./reminder.service";

/**
 * Patient visit reminders for the front desk (see reminder.service.ts).
 *   GET    /reminders?date=YYYY-MM-DD           the day's visits (default tomorrow) + reminder state + WhatsApp message
 *   POST   /reminders/:appointmentId/sent       "I sent it on WhatsApp" (records who and when)
 *   DELETE /reminders/:appointmentId/sent       undo that
 */
export const reminderRouter = Router();
reminderRouter.use(authorize("ADMIN", "RECEPTIONIST"));

const params = z.object({ appointmentId: z.string().uuid() });

reminderRouter.get(
  "/",
  validate({ query: z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() }) }),
  handler(async (req, res) => ok(res, await listReminders(q<{ date?: string }>(req).date))),
);

reminderRouter.post(
  "/:appointmentId/sent",
  validate({ params }),
  handler(async (req, res) => {
    const me = await prisma.user.findUniqueOrThrow({ where: { id: req.user!.id }, select: { id: true, name: true } });
    const reminder = await recordManualReminder(req.params.appointmentId, me);
    if (!reminder) throw notFound("Appointment");
    ok(res, reminder);
  }),
);

reminderRouter.delete(
  "/:appointmentId/sent",
  validate({ params }),
  handler(async (req, res) => ok(res, await clearManualReminder(req.params.appointmentId))),
);
