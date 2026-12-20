import { Router, type Request } from "../../router";
import { z } from "zod";
import { prisma, type Prisma } from "@movement-hub/database";
import { created, handler, idParam, meta, ok, orderBy, paginationQuery, paging, q } from "../../lib/http";
import { audit } from "../../lib/audit";
import { nextCode } from "../../lib/codes";
import { dateOnly, localDateString, localDateTime, todayLocal } from "../../lib/time";
import { assertPatientAccess, authorize, STAFF } from "../../middleware/auth";
import { validate } from "../../middleware/validate";
import { phoneSchema } from "../../lib/validators";
import { badRequest, notFound, unprocessable } from "../../lib/http-error";
import { visitStats } from "./patient-stats";
import { hasFirstConsultation, treatedAtHome } from "../appointments/appointment.service";
import { billingScope } from "../billing/billing.service";

export const patientRouter = Router();

const phone = phoneSchema;
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const address = z.object({
  label: z.string().default("Home"),
  line1: z.string().min(2),
  line2: z.string().optional(),
  landmark: z.string().optional(),
  // The address is one free-text block (line1); city, state and pincode are optional.
  city: z.string().trim().default(""),
  state: z.string().trim().default(""),
  pincode: z.union([z.string().regex(/^\d{6}$/), z.literal("")]).default(""),
  latitude: z.number().optional(),
  longitude: z.number().optional(),
  isDefault: z.boolean().default(false),
});

// Only the mobile number is required. A missing name becomes "Patient 1234" (last 4 digits) on create,
// and a missing gender becomes OTHER, so reception can register someone quickly and fill in the rest later.
const patientBody = z.object({
  firstName: z.string().trim().min(1).optional(),
  lastName: z.string().optional(),
  gender: z.enum(["MALE", "FEMALE", "OTHER"]).default("OTHER"),
  patientType: z.enum(["REGULAR", "WALK_IN"]).default("REGULAR"),
  dateOfBirth: date.optional(),
  phone,
  email: z.string().email().optional(),
  emergencyName: z.string().optional(),
  emergencyPhone: phone.optional(),
  occupation: z.string().optional(),
  referredBy: z.string().optional(),
  /** Regular physiotherapist for this patient (null = none). */
  primaryTherapistId: z.string().uuid().nullable().optional(),
  consentGiven: z.boolean().default(false),
  address: address.optional(),
});

const primaryTherapistSelect = { select: { id: true, colorTag: true, user: { select: { name: true } } } } as const;

/** The physio must exist and be active; a physio registering a patient becomes their regular physio by default. */
async function resolvePrimaryTherapist(req: Request, requested: string | null | undefined, isCreate: boolean) {
  if (requested) {
    const t = await prisma.therapist.findFirst({ where: { id: requested, isActive: true } });
    if (!t) throw badRequest("Physiotherapist not found or inactive", "THERAPIST_NOT_FOUND");
    return requested;
  }
  if (requested === null) return null;
  return isCreate && req.user!.role === "PHYSIOTHERAPIST" ? req.user!.therapistId ?? undefined : undefined;
}

const historyBody = z.object({
  condition: z.string().min(2),
  details: z.string().optional(),
  diagnosedOn: date.optional(),
  medications: z.string().optional(),
  surgeries: z.string().optional(),
  allergies: z.string().optional(),
  isOngoing: z.boolean().default(true),
});

const listQuery = paginationQuery.extend({
  gender: z.enum(["MALE", "FEMALE", "OTHER"]).optional(),
  patientType: z.enum(["REGULAR", "WALK_IN"]).optional(),
  /** Patients whose regular physio is this therapist. */
  therapistId: z.string().uuid().optional(),
  /** "true" = the signed-in physio's own regular patients. */
  mine: z.enum(["true", "false"]).optional(),
});

/* ─────────────── Patients ─────────────── */

