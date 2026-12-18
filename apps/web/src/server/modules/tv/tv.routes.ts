import { Router } from "../../router";
import { prisma } from "@movement-hub/database";
import { dayRange, localTimeString, todayLocal } from "../../lib/time";
import { notFound, unauthorized } from "../../lib/http-error";
import { generateSlots } from "../scheduling/scheduling.service";
import { CLINIC_INFO } from "../../../lib/clinic-info";

export const tvRouter = Router();

function formatPrivacyName(firstName: string, lastName?: string | null): string {
  const f = firstName.trim();
  const l = lastName?.trim();
  if (!l) return f;
  return `${f} ${l[0].toUpperCase()}.`;
}

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}

/**
 * 1. Public Waiting-Room Board API
 * Strictly privacy-safe. Returns:
 * - Physiotherapists sorted by live readiness (FREE NOW -> IN SESSION -> ON LEAVE)
 * - ALL daily slots (AVAILABLE, BOOKED, BLOCKED) with nextFreeSlot & utilization
 * - Now in Session (with calledAt timestamp so re-calling triggers chime + flash)
 * - Next Up queue (CHECKED_IN first)
 * - Clinic open status, rotating announcement slides & scannable QR url
 */
tvRouter.get("/board", async (req, res, next) => {
  try {
    const branchId = req.query.branchId as string | undefined;
    const branch = branchId
      ? await prisma.branch.findUnique({ where: { id: branchId }, include: { settings: true } })
      : await prisma.branch.findFirst({ where: { isActive: true }, include: { settings: true } });

    if (!branch) throw notFound("Branch not found");

    const today = todayLocal();
    const range = dayRange(today);
    const now = new Date();
    const nowHHMM = localTimeString(now);
    const openingTime = branch.settings?.openingTime ?? CLINIC_INFO.opensAt;
    const closingTime = branch.settings?.closingTime ?? "20:00";
    const nowMin = toMinutes(nowHHMM);
    const isClinicOpen = nowMin >= toMinutes(openingTime) && nowMin < toMinutes(closingTime);

    // 1. Fetch active therapists with specializations, leave, and ALL slots for today
    const therapists = await prisma.therapist.findMany({
      where: { branchId: branch.id, isActive: true },
      include: {
        user: { select: { name: true } },
        specializations: { include: { specialization: { select: { name: true } } } },
        leaves: {
          where: {
            status: "APPROVED",
            startDate: { lte: range.lt },
            endDate: { gte: range.gte },
          },
        },
        slots: {
          where: {
            startAt: { gte: range.gte, lt: range.lt },
          },
          orderBy: { startAt: "asc" },
        },
      },
    });

    // Auto-generate today's slots if none exist yet for these therapists
    const totalExistingSlots = await prisma.therapistSlot.count({
      where: { startAt: range, therapistId: { in: therapists.map((t) => t.id) } },
    });
    if (totalExistingSlots === 0 && therapists.length > 0) {
      await Promise.all(therapists.map((t) => generateSlots(t.id, today, today).catch(() => null)));
      const refreshedSlots = await prisma.therapistSlot.findMany({
        where: {
          startAt: { gte: range.gte, lt: range.lt },
          therapistId: { in: therapists.map((t) => t.id) },
        },
        orderBy: { startAt: "asc" },
      });
      for (const t of therapists) {
        t.slots = refreshedSlots.filter((s) => s.therapistId === t.id);
      }
    }

    // 2. Fetch today's live, upcoming, and completed count
    const [appointments, completedToday] = await Promise.all([
      prisma.appointment.findMany({
        where: {
          branchId: branch.id,
          startAt: { gte: range.gte, lt: range.lt },
          status: { in: ["IN_PROGRESS", "CHECKED_IN", "CONFIRMED", "SCHEDULED"] },
        },
        orderBy: { startAt: "asc" },
        include: {
          patient: { select: { firstName: true, lastName: true, patientCode: true } },
          therapist: { select: { id: true, colorTag: true, user: { select: { name: true } } } },
          therapySession: { select: { sessionNumber: true } },
        },
      }),
      prisma.appointment.count({
        where: {
          branchId: branch.id,
          startAt: { gte: range.gte, lt: range.lt },
          status: "COMPLETED",
        },
      }),
    ]);

    // ── NOW IN SESSION (IN_PROGRESS) ──
    const inProgress = appointments.filter((a) => a.status === "IN_PROGRESS");
    const nowInSession = inProgress.map((a) => ({
      id: a.id,
      appointmentNo: a.appointmentNo,
      patientName: formatPrivacyName(a.patient.firstName, a.patient.lastName),
      therapistId: a.therapist.id,
      therapistName: a.therapist.user.name,
      colorTag: a.therapist.colorTag ?? "#173b69",
      time: localTimeString(a.startAt),
      endsAt: localTimeString(a.endAt),
      type: a.type,
      roomOrBay: a.roomOrBay ?? (a.type === "INITIAL_CONSULTATION" ? "Cabin" : "Bay"),
      sessionNumber: a.therapySession?.sessionNumber ?? null,
      calledAt: a.updatedAt.toISOString(),
    }));

    // ── THERAPIST AVAILABILITY & ALL SLOTS (AVAILABLE, BOOKED, BLOCKED) ──
    const physioStatusList = therapists.map((t) => {
      const isOnLeave = t.leaves.length > 0;
      const currentAppt = inProgress.find((a) => a.therapist.id === t.id);
      const isFreeNow = !isOnLeave && !currentAppt;

      const allSlots = t.slots.map((s) => ({
        id: s.id,
        time: localTimeString(s.startAt),
        status: s.status as "AVAILABLE" | "BOOKED" | "BLOCKED",
        isPast: s.endAt < now,
      }));

      const upcomingFreeSlots = allSlots.filter((s) => s.status === "AVAILABLE" && !s.isPast);
      const availableCount = upcomingFreeSlots.length;
      const bookedCount = allSlots.filter((s) => s.status === "BOOKED").length;
      const blockedCount = allSlots.filter((s) => s.status === "BLOCKED").length;
      const bookableTotal = allSlots.length - blockedCount;
      const utilizationPercent = bookableTotal > 0 ? Math.round((bookedCount / bookableTotal) * 100) : 0;

      const nextAppt = appointments.find(
        (a) => a.therapist.id === t.id && a.status !== "IN_PROGRESS" && a.startAt > now,
      );

      const specs = t.specializations.map((s) => s.specialization.name);

      return {
        id: t.id,
        name: t.user.name,
        qualification: t.qualification,
        experienceYears: t.experienceYears,
        specializations: specs,
        colorTag: t.colorTag ?? "#173b69",
        isOnLeave,
        isFreeNow,
        statusText: isOnLeave ? "ON LEAVE" : isFreeNow ? "FREE NOW" : "IN SESSION",
        currentSession: currentAppt
          ? {
              roomOrBay: currentAppt.roomOrBay ?? (currentAppt.type === "INITIAL_CONSULTATION" ? "Cabin" : "Bay"),
              endsAt: localTimeString(currentAppt.endAt),
            }
          : null,
        nextAppointmentTime: nextAppt ? localTimeString(nextAppt.startAt) : null,
        nextFreeSlot: upcomingFreeSlots[0]?.time ?? null,
        utilizationPercent,
        totalSlotsCount: allSlots.length,
        freeSlotsCount: availableCount,
        bookedSlotsCount: bookedCount,
        blockedSlotsCount: blockedCount,
        allSlots,
        freeSlots: upcomingFreeSlots.map((s) => s.time),
      };
    });

    // Sort: FREE NOW first -> IN SESSION -> ON LEAVE last, then most free slots
    physioStatusList.sort((a, b) => {
      const rank = (p: (typeof physioStatusList)[number]) => (p.isFreeNow ? 0 : p.isOnLeave ? 2 : 1);
      const diff = rank(a) - rank(b);
      if (diff !== 0) return diff;
      return b.freeSlotsCount - a.freeSlotsCount;
    });

    const waiting = appointments.filter((a) => a.status !== "IN_PROGRESS");
    const checkedInCount = waiting.filter((a) => a.status === "CHECKED_IN").length;

    const summary = {
      totalPhysios: physioStatusList.length,
      onDutyCount: physioStatusList.filter((p) => !p.isOnLeave).length,
      freeNowCount: physioStatusList.filter((p) => p.isFreeNow).length,
      inSessionCount: physioStatusList.filter((p) => !p.isFreeNow && !p.isOnLeave).length,
      onLeaveCount: physioStatusList.filter((p) => p.isOnLeave).length,
      checkedInCount,
      completedToday,
      totalFreeSlots: physioStatusList.reduce((acc, p) => acc + p.freeSlotsCount, 0),
      totalBookedSlots: physioStatusList.reduce((acc, p) => acc + p.bookedSlotsCount, 0),
      totalBlockedSlots: physioStatusList.reduce((acc, p) => acc + p.blockedSlotsCount, 0),
    };

    // ── NEXT UP (CHECKED_IN first, then SCHEDULED/CONFIRMED) ──
    waiting.sort((x, y) => {
      if (x.status === "CHECKED_IN" && y.status !== "CHECKED_IN") return -1;
      if (y.status === "CHECKED_IN" && x.status !== "CHECKED_IN") return 1;
      return x.startAt.getTime() - y.startAt.getTime();
    });

    const nextUp = waiting.slice(0, 12).map((a, idx) => ({
      id: a.id,
      appointmentNo: a.appointmentNo,
      patientName: formatPrivacyName(a.patient.firstName, a.patient.lastName),
      therapistName: a.therapist.user.name,
      colorTag: a.therapist.colorTag ?? "#173b69",
      time: localTimeString(a.startAt),
      status: a.status,
      type: a.type,
      queueNo: idx + 1,
    }));

    const settings = branch.settings;
    const clinicPhone = CLINIC_INFO.phone;
    const qrUrl = settings?.tvQrUrl && !settings.tvQrUrl.includes("g.page/r/movement-hub")
      ? settings.tvQrUrl
      : CLINIC_INFO.googleUrl;
    const qrLabel = settings?.tvQrLabel ?? "Scan for Google Review & Directions";
    const defaultSlides = [
      {
        id: "qr",
        tag: `GOOGLE ${CLINIC_INFO.googleRating.toFixed(1)} ★ · ${CLINIC_INFO.googleReviewCount} REVIEWS`,
        title: "Share Your Experience",
        body: "Loved your session today? Scan this QR code with your phone camera to leave a quick Google review or view directions.",
        subtitle: `${CLINIC_INFO.shortAddress}`,
        qrUrl,
        qrLabel,
      },
      {
        id: "timings",
        tag: "CLINIC HOURS & LOCATION",
        title: CLINIC_INFO.name,
        body: `${CLINIC_INFO.tagline}\n${CLINIC_INFO.address}\n\nOpens daily at ${openingTime} (${CLINIC_INFO.opensLabel}) · Call ${clinicPhone}`,
        subtitle: `Appointment Call: ${clinicPhone}`,
      },
      {
        id: "services",
        tag: "SPECIALISED SERVICES",
        title: "Physiotherapy & Rehab Care",
        body: CLINIC_INFO.services.map((s) => `• ${s}`).join("\n"),
        subtitle: "Personalised 1-on-1 clinical rehabilitation",
      },
      {
        id: "tip-neck",
        tag: "DAILY MOBILITY TIP",
        title: "Screen Posture Reset",
        body: "Keep screens at eye level. Every 45 minutes, stand up, roll your shoulders back 5 times, and perform gentle chin tucks for 10 seconds.",
        subtitle: "Movement Hub Clinical Team",
      },
    ];

    const customSlides = settings?.tvSlides as unknown as typeof defaultSlides | null;
    const slides = Array.isArray(customSlides) && customSlides.length > 0 ? customSlides : defaultSlides;

    res.json({
      success: true,
      data: {
        clinic: {
          id: branch.id,
          name: CLINIC_INFO.name,
          tagline: CLINIC_INFO.tagline,
          code: branch.code,
          phone: clinicPhone,
          address: CLINIC_INFO.address,
          shortAddress: CLINIC_INFO.shortAddress,
          rating: CLINIC_INFO.googleRating,
          reviewCount: CLINIC_INFO.googleReviewCount,
          services: CLINIC_INFO.services,
          openingTime,
          closingTime,
          isClinicOpen,
        },
        summary,
        therapists: physioStatusList,
        nowInSession,
        nextUp,
        slides,
        qr: {
          url: qrUrl,
          label: qrLabel,
        },
        serverTime: new Date().toISOString(),
      },
    });
  } catch (err) {
    next(err);
  }
});

