import { useQuery } from "@tanstack/react-query";
import { api } from "./api";
import { hasRole, useAuth } from "./auth";
import { pagedListOptions } from "./paged";
import { qk } from "./query-keys";
import type {
  VisitCharge,
  Appointment,
  Consultation,
  ConsultationHistoryEntry,
  Dashboard,
  DateRange,
  FinanceAnalytics,
  Invoice,
  Me,
  MonthlyRow,
  OperationsAnalytics,
  OutcomeAnalytics,
  PatientAnalytics,
  PatientDetail,
  PatientListItem,
  PlannerDay,
  Therapist,
  TherapySession,
  TreatmentPlan,
  TreatmentPrice,
} from "./types";

/**
 * Shared read hooks. A screen that needs data another screen also shows uses the hook here, so
 * both share one cache entry (same key, same fetch, same refresh rules — see lib/refresh.ts).
 */

/** Physiotherapists see their own appointments/sessions; other roles see the whole clinic. */
export const useMyTherapistId = () => useAuth((s) => (s.user?.role === "PHYSIOTHERAPIST" ? s.user.therapistId ?? undefined : undefined));

export function useMe() {
  return useQuery({ queryKey: qk.me(), queryFn: () => api.get<Me>("/auth/me") });
}

export function useNotificationPrefs() {
  return useQuery({ queryKey: qk.notificationPrefs(), queryFn: () => api.get<{ push: boolean }>("/notifications/preferences") });
}

/* ─────────────── Leave ─────────────── */

export type LeaveStatus = "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED";
export type LeaveBalance = { year: number; allowance: number | null; used: number; pending: number; left: number | null };
export type LeaveConflict = { id: string; appointmentNo: string; startAt: string; patient: { firstName: string; lastName: string | null; phone: string } };
export type LeaveItem = {
  id: string;
  therapistId: string;
  therapistName?: string;
  startDate: string;
  endDate: string;
  halfDay: "AM" | "PM" | null;
  days: number;
  unpaidDays: number;
  reason: string | null;
  status: LeaveStatus;
  createdAt: string;
  decidedAt: string | null;
};
export type LeaveRequest = LeaveItem & { balance: LeaveBalance; conflicts: LeaveConflict[] };

/** My leave balance for the year, my working days and my requests (physios). */
export function useMyLeave(year: number) {
  return useQuery({ queryKey: qk.leave.mine(year), queryFn: () => api.get<{ balance: LeaveBalance; workingDays: string[]; leaves: LeaveItem[] }>(`/leave/me?year=${year}`) });
}

/** Waiting leave requests (admin). */
export function useLeaveRequests(enabled = true) {
  return useQuery({ queryKey: qk.leave.requests(), queryFn: () => api.get<LeaveRequest[]>("/leave/requests"), enabled, refetchInterval: 5 * 60_000 });
}

/** Every physio's allowance / used / waiting / left for a year (admin). */
export function useLeaveBalances(year: number) {
  return useQuery({ queryKey: qk.leave.balances(year), queryFn: () => api.get<{ year: number; rows: (LeaveBalance & { therapistId: string; name: string })[] }>(`/leave/balances?year=${year}`) });
}

/* ─────────────── Staff attendance ─────────────── */

export type AttendanceStatus = "PRESENT" | "LATE" | "ABSENT" | "ON_LEAVE" | "OFF" | "NOT_YET";
export type AttendanceRecord = { checkInAt: string; checkOutAt: string | null; checkIn: string; checkOut: string | null; markedByAdmin: boolean };
export type MyAttendance = { date: string; expectedStart: string | null; onLeave: boolean; off: boolean; status: AttendanceStatus; lateBy: number; record: AttendanceRecord | null };
export type AttendanceRow = { userId: string; name: string; role: string; expectedStart: string | null; status: AttendanceStatus; lateBy: number; record: AttendanceRecord | null };
export type AttendanceDay = { date: string; summary: { present: number; late: number; absent: number; notYet: number; onLeave: number; off: number }; staff: AttendanceRow[] };

export type AttendanceDayRow = { date: string; dayCode: string; expectedStart: string | null; status: AttendanceStatus; lateBy: number; workedMinutes: number; record: AttendanceRecord | null };
export type AttendanceHistory = {
  month: string;
  user: { id: string; name: string; role: string };
  summary: { present: number; late: number; absent: number; onLeave: number; off: number; workedMinutes: number; averageCheckIn: string | null };
  days: AttendanceDayRow[];
};

/** One person's month (newest day first). Without `userId` it's my own; an admin may pass anyone's. */
export function useAttendanceHistory(month: string, userId?: string) {
  const qs = userId ? `&userId=${userId}` : "";
  return useQuery({ queryKey: qk.attendance.history(month, userId), queryFn: () => api.get<AttendanceHistory>(`/attendance/history?month=${month}${qs}`) });
}