patientRouter.get(
  "/",
  authorize(...STAFF),
  validate({ query: listQuery }),
  handler(async (req, res) => {
    const query = q<z.infer<typeof listQuery>>(req);
    const where: Prisma.PatientWhereInput = {
      deletedAt: null,
      gender: query.gender,
      patientType: query.patientType,
      primaryTherapistId: query.mine === "true" ? req.user!.therapistId ?? "__none__" : query.therapistId,
      ...(query.search
        ? {
            OR: [
              { firstName: { contains: query.search, mode: "insensitive" } },
              { lastName: { contains: query.search, mode: "insensitive" } },
              { phone: { contains: query.search } },
              { patientCode: { contains: query.search, mode: "insensitive" } },
            ],
          }
        : {}),
    };
    const [data, total] = await Promise.all([
      prisma.patient.findMany({
        where,
        ...paging(query),
        orderBy: orderBy(query.sort, ["createdAt", "firstName", "patientCode"]),
        include: {
          packages: { where: { status: "ACTIVE" }, select: { id: true, remainingSessions: true, expiryDate: true } },
          treatmentPlans: { where: { status: "ACTIVE" }, select: { id: true, title: true } },
          primaryTherapist: primaryTherapistSelect,
        },
      }),
      prisma.patient.count({ where }),
    ]);
    const stats = await visitStats(data.map((p) => ({ id: p.id, primaryTherapistId: p.primaryTherapistId, activePlans: p.treatmentPlans.length })));
    ok(res, data.map((p) => ({ ...p, visits: stats.get(p.id) })), meta(query, total));
  }),
);

patientRouter.post(
  "/",
  authorize("ADMIN", "RECEPTIONIST"),
  validate({ body: patientBody }),
  handler(async (req, res) => {
    const { address: addr, dateOfBirth, primaryTherapistId: requestedTherapist, ...data } = req.body as z.infer<typeof patientBody>;
    const primaryTherapistId = await resolvePrimaryTherapist(req, requestedTherapist, true);
    const branchId = req.user!.branchId ?? (await prisma.branch.findFirstOrThrow()).id;
    const patient = await prisma.$transaction(async (tx) =>
      tx.patient.create({
        data: {
          ...data,
          firstName: data.firstName ?? `Patient ${data.phone.slice(-4)}`,
          primaryTherapistId: primaryTherapistId ?? undefined,
          branchId,
          patientCode: await nextCode(tx, "patient"),
          dateOfBirth: dateOfBirth ? dateOnly(dateOfBirth) : undefined,
          consentAt: data.consentGiven ? new Date() : undefined,
          addresses: addr ? { create: { ...addr, isDefault: true } } : undefined,
        },
        include: { addresses: true },
      }),
    );
    await audit(req, "CREATE", "Patient", patient.id, null, patient);
    created(res, patient);
  }),
);

patientRouter.get(
  "/:id",
  validate({ params: idParam }),
  handler(async (req, res) => {
    assertPatientAccess(req, req.params.id);
    const patient = await prisma.patient.findFirstOrThrow({
      where: { id: req.params.id, deletedAt: null },
      include: {
        primaryTherapist: primaryTherapistSelect,
        addresses: true,
        medicalHistory: { where: { deletedAt: null }, orderBy: { createdAt: "desc" } },
        packages: { include: { package: true }, orderBy: { createdAt: "desc" } },
        treatmentPlans: { where: { deletedAt: null }, orderBy: { createdAt: "desc" }, take: 5 },
        appointments: { orderBy: { startAt: "desc" }, take: 10, include: { therapist: { include: { user: { select: { name: true } } } } } },
      },
    });
    const activePlans = patient.treatmentPlans.filter((t) => t.status === "ACTIVE").length;
    const stats = await visitStats([{ id: patient.id, primaryTherapistId: patient.primaryTherapistId, activePlans }]);
    // Booking hides "First Consultation" once the patient has one.
    ok(res, { ...patient, visits: stats.get(patient.id), hasFirstConsultation: await hasFirstConsultation(prisma, patient.id), treatedAtHome: await treatedAtHome(prisma, patient.id) });
  }),
);

patientRouter.patch(
  "/:id",
  authorize("ADMIN", "RECEPTIONIST", "PATIENT"),
  validate({ params: idParam, body: patientBody.omit({ address: true }).partial() }),
  handler(async (req, res) => {
    assertPatientAccess(req, req.params.id);
    const { dateOfBirth, primaryTherapistId: requestedTherapist, ...data } = req.body;
    // Patients can't change their own physio; staff can (null clears it).
    const primaryTherapistId = req.user!.role === "PATIENT" ? undefined : await resolvePrimaryTherapist(req, requestedTherapist, false);
    const before = await prisma.patient.findUniqueOrThrow({ where: { id: req.params.id } });
    const patient = await prisma.patient.update({
      where: { id: req.params.id },
      data: { ...data, primaryTherapistId, dateOfBirth: dateOfBirth ? dateOnly(dateOfBirth) : undefined, consentAt: data.consentGiven && !before.consentGiven ? new Date() : undefined },
    });
    await audit(req, "UPDATE", "Patient", patient.id, before, patient);
    ok(res, patient);
  }),
);

