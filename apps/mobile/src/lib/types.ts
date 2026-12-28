export type AppointmentType = "INITIAL_CONSULTATION" | "FOLLOW_UP_CONSULTATION" | "THERAPY_SESSION" | "HOME_VISIT";
/** Booked ahead, or a patient who walked in. */
export type AppointmentSource = "SCHEDULED" | "WALK_IN";
/** Treated at the clinic (hub) or at their home. */
export type PatientType = "HUB" | "HOME";
export const PATIENT_TYPES: { value: PatientType; label: string }[] = [
  { value: "HUB", label: "Hub visit" },
  { value: "HOME", label: "Home visit" },
];
/** NEW: no completed visit yet · REGULAR: ongoing care · OCCASIONAL: has visited, no ongoing care. */
export type PatientCategory = "NEW" | "REGULAR" | "OCCASIONAL";

export const CATEGORY_LABEL: Record<PatientCategory, string> = { NEW: "New", REGULAR: "Regular", OCCASIONAL: "Occasional" };

export interface VisitStats {
  completedVisits: number;
  lastVisitAt: string | null;
  nextVisitAt: string | null;
  category: PatientCategory;
}

export interface Appointment {
  id: string;
  appointmentNo: string;
  type: AppointmentType;
  status: string;
  source?: AppointmentSource;
  startAt: string;
  endAt: string;
  notes: string | null;
  patient: { id: string; patientCode: string; firstName: string; lastName: string | null; phone: string };
  therapist: { id: string; colorTag: string | null; user: { name: string } };
  treatmentPlan: { id: string; title: string } | null;
  therapySession: { id: string; status: string; sessionNumber: number | null } | null;
  /** The consultation's notes, and the plan declared in it. */
  consultation: { id: string; treatmentPlan?: { id: string; title: string } | null } | null;
  homeVisit?: { id: string; status: string; painScore?: number | null; assessment?: string | null } | null;
  /** What the visit costs (staff only; absent from an older API). */
  charge?: VisitCharge | null;
}

/** See visitCharges() in the API: the visit's own bill lines before GST, and whether they can still be changed. */
export interface VisitCharge {
  amount: number | null;
  state: "DRAFT" | "BILLED" | "PAID" | "PACKAGE" | "NONE";
  invoiceId: string | null;
  invoiceNo: string | null;
  editable: boolean;
}

export interface Dashboard {
  totalPatients: number;
  newPatientsMonth: number;
  regularPatients: number;
  walkInsToday: number;
  scheduledToday: number;
  todayAppointments: number;
  pendingAppointments: number;
  completedSessionsToday: number;
  availableTherapists: number;
  revenueToday: number | null;
  revenueMonth: number | null;
  therapistUtilization: { therapistId: string; name: string; colorTag: string | null; onLeave: boolean; booked: number; total: number; percent: number }[];
}

export interface PatientListItem {
  patientType?: PatientType;
  id: string;
  patientCode: string;
  firstName: string;
  lastName: string | null;
  gender: string;
  phone: string;
  dateOfBirth?: string | null;
  packages?: { id: string; remainingSessions: number; expiryDate: string }[];
  treatmentPlans?: { id: string; title: string }[];
  primaryTherapistId?: string | null;
  primaryTherapist?: { id: string; colorTag: string | null; user: { name: string } } | null;
  visits?: VisitStats;
}

export interface PatientDetail {
  patientType?: PatientType;
  /** Already has a First Consultation (booked or held): booking no longer offers one. */
  hasFirstConsultation?: boolean;
  /** Their First Consultation was at home: a patient who can't come to the hub, treated by home visits. */
  treatedAtHome?: boolean;
  id: string;
  patientCode: string;
  firstName: string;
  lastName: string | null;
  gender: string;
  dateOfBirth: string | null;
  phone: string;
  email: string | null;
  emergencyName: string | null;
  emergencyPhone: string | null;
  referredBy: string | null;
  primaryTherapistId?: string | null;
  primaryTherapist?: { id: string; colorTag: string | null; user: { name: string } } | null;
  addresses: { id: string; label: string; line1: string; city: string; pincode: string; isDefault: boolean }[];
  medicalHistory: MedicalHistoryEntry[];
  packages: { id: string; status: string; remainingSessions: number; totalSessions: number; expiryDate: string; package: { name: string } }[];
  treatmentPlans: { id: string; title: string; status: string; prescribedSessions: number; createdAt: string }[];
  appointments: { id: string; appointmentNo: string; type: string; status: string; startAt: string; therapist: { user: { name: string } } }[];
  visits?: VisitStats;
}