/** Have I checked in today? Re-checked every few minutes so "not yet" turns into "late" on its own. */
export function useMyAttendance(enabled = true) {
  return useQuery({ queryKey: qk.attendance.me(), queryFn: () => api.get<MyAttendance>("/attendance/me"), enabled, refetchInterval: 5 * 60_000 });
}

/** The admin's register for one day: everyone's status and times. */
export function useAttendanceDay(date: string, enabled = true) {
  return useQuery({ queryKey: qk.attendance.day(date), queryFn: () => api.get<AttendanceDay>(`/attendance?date=${date}`), enabled, refetchInterval: 2 * 60_000 });
}

export function useDashboard() {
  return useQuery({ queryKey: qk.dashboard(), queryFn: () => api.get<Dashboard>("/reports/dashboard"), refetchInterval: 5 * 60_000 });
}

/* ─────────────── Front desk ─────────────── */

/** Appointments on a day. Defaults to whole clinic; `mine = true` limits a physio to their own. */
export function useAppointmentsOn(date: string, mine = false, pollMs?: number) {
  const myId = useMyTherapistId();
  const therapistId = mine ? myId : undefined;
  return useQuery({
    ...appointmentsOnOptions(date, therapistId),
    select: (r) => r.data,
    refetchInterval: pollMs,
  });
}

/**
 * Key + fetch for one day's appointments. The screen's hook and the "load it ahead of time" calls (queryClient.prefetchQuery)
 * both use this, so data loaded ahead is exactly what the screen then reads from the cache.
 */
export const appointmentsOnOptions = (date: string, therapistId?: string) => ({
  queryKey: qk.appointments.day(date, therapistId),
  queryFn: () => api.page<Appointment>("/appointments", { date, therapistId, limit: 100 }),
});

export function useAppointment(id: string | undefined) {
  return useQuery({ queryKey: qk.appointment(id ?? ""), queryFn: () => api.get<Appointment>(`/appointments/${id}`), enabled: !!id });
}

/** The day planner for a date (tomorrow by default on the screen). */
/** `include`: patients the front desk added by hand, planned even if not in ongoing care. */
export function usePlanner(date: string, therapistId?: string, include: string[] = []) {
  return useQuery({
    queryKey: qk.planner(date, therapistId, include),
    queryFn: () => api.get<PlannerDay>("/planner", { date, therapistId, include: include.join(",") }),
    // Several people plan at once (three physios + front desk): keep it fresh while it's open.
    refetchInterval: 60_000,
    staleTime: 15_000,
  });
}

export const sessionOptions = (id: string) => ({ queryKey: qk.session(id), queryFn: () => api.get<TherapySession>(`/therapy-sessions/${id}`) });

export function useTodaySessions() {
  const user = useAuth((s) => s.user);
  return useQuery({
    queryKey: qk.sessions.today(),
    queryFn: () => api.get<TherapySession[]>("/therapy-sessions/today"),
    enabled: hasRole(user, "PHYSIOTHERAPIST", "ADMIN", "RECEPTIONIST"),
    refetchInterval: 2 * 60_000,
  });
}

/* ─────────────── Patients & clinical ─────────────── */

export const patientOptions = (id: string) => ({ queryKey: qk.patient(id), queryFn: () => api.get<PatientDetail>(`/patients/${id}`) });

export function usePatient(id: string | undefined) {
  return useQuery({ ...patientOptions(id ?? ""), enabled: !!id });
}

/** The Patients tab's list, page by page. `mine` = a physio's own patients; a typed search always looks at everyone (see the tab). */
export const patientListKey = (search: string, mine: boolean) => qk.patients.paged("tab", { search, mine });
export const patientListParams = (search: string, mine: boolean) => ({ search: search || undefined, sort: "createdAt:desc", mine: mine ? "true" : undefined });
export const patientListOptions = (search: string, mine: boolean) => pagedListOptions<PatientListItem>(patientListKey(search, mine), "/patients", patientListParams(search, mine));

export function useActivePlans(patientId: string | undefined) {
  return useQuery({
    queryKey: qk.plans.activeFor(patientId ?? ""),
    queryFn: () => api.page<TreatmentPlan>("/treatment-plans", { patientId, status: "ACTIVE" }),
    select: (r) => r.data,
    enabled: !!patientId,
  });
}

export function useConsultation(id: string | undefined) {
  return useQuery({ queryKey: qk.consultation(id ?? ""), queryFn: () => api.get<Consultation>(`/consultations/${id}`), enabled: !!id });
}

export function useConsultationHistory(id: string | undefined, enabled = true) {
  return useQuery({
    queryKey: qk.consultationHistory(id ?? ""),
    queryFn: () => api.get<ConsultationHistoryEntry[]>(`/consultations/${id}/history`),
    enabled: !!id && enabled,
  });
}