/**
 * 2. Staff Wall for Back Office
 * Internal operational overview: all physios, timeline, walk-in stats, and physio loads.
 */
tvRouter.get("/staff", async (req, res, next) => {
  try {
    const branchId = req.query.branchId as string | undefined;
    const key = req.query.key as string | undefined;

    const branch = branchId
      ? await prisma.branch.findUnique({ where: { id: branchId }, include: { settings: true } })
      : await prisma.branch.findFirst({ where: { isActive: true }, include: { settings: true } });

    if (!branch) throw notFound("Branch not found");

    const staffKey = branch.settings?.tvStaffKey ?? "staff-wall-access";
    const authHeader = req.get("authorization");
    if (!authHeader && key !== staffKey) {
      throw unauthorized("Access denied. Provide ?key=... or sign in with staff account.");
    }

    const today = todayLocal();
    const range = dayRange(today);

    const therapists = await prisma.therapist.findMany({
      where: { branchId: branch.id, isActive: true },
      include: {
        user: { select: { name: true } },
        appointments: {
          where: { startAt: { gte: range.gte, lt: range.lt } },
          orderBy: { startAt: "asc" },
          include: {
            patient: { select: { firstName: true, lastName: true, patientCode: true } },
            treatmentPlan: { select: { title: true } },
          },
        },
      },
    });

    const allToday = therapists.flatMap((t) => t.appointments);
    const checkedInCount = allToday.filter((a) => a.status === "CHECKED_IN").length;
    const inProgressCount = allToday.filter((a) => a.status === "IN_PROGRESS").length;
    const completedCount = allToday.filter((a) => a.status === "COMPLETED").length;
    const walkInCount = allToday.filter((a) => a.source === "WALK_IN").length;
    const totalCount = allToday.length;

    const columns = therapists.map((t) => {
      const done = t.appointments.filter((a) => a.status === "COMPLETED").length;
      return {
        id: t.id,
        name: t.user.name,
        colorTag: t.colorTag ?? "#173b69",
        appointmentCount: t.appointments.length,
        completedCount: done,
        appointments: t.appointments.map((a) => ({
          id: a.id,
          appointmentNo: a.appointmentNo,
          patientName: `${a.patient.firstName} ${a.patient.lastName ?? ""}`.trim(),
          patientCode: a.patient.patientCode,
          status: a.status,
          source: a.source,
          type: a.type,
          roomOrBay: a.roomOrBay ?? null,
          time: localTimeString(a.startAt),
          planTitle: a.treatmentPlan?.title ?? null,
        })),
      };
    });

    res.json({
      success: true,
      data: {
        clinic: { name: branch.name, code: branch.code },
        stats: {
          total: totalCount,
          checkedIn: checkedInCount,
          inProgress: inProgressCount,
          completed: completedCount,
          walkIns: walkInCount,
        },
        columns,
        serverTime: new Date().toISOString(),
      },
    });
  } catch (err) {
    next(err);
  }
});