/**
 * Soft delete: the patient disappears from lists/search and their app login stops working,
 * but clinical and financial history stays (records must not be hard-deleted).
 */
patientRouter.delete(
  "/:id",
  authorize("ADMIN"),
  validate({ params: idParam }),
  handler(async (req, res) => {
    const patient = await prisma.patient.findFirst({ where: { id: req.params.id, deletedAt: null } });
    if (!patient) throw notFound("Patient");

    const upcoming = await prisma.appointment.count({
      where: { patientId: patient.id, startAt: { gt: new Date() }, status: { in: ["SCHEDULED", "CONFIRMED", "CHECKED_IN", "IN_PROGRESS"] } },
    });
    if (upcoming > 0) throw unprocessable("HAS_UPCOMING_APPOINTMENTS", `This patient has ${upcoming} upcoming appointment(s). Cancel them first.`);

    const unpaid = await prisma.invoice.count({ where: { patientId: patient.id, status: { in: ["ISSUED", "PARTIALLY_PAID"] }, deletedAt: null } });
    if (unpaid > 0) throw unprocessable("HAS_UNPAID_INVOICES", `This patient has ${unpaid} unpaid invoice(s). Settle or cancel them first.`);

    await prisma.$transaction(async (tx) => {
      await tx.patient.update({ where: { id: patient.id }, data: { deletedAt: new Date() } });
      await tx.patientPackage.updateMany({ where: { patientId: patient.id, status: "ACTIVE" }, data: { status: "CANCELLED" } });
      await tx.waitlist.deleteMany({ where: { patientId: patient.id, isFulfilled: false } });
      if (patient.userId) {
        const stamp = Date.now();
        const u = await tx.user.findUniqueOrThrow({ where: { id: patient.userId } });
        await tx.refreshToken.updateMany({ where: { userId: u.id, revokedAt: null }, data: { revokedAt: new Date() } });
        await tx.user.update({
          where: { id: u.id },
          data: { isActive: false, deletedAt: new Date(), phone: `deleted-${stamp}-${u.phone}`, email: u.email ? `deleted-${stamp}-${u.email}` : null },
        });
      }
    });
    await audit(req, "DELETE", "Patient", patient.id, { patientCode: patient.patientCode, name: `${patient.firstName} ${patient.lastName ?? ""}`.trim() });
    ok(res, { deleted: true });
  }),
);

patientRouter.post(
  "/:id/consent",
  authorize("RECEPTIONIST", "ADMIN", "PATIENT"),
  validate({ params: idParam, body: z.object({ consentGiven: z.literal(true) }) }),
  handler(async (req, res) => {
    assertPatientAccess(req, req.params.id);
    const p = await prisma.patient.update({ where: { id: req.params.id }, data: { consentGiven: true, consentAt: new Date() } });
    await audit(req, "UPDATE", "Patient", p.id, null, { consentGiven: true });
    ok(res, { consentGiven: p.consentGiven, consentAt: p.consentAt });
  }),
);

/* ─────────────── Addresses ─────────────── */

patientRouter.get(
  "/:id/addresses",
  validate({ params: idParam }),
  handler(async (req, res) => {
    assertPatientAccess(req, req.params.id);
    ok(res, await prisma.patientAddress.findMany({ where: { patientId: req.params.id }, orderBy: { isDefault: "desc" } }));
  }),
);

patientRouter.post(
  "/:id/addresses",
  authorize("RECEPTIONIST", "ADMIN", "PATIENT"),
  validate({ params: idParam, body: address }),
  handler(async (req, res) => {
    assertPatientAccess(req, req.params.id);
    const a = await prisma.$transaction(async (tx) => {
      if (req.body.isDefault) await tx.patientAddress.updateMany({ where: { patientId: req.params.id }, data: { isDefault: false } });
      return tx.patientAddress.create({ data: { ...req.body, patientId: req.params.id } });
    });
    created(res, a);
  }),
);