/** The patient's most recent finished consultation other than this visit's, for comparison. */
export function usePreviousAssessment(patientId: string | undefined, appointmentId: string) {
  return useQuery({
    queryKey: qk.previousAssessment(patientId ?? "", appointmentId),
    queryFn: () => api.page<Consultation>("/consultations", { patientId, status: "FINAL", excludeAppointmentId: appointmentId, limit: 1 }),
    select: (r) => r.data[0] ?? null,
    enabled: !!patientId,
    staleTime: 5 * 60_000,
  });
}

/* ─────────────── Staff ─────────────── */

/** Active physiotherapists (optionally only those who do home visits). Shared by every picker. */
export function useTherapists(opts: { homeVisit?: boolean; enabled?: boolean } = {}) {
  return useQuery({
    queryKey: qk.therapists.list({ homeVisit: opts.homeVisit }),
    queryFn: () => api.get<Therapist[]>("/therapists", { homeVisit: opts.homeVisit || undefined }),
    enabled: opts.enabled ?? true,
    staleTime: 5 * 60_000,
  });
}

/* ─────────────── Finance & reports ─────────────── */

export function useInvoices(status?: string) {
  return useQuery({
    queryKey: qk.invoices.list({ status: status ?? "all" }),
    queryFn: () => api.page<Invoice>("/invoices", { status, limit: 50 }),
    select: (r) => r.data,
  });
}

/** The clinic's price per treatment category, used when billing. Rarely changes. */
export function useTreatmentPrices(enabled = true) {
  return useQuery({ queryKey: qk.treatmentPrices(), queryFn: () => api.get<TreatmentPrice[]>("/settings/treatment-prices"), enabled, staleTime: 10 * 60_000 });
}

export function useMonthlyReport(months = 6, enabled = true) {
  return useQuery({ queryKey: qk.report("monthly", { months }), queryFn: () => api.get<MonthlyRow[]>("/reports/monthly", { months }), enabled, staleTime: 10 * 60_000 });
}

/* Analytics tabs of the Reports screen (admin; finance also accountant). Slow-moving, so cached for a few minutes. */
export function usePatientAnalytics(range: DateRange, enabled = true) {
  return useQuery({ queryKey: qk.report("a-patients", { ...range }), queryFn: () => api.get<PatientAnalytics>("/reports/patients", { ...range }), enabled, staleTime: 5 * 60_000 });
}
export function useOutcomeAnalytics(range: DateRange, enabled = true) {
  return useQuery({ queryKey: qk.report("a-outcomes", { ...range }), queryFn: () => api.get<OutcomeAnalytics>("/reports/outcomes", { ...range }), enabled, staleTime: 5 * 60_000 });
}
export function useOperationsAnalytics(range: DateRange, enabled = true) {
  return useQuery({ queryKey: qk.report("a-operations", { ...range }), queryFn: () => api.get<OperationsAnalytics>("/reports/operations", { ...range }), enabled, staleTime: 5 * 60_000 });
}
export function useFinanceAnalytics(range: DateRange, therapistId?: string, enabled = true) {
  return useQuery({
    queryKey: qk.report("a-finance", { ...range, therapistId: therapistId ?? "all" }),
    queryFn: () => api.get<FinanceAnalytics>("/reports/finance", { ...range, therapistId }),
    enabled,
    staleTime: 5 * 60_000,
  });
}

/* ─────────────── Patient attendance (regular sessions) ─────────────── */

export type SessionMark = "PRESENT" | "ABSENT" | "CANCELLED" | "NOT_MARKED" | "UPCOMING";
export type AttendanceTotals = { present: number; absent: number; cancelled: number; notMarked: number; upcoming: number; rate: number | null };
export type PatientAttendanceVisit = { id: string; date: string; startAt: string; type: string; status: string; mark: SessionMark; sessionNumber: number | null; therapist: string; inActivePlan: boolean };
export type PatientAttendance = {
  overall: AttendanceTotals;
  plan: (AttendanceTotals & { id: string; title: string; prescribedSessions: number }) | null;
  absentInARow: number;
  lastPresent: string | null;
  visits: PatientAttendanceVisit[];
};

/** Did the patient come to their therapy sessions and home visits? Newest first. */
export function usePatientAttendance(patientId: string | undefined) {
  return useQuery({ queryKey: qk.patientAttendance(patientId ?? ""), queryFn: () => api.get<PatientAttendance>(`/patients/${patientId}/attendance`), enabled: !!patientId });
}

/* ─────────────── What a visit costs ─────────────── */

/** The amount charged for one visit (staff only). */
export function useVisitCharge(appointmentId: string | undefined, enabled = true) {
  return useQuery({ queryKey: qk.visitCharge(appointmentId ?? ""), queryFn: () => api.get<VisitCharge>(`/appointments/${appointmentId}/charge`), enabled: enabled && !!appointmentId });
}