export interface Therapist {
  id: string;
  colorTag: string | null;
  isAvailableForHomeVisit: boolean;
  user: { id: string; name: string };
  specializations: { specialization: { id: string; name: string } }[];
}

export type TreatmentOutcome = "GOALS_MET" | "PARTIALLY_MET" | "NOT_MET" | "DISCONTINUED";

export const OUTCOME_LABEL: Record<TreatmentOutcome, string> = {
  GOALS_MET: "Goals met",
  PARTIALLY_MET: "Partially met",
  NOT_MET: "Not met",
  DISCONTINUED: "Discontinued",
};

export interface PlanProgress {
  completedSessions: number;
  upcomingSessions: number;
  /** Visits still booked under the plan (incl. one in progress). */
  bookedVisits: number;
  remaining: number;
  percent: number;
  /** All prescribed sessions are done. */
  readyToComplete: boolean;
  /** Pain after the most recent completed session. */
  latestPain: number | null;
}

export interface TreatmentPlan {
  id: string;
  planNo: string;
  title: string;
  diagnosis: string | null;
  goals: string | null;
  status: string;
  prescribedSessions: number;
  frequencyPerWeek: number;
  instructions: string | null;
  completedAt?: string | null;
  outcome?: TreatmentOutcome | null;
  finalPainScore?: number | null;
  dischargeSummary?: string | null;
  homeProgram?: string | null;
  createdAt: string;
  therapist: { id: string; user: { name: string } };
  items: PlanItem[];
}

export type TreatmentPlace = "IN_HUB" | "HOME";

/** One therapy of a plan, with its price declaration (price and discount per session, in rupees, as decimal strings). */
export interface PlanItem {
  id: string;
  category: string;
  name: string;
  sets: number | null;
  reps: number | null;
  /** Sessions this therapy is given (null = every session). Absent from an older API. */
  days?: number | null;
  place?: TreatmentPlace | null;
  price?: string | null;
  discount?: string;
  discountReason?: string | null;
}

/** One visit of a plan, day by day (see planVisits() in the API). */
export interface PlanVisit {
  id: string;
  /** Null for a missed visit. */
  dayNo: number | null;
  /** The therapies given that day. */
  sessionName: string;
  therapistName: string;
  startAt: string;
  endAt: string;
  type: AppointmentType;
  status: string;
  therapySessionId: string | null;
  homeVisitId: string | null;
  /** VAS 0–10: pain after the session (else before), or the home visit's pain score. */
  painScore: number | null;
  /** The assessment for the day. */
  assessment: string | null;
}

export interface PlanDetail extends TreatmentPlan {
  progress: PlanProgress;
  /** The plan came from a First Consultation held at home: its treatments default to home visits. */
  atHome?: boolean;
  /** Absent from an older API. */
  visits?: PlanVisit[];
  therapySessions: { id: string; sessionNumber: number | null; status: string; painBefore: number | null; painAfter: number | null; completedAt: string | null }[];
}

export interface TherapySession {
  id: string;
  sessionNumber: number | null;
  status: string;
  painBefore: number | null;
  painAfter: number | null;
  notes: string | null;
  homeAdvice: string | null;
  progressRating: number | null;
  coverReason: string | null;
  coveredByName: string | null;
  patient: { id: string; patientCode: string; firstName: string; lastName: string | null };
  therapist: { id: string; user: { name: string } };
  appointment: { id: string; appointmentNo: string; startAt: string; endAt: string; status: string };
  treatmentPlan: { title: string; prescribedSessions: number; items: { id: string; category: string; name: string; sets: number | null; reps: number | null }[] } | null;
  patientPackage: { id: string; remainingSessions: number; package: { name: string } } | null;
  exercises: { id: string; name: string; sets: number | null; reps: number | null }[];
}