/**
 * 3. Quick Call / Re-Call Trigger (Staff Action)
 * Protected by either staff Authorization header or tvStaffKey (query or body `key`).
 * Updates updatedAt so calling an already IN_PROGRESS patient re-flashes the waiting-room TV.
 */
tvRouter.post("/call", async (req, res, next) => {
  try {
    const { appointmentId, roomOrBay, key: bodyKey } = req.body ?? {};
    if (!appointmentId) throw notFound("appointmentId required");

    const existing = await prisma.appointment.findUnique({
      where: { id: appointmentId },
      include: { branch: { include: { settings: true } } },
    });
    if (!existing) throw notFound("Appointment not found");

    const staffKey = existing.branch.settings?.tvStaffKey ?? "staff-wall-access";
    const key = (req.query.key as string | undefined) || bodyKey;
    const authHeader = req.get("authorization");
    if (!authHeader && key !== staffKey) {
      throw unauthorized("Access denied. Provide a valid staff key or sign in.");
    }

    const appt = await prisma.appointment.update({
      where: { id: appointmentId },
      data: {
        status: "IN_PROGRESS",
        roomOrBay: roomOrBay ? String(roomOrBay).trim().slice(0, 40) : existing.roomOrBay,
        updatedAt: new Date(),
      },
      include: {
        patient: { select: { firstName: true, lastName: true } },
        therapist: { select: { user: { select: { name: true } } } },
      },
    });

    res.json({
      success: true,
      data: {
        called: true,
        patientName: formatPrivacyName(appt.patient.firstName, appt.patient.lastName),
        therapistName: appt.therapist.user.name,
        roomOrBay: appt.roomOrBay ?? (appt.type === "INITIAL_CONSULTATION" ? "Cabin" : "Bay"),
        calledAt: appt.updatedAt.toISOString(),
      },
    });
  } catch (err) {
    next(err);
  }
});