patientRouter.patch(
  "/:id/addresses/:addressId",
  authorize("RECEPTIONIST", "ADMIN", "PATIENT"),
  validate({ params: idParam.extend({ addressId: z.string().uuid() }), body: address.partial() }),
  handler(async (req, res) => {
    assertPatientAccess(req, req.params.id);
    const a = await prisma.$transaction(async (tx) => {
      if (req.body.isDefault) await tx.patientAddress.updateMany({ where: { patientId: req.params.id }, data: { isDefault: false } });
      return tx.patientAddress.update({ where: { id: req.params.addressId, patientId: req.params.id }, data: req.body });
    });
    ok(res, a);
  }),
);

/* ─────────────── Medical history ─────────────── */

patientRouter.get(
  "/:id/medical-history",
  authorize("PHYSIOTHERAPIST", "ADMIN", "RECEPTIONIST", "PATIENT"),
  validate({ params: idParam }),
  handler(async (req, res) => {
    assertPatientAccess(req, req.params.id);
    ok(res, await prisma.medicalHistory.findMany({ where: { patientId: req.params.id, deletedAt: null }, orderBy: { createdAt: "desc" } }));
  }),
);

patientRouter.post(
  "/:id/medical-history",
  authorize("PHYSIOTHERAPIST", "RECEPTIONIST"),
  validate({ params: idParam, body: historyBody }),
  handler(async (req, res) => {
    const { diagnosedOn, ...data } = req.body;
    const h = await prisma.medicalHistory.create({
      data: { ...data, patientId: req.params.id, diagnosedOn: diagnosedOn ? dateOnly(diagnosedOn) : undefined },
    });
    await audit(req, "CREATE", "MedicalHistory", h.id, null, h);
    created(res, h);
  }),
);

patientRouter.patch(
  "/:id/medical-history/:historyId",
  authorize("PHYSIOTHERAPIST", "RECEPTIONIST"), // same people who can add an entry can correct it
  validate({ params: idParam.extend({ historyId: z.string().uuid() }), body: historyBody.partial() }),
  handler(async (req, res) => {
    const { diagnosedOn, ...data } = req.body;
    const before = await prisma.medicalHistory.findFirstOrThrow({ where: { id: req.params.historyId, patientId: req.params.id } });
    const h = await prisma.medicalHistory.update({
      where: { id: before.id },
      data: { ...data, diagnosedOn: diagnosedOn ? dateOnly(diagnosedOn) : undefined },
    });
    await audit(req, "UPDATE", "MedicalHistory", h.id, before, h);
    ok(res, h);
  }),
);

/* ─────────────── Related records ─────────────── */

const therapistName = { therapist: { select: { id: true, user: { select: { name: true } } } } };

patientRouter.get(
  "/:id/appointments",
  validate({ params: idParam }),
  handler(async (req, res) => {
    assertPatientAccess(req, req.params.id);
    ok(res, await prisma.appointment.findMany({ where: { patientId: req.params.id }, orderBy: { startAt: "desc" }, include: therapistName }));
  }),
);

patientRouter.get(
  "/:id/consultations",
  authorize("PHYSIOTHERAPIST", "ADMIN", "PATIENT"),
  validate({ params: idParam }),
  handler(async (req, res) => {
    assertPatientAccess(req, req.params.id);
    ok(res, await prisma.consultation.findMany({ where: { patientId: req.params.id, deletedAt: null }, orderBy: { createdAt: "desc" }, include: { assessment: true, ...therapistName } }));
  }),
);

patientRouter.get(
  "/:id/treatment-plans",
  validate({ params: idParam }),
  handler(async (req, res) => {
    assertPatientAccess(req, req.params.id);
    ok(res, await prisma.treatmentPlan.findMany({ where: { patientId: req.params.id, deletedAt: null }, orderBy: { createdAt: "desc" }, include: { items: true, ...therapistName } }));
  }),
);

patientRouter.get(
  "/:id/packages",
  validate({ params: idParam }),
  handler(async (req, res) => {
    assertPatientAccess(req, req.params.id);
    ok(res, await prisma.patientPackage.findMany({ where: { patientId: req.params.id }, orderBy: { createdAt: "desc" }, include: { package: true } }));
  }),
);