export interface PatientPackage {
  id: string;
  remainingSessions: number;
  status: string;
  package: { name: string };
}

export interface Invoice {
  id: string;
  invoiceNo: string;
  status: string;
  totalAmount: string;
  paidAmount: string;
  dueAmount: string;
  issuedAt: string | null;
  createdAt: string;
  patient?: { id: string; patientCode: string; firstName: string; lastName: string | null };
  /** The physio this bill belongs to (they collect it; it counts in their collections). */
  therapistId?: string | null;
  therapist?: { id: string; user: { name: string } } | null;
}

export interface InvoiceDetail extends Invoice {
  subtotal: string;
  discountAmount: string;
  discountReason: string | null;
  taxableAmount: string;
  gstPercent: string;
  cgstAmount: string;
  sgstAmount: string;
  igstAmount: string;
  notes: string | null;
  items: {
    id: string;
    type: string;
    description: string;
    quantity: number;
    unitPrice: string;
    discount: string;
    amount: string;
    appointmentId: string | null;
    patientPackageId: string | null;
    /** The visit this line was drafted for (set when the bill was made automatically at booking). */
    appointment?: { id: string; appointmentNo: string; startAt: string; type: string } | null;
  }[];
  payments: {
    id: string;
    receiptNo: string;
    method: string;
    amount: string;
    status: string;
    paidAt: string | null;
    refunds?: { id: string; amount: string; reason: string; status: string; createdAt: string }[];
  }[];
  patient: { id: string; patientCode: string; firstName: string; lastName: string | null; phone: string };
}

export interface AvailabilityRow {
  therapistId: string;
  therapistName: string;
  colorTag: string | null;
  onLeave?: boolean;
  dayOff?: boolean;
  holiday?: string | null;
  specializations: string[];
  slots: { slotId: string; startAt: string; endAt: string }[];
  /** Booked or blocked times, for the Available / Booked / Unavailable legend. */
  taken?: { startAt: string; endAt: string; status: "BOOKED" | "BLOCKED" }[];
  /** Free 30-min starts blocked because their full session window (e.g. 1 hr) overlaps a booking/block. */
  overlapBlocked?: { startAt: string; endAt: string; reason: "OVERLAP" }[];
  counts?: { free: number; booked: number; blocked: number };
}

export interface Me {
  id: string;
  name: string;
  email: string | null;
  phone: string;
  role: string;
  therapist: { id: string; colorTag: string | null } | null;
}

export type ProgressStatus = "IMPROVED" | "SAME" | "WORSE";

export const PROGRESS_STATUS_LABEL: Record<ProgressStatus, string> = { IMPROVED: "Improved", SAME: "Same", WORSE: "Worse" };

/** How one therapy of the plan went on a day. */
export interface ProgressItem {
  itemId: string | null;
  name: string;
  /** DONE = given in that day's session; the others are older per-therapy ratings. */
  status: ProgressStatus | "DONE";
  note: string | null;
  /** Shown from an earlier day because nothing was recorded for it on this one. */
  carriedForward: boolean;
}

/** One day of a plan's progress. Days without an entry carry the last recorded values forward. */
export interface ProgressDay {
  date: string; // YYYY-MM-DD
  painScore: number | null;
  status: ProgressStatus | null;
  notes: string | null;
  /** Per-therapy status (absent when the server is older than the app). */
  items?: ProgressItem[];
  carriedForward: boolean;
  /** Date of the entry these values come from. */
  recordedOn: string | null;
  entryId: string | null;
  /** The physio who recorded that day's session (absent when the server is older than the app). */
  recordedBy?: string | null;
  /**
   * The day in the plan's ledger (absent from an older server): DONE = session recorded; MISSED = visit booked but the
   * patient didn't come / it never started; NOT_RECORDED = the patient came but no session was recorded; DUE = today's
   * visit, not recorded yet; NONE = no visit and nothing recorded (not a treatment day, not listed).
   */
  state?: "DONE" | "MISSED" | "NOT_RECORDED" | "DUE" | "NONE";
  /** Day 1, Day 2, … for recorded days. */
  dayNo?: number | null;
  /** The day's visit status (NO_SHOW = didn't come), null when no visit was booked. */
  visitStatus?: string | null;
  /** The day the entry was first saved: later than `date` when it was recorded afterwards. */
  recordedAt?: string | null;
}

export interface ProgressLog {
  days: ProgressDay[]; // newest first
  entries: number;
  editable: boolean;
}

/* ─────────────── Day planner ─────────────── */

export interface PlannerTherapist {
  id: string;
  name: string;
  colorTag: string | null;
  homeVisits: boolean;
  onLeave: boolean;
  slots: { total: number; free: number; booked: number; blocked: number };
  full: boolean;
}

export interface PlannerSlot {
  id: string;
  therapistId: string;
  startAt: string;
  endAt: string;
  status: "AVAILABLE" | "BOOKED" | "BLOCKED";
}

export interface PlannerAppointment {
  id: string;
  appointmentNo: string;
  type: AppointmentType;
  status: string;
  source: AppointmentSource;
  startAt: string;
  endAt: string;
  therapistId: string;
  /** Booked with a physio who is away that day: move it to someone who is working. */
  needsMove?: boolean;
  patient: { id: string; patientCode: string; firstName: string; lastName: string | null; phone: string };
  treatmentPlan: { id: string; title: string; planNo: string } | null;
}

/** A patient in ongoing care who still needs a visit on the planned day. */
export interface PlannerCandidate {
  patient: { id: string; patientCode: string; firstName: string; lastName: string | null; phone: string };
  category: PatientCategory;
  lastVisitAt: string | null;
  completedVisits: number;
  plan: { id: string; planNo: string; title: string; frequencyPerWeek: number; prescribedSessions: number; sessionsBooked: number; full: boolean } | null;
  package: { id: string; name: string; remaining: number; expiryDate: string } | null;
  type: "THERAPY_SESSION" | "FOLLOW_UP_CONSULTATION" | "INITIAL_CONSULTATION";
  therapistId: string | null;
  therapistOnLeave: boolean;
  usualTime: string | null;
  suggestedSlotId: string | null;
  suggestedIsUsual: boolean;
  /** The patient's usual physio, and whether they are away that day (another physio covers). */
  regularTherapistId: string | null;
  regularTherapistName: string | null;
  regularAway: boolean;
  regularAwayReason: "ON_LEAVE" | "NOT_WORKING" | null;
  /** Planned with someone other than the regular physio. */
  covering: boolean;
}

export interface PlannerDay {
  date: string;
  therapists: PlannerTherapist[];
  slots: PlannerSlot[];
  appointments: PlannerAppointment[];
  toPlan: PlannerCandidate[];
}

export interface PlannerBookResult {
  booked: number;
  failed: number;
  results: { patientId: string; slotId: string; ok: boolean; appointmentId?: string; appointmentNo?: string; error?: string; code?: string }[];
}

/* ─────────────── Consultations ─────────────── */

export interface Assessment {
  id: string;
  painScore: number | null;
  painLocation: string | null;
  painType: string | null;
  aggravatingFactors: string | null;
  relievingFactors: string | null;
  posture: string | null;
  rangeOfMotion: Record<string, string> | null;
  muscleStrength: Record<string, string> | null;
  specialTests: { name: string; result: string }[] | null;
  mobilityStatus: string | null;
  gait: string | null;
  observations: string | null;
  diagnosis: string | null;
}

export interface Consultation {
  id: string;
  appointmentId: string;
  status: "DRAFT" | "FINAL";
  finalizedAt: string | null;
  isFollowUp: boolean;
  chiefComplaint: string | null;
  symptoms: string | null;
  historyOfIllness: string | null;
  clinicalImpression: string | null;
  recommendations: string | null;
  followUpDate: string | null;
  createdAt: string;
  updatedAt: string;
  assessment: Assessment | null;
  therapist: { id: string; user: { name: string } };
  treatmentPlan: { id: string; planNo: string; title: string; status: string } | null;
}