patientRouter.get(
  "/:id/sessions",
  authorize("PHYSIOTHERAPIST", "ADMIN", "PATIENT"),
  validate({ params: idParam }),
  handler(async (req, res) => {
    assertPatientAccess(req, req.params.id);
    ok(res, await prisma.therapySession.findMany({ where: { patientId: req.params.id, deletedAt: null }, orderBy: { createdAt: "desc" }, include: { exercises: true, ...therapistName } }));
  }),
);

patientRouter.get(
  "/:id/invoices",
  authorize("ACCOUNTANT", "ADMIN", "RECEPTIONIST", "PATIENT"),
  validate({ params: idParam }),
  handler(async (req, res) => {
    assertPatientAccess(req, req.params.id);
    // A physio sees the bills that are theirs, not another physio's for the same patient.
    const own = billingScope(req.user);
    ok(res, await prisma.invoice.findMany({ where: { patientId: req.params.id, deletedAt: null, ...(own ? { therapistId: own } : {}) }, orderBy: { createdAt: "desc" }, include: { items: true, payments: true } }));
  }),
);

patientRouter.get(
  "/:id/documents",
  authorize("PHYSIOTHERAPIST", "ADMIN", "RECEPTIONIST", "PATIENT"),
  validate({ params: idParam }),
  handler(async (req, res) => {
    assertPatientAccess(req, req.params.id);
    ok(res, await prisma.patientDocument.findMany({ where: { patientId: req.params.id, deletedAt: null }, orderBy: { createdAt: "desc" } }));
  }),
);

patientRouter.get(
  "/:id/progress",
  authorize("PHYSIOTHERAPIST", "ADMIN", "PATIENT"),
  validate({ params: idParam }),
  handler(async (req, res) => {
    assertPatientAccess(req, req.params.id);
    ok(res, await patientProgress(req.params.id));
  }),
);

patientRouter.get(
  "/:id/attendance",
  authorize(...STAFF, "PATIENT"),
  validate({ params: idParam }),
  handler(async (req, res) => {
    assertPatientAccess(req, req.params.id);
    ok(res, await patientAttendance(req.params.id));
  }),
);

/** Attendance of a patient's regular sessions (therapy sessions and home visits), newest first. */
export type AttendanceMark = "PRESENT" | "ABSENT" | "CANCELLED" | "NOT_MARKED" | "UPCOMING";

export async function patientAttendance(patientId: string) {
  const [visits, plan] = await Promise.all([
    prisma.appointment.findMany({
      // A rescheduled visit is replaced by its new booking, so only the new one counts.
      where: { patientId, type: { in: ["THERAPY_SESSION", "HOME_VISIT"] }, status: { not: "RESCHEDULED" } },
      orderBy: { startAt: "desc" },
      take: 300,
      select: {
        id: true, type: true, status: true, startAt: true, checkedInAt: true, treatmentPlanId: true,
        therapist: { select: { user: { select: { name: true } } } },
        therapySession: { select: { sessionNumber: true } },
      },
    }),
    prisma.treatmentPlan.findFirst({ where: { patientId, status: "ACTIVE", deletedAt: null }, orderBy: { createdAt: "desc" }, select: { id: true, title: true, prescribedSessions: true } }),
  ]);
  const startOfToday = localDateTime(todayLocal(), "00:00");
  const markOf = (v: (typeof visits)[number]): AttendanceMark => {
    if (["CHECKED_IN", "IN_PROGRESS", "COMPLETED"].includes(v.status)) return "PRESENT";
    if (v.status === "NO_SHOW") return "ABSENT";
    if (v.status === "CANCELLED") return "CANCELLED";
    // Booked for an earlier day and nobody marked it: shown so staff can correct it, not counted as absent.
    return v.startAt < startOfToday ? "NOT_MARKED" : "UPCOMING";
  };
  const rows = visits.map((v) => ({
    id: v.id,
    date: localDateString(v.startAt),
    startAt: v.startAt,
    type: v.type,
    status: v.status,
    mark: markOf(v),
    sessionNumber: v.therapySession ? v.therapySession.sessionNumber : null,
    therapist: v.therapist.user.name,
    inActivePlan: !!plan && v.treatmentPlanId === plan.id,
  }));
  const count = (list: typeof rows, m: AttendanceMark) => list.filter((r) => r.mark === m).length;
  const summarise = (list: typeof rows) => {
    const present = count(list, "PRESENT");
    const absent = count(list, "ABSENT");
    return { present, absent, cancelled: count(list, "CANCELLED"), notMarked: count(list, "NOT_MARKED"), upcoming: count(list, "UPCOMING"), rate: present + absent ? Math.round((present / (present + absent)) * 100) : null };
  };
  // Absences in a row, counting back from the latest marked visit: two or more is worth a phone call.
  let absentInARow = 0;
  for (const r of rows) {
    if (r.mark === "ABSENT") absentInARow++;
    else if (r.mark === "PRESENT") break;
  }
  const planRows = rows.filter((r) => r.inActivePlan);
  const lastPresent = rows.find((r) => r.mark === "PRESENT");
  return {
    overall: summarise(rows),
    plan: plan ? { ...plan, ...summarise(planRows) } : null,
    absentInARow,
    lastPresent: lastPresent ? lastPresent.date : null,
    visits: rows,
  };
}

export async function patientProgress(patientId: string) {
  const [sessions, consultations, plan, daily] = await Promise.all([
    prisma.therapySession.findMany({
      where: { patientId, status: "COMPLETED", deletedAt: null },
      orderBy: { completedAt: "asc" },
      select: { id: true, sessionNumber: true, completedAt: true, painBefore: true, painAfter: true, progressRating: true, rangeOfMotion: true },
    }),
    prisma.consultation.findMany({
      where: { patientId, deletedAt: null },
      orderBy: { createdAt: "asc" },
      select: { createdAt: true, assessment: { select: { painScore: true, rangeOfMotion: true } } },
    }),
    prisma.treatmentPlan.findFirst({ where: { patientId, status: "ACTIVE" }, select: { id: true, title: true, prescribedSessions: true } }),
    // Daily check-ins across all of the patient's plans (typed by a physio, or filled in when a session is completed).
    prisma.treatmentProgress.findMany({ where: { treatmentPlan: { patientId, deletedAt: null } }, orderBy: { date: "asc" }, select: { date: true, updatedAt: true, painScore: true, status: true } }),
  ]);
  // Plans run in days: a recorded day (Today's progress) counts, as does a completed therapy-session visit; larger wins.
  const [sessionsDone, daysDone] = plan
    ? await Promise.all([
        prisma.therapySession.count({ where: { treatmentPlanId: plan.id, status: "COMPLETED" } }),
        prisma.treatmentProgress.count({ where: { treatmentPlanId: plan.id } }),
      ])
    : [0, 0];
  const completed = Math.max(sessionsDone, daysDone);
  const first = consultations[0]?.assessment?.painScore ?? sessions[0]?.painBefore ?? null;
  // "Pain now" is the newest reading from either source, ranked by when it was written. A daily entry is dated
  // no later than the end of its own (clinic-local) day, so back-filling an earlier day never outranks today's session.
  const readings = [
    ...sessions.flatMap((s) => (s.painAfter !== null && s.completedAt ? [{ t: s.completedAt.getTime(), v: s.painAfter }] : [])),
    ...daily.flatMap((d) => (d.painScore !== null ? [{ t: Math.min(d.updatedAt.getTime(), localDateTime(d.date.toISOString().slice(0, 10), "23:59").getTime() + 59_999), v: d.painScore }] : [])),
  ];
  const newest = readings.reduce<{ t: number; v: number } | null>((m, r) => (!m || r.t > m.t ? r : m), null);
  const latest = newest ? newest.v : null;
  const countOf = (st: "IMPROVED" | "SAME" | "WORSE") => daily.filter((d) => d.status === st).length;
  return {
    dailyLog: daily.slice(-30).map((d) => ({ date: d.date.toISOString().slice(0, 10), painScore: d.painScore, status: d.status })),
    dailyCount: daily.length,
    dailyStatus: { improved: countOf("IMPROVED"), same: countOf("SAME"), worse: countOf("WORSE") },
    activePlan: plan ? { ...plan, completedSessions: completed, percent: Math.round((completed / plan.prescribedSessions) * 100) } : null,
    initialPain: first,
    latestPain: latest,
    painReduction: first !== null && latest !== null ? first - latest : null,
    timeline: sessions,
    assessments: consultations,
  };
}