export interface ConsultationHistoryEntry {
  id: string;
  at: string;
  by: string;
  role: string | null;
  part: "Notes" | "Assessment";
  action: "Written" | "Edited";
  fields: string[];
}

/** Sent with 409 ACTIVE_PLAN_EXISTS when activating a second plan for a patient. */
export interface ActivePlanConflict {
  planId: string;
  planNo: string;
  title: string;
  upcomingVisits: number;
}

/* ─────────────── Reports ─────────────── */

/** What the clinic charges for one treatment of a category (billing by treatment). */
export interface TreatmentPrice {
  id: string;
  category: string;
  price: string;
  isActive: boolean;
  sortOrder: number;
}

export interface MedicalHistoryEntry {
  id: string;
  condition: string;
  details: string | null;
  diagnosedOn: string | null;
  medications: string | null;
  surgeries: string | null;
  allergies: string | null;
  isOngoing: boolean;
}

export interface MonthlyRow {
  month: string; // YYYY-MM
  visits: number;
  completed: number;
  walkIns: number;
  scheduled: number;
  noShows: number;
  newPatients: number;
}

/* ─────────────── Analytics (Reports → Patients / Outcomes / Operations / Finance) ─────────────── */

export interface DateRange {
  from: string;
  to: string;
}

export interface PatientAnalytics {
  range: DateRange;
  totalPatients: number;
  newPatients: number;
  activePatients: number;
  returningPatients: number;
  returningRate: number;
  dropOffDays: number;
  dropOffCount: number;
  dropOffCapped: boolean;
  dropOffs: { id: string; patientCode: string; firstName: string; lastName: string | null; phone: string; lastVisit: string; visits: number; daysAgo: number }[];
  referralSources: { name: string; count: number }[];
  gender: { gender: string; count: number }[];
  ageGroups: { bucket: string; count: number }[];
  patientTypes: { type: string; count: number }[];
}

export interface OutcomeAnalytics {
  range: DateRange;
  sessionsCompleted: number;
  sessionsMeasured: number;
  avgPainBefore: number | null;
  avgPainAfter: number | null;
  avgPainReduction: number | null;
  reliefRate: number;
  avgProgressRating: number | null;
  activePlans: number;
  completedPlans: number;
  outcomes: { goalsMet: number; partiallyMet: number; notMet: number; discontinued: number; notRecorded: number };
  goalsMetRate: number;
  /** Daily check-ins (Improved / Same / Worse) recorded in the period. */
  daily?: { entries: number; improved: number; same: number; worse: number; improvingRate: number; avgPain: number | null };
  avgPrescribedSessions: number | null;
  avgSessionsDone: number | null;
  avgFinalPain: number | null;
  byTherapist: { therapistId: string; name: string; sessions: number; avgReduction: number | null; reliefRate: number; avgRating: number | null }[];
}

export interface OperationsAnalytics {
  range: DateRange;
  totalVisits: number;
  busiestDay: string | null;
  busiestHour: number | null;
  perDay: { day: string; count: number }[];
  perHour: { hour: number; count: number }[];
  heatmap: { hours: number[]; days: string[]; cells: { day: string; hour: number; count: number }[] };
  slotFillRate: number;
  slotsBooked: number;
  slotsUnused: number;
  homeVisitShare: number;
  byType: { type: string; count: number }[];
  avgSessionMinutes: number | null;
  sessionsTimed: number;
  perTherapist: { therapistId: string; name: string; colorTag: string | null; visits: number; completed: number; noShowRate: number; cancelRate: number }[];
}

export interface FinanceAnalytics {
  range: DateRange;
  previousRange: DateRange;
  netRevenue: number;
  previousNetRevenue: number;
  changePct: number | null;
  invoicesIssued: number;
  billed: number;
  collected: number;
  stillDue: number;
  collectionRate: number;
  paymentMethods: { method: string; total: number; count: number; share: number }[];
  completedVisits: number;
  revenuePerVisit: number | null;
  payingPatients: number;
  revenuePerPatient: number | null;
  packagesSold: number;
  packageRevenue: number;
  packageSessionsRedeemed: number | null;
}
