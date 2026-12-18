/**
 * Every TanStack Query key in the website comes from here, so pages that show the same data share one cache entry,
 * and refresh groups (lib/invalidate.ts) can find data by the key's first part.
 *
 * Rule: the FIRST element is the "root" (what kind of data). Refresh groups match on it, so a new key must start
 * with a root listed in a KEYS group in lib/invalidate.ts. Params go in as one object so their order never matters.
 */
type Params = Record<string, unknown>;

export const qk = {
  me: () => ["me"] as const,
  dashboard: () => ["dashboard"] as const,
  notificationsMe: () => ["notifications-me"] as const,

  attendance: {
    me: () => ["attendance-me"] as const,
    register: (date: string) => ["attendance-register", date] as const,
    history: (userId: string | undefined, month: string) => ["attendance-history", userId ?? "me", month] as const,
  },
  leave: {
    me: (year: number) => ["leave-me", year] as const,
    requests: (filter: string, year: number) => ["leave-requests", filter, year] as const,
    pendingCount: () => ["leave-pending-count"] as const,
    balances: (year: number) => ["leave-balances", year] as const,
  },

  /* Front desk */
  appointments: {
    all: () => ["appointments"] as const,
    list: (params: Params) => ["appointments", "list", params] as const,
  },
  appointment: (id: string) => ["appointment", id] as const,
  availability: (params: Params) => ["availability", params] as const,
  availabilitySummary: (params: Params) => ["availability-summary", params] as const,
  recurringPreview: (params: Params) => ["recurring-preview", params] as const,
  planner: (day: string, therapistId: string, extraIds: string) => ["planner", day, therapistId, extraIds] as const,
  calendar: (day: string) => ["calendar", day] as const,
  homeVisits: (day: string) => ["home-visits", day] as const,

  /* Patients */
  patients: {
    all: () => ["patients"] as const,
    list: (params: Params) => ["patients", "list", params] as const,
    /** Small search boxes (booking, billing, plan form): `scope` keeps their different page sizes apart. */
    search: (scope: string, search: string) => ["patients", "search", scope, search] as const,
  },
  patient: (id: string) => ["patient", id] as const,
  patientLite: {
    byId: (id: string) => ["patient-lite", id] as const,
    search: (search: string) => ["patient-lite", "search", search] as const,
  },
  patientAttendance: (id: string) => ["patient-attendance", id] as const,
  progress: (patientId: string) => ["progress", patientId] as const,
  addresses: (patientId: string) => ["addresses", patientId] as const,

  /* Clinical */
  plans: {
    all: () => ["plans"] as const,
    list: (params: Params) => ["plans", "list", params] as const,
    activeFor: (patientId: string) => ["plans", "active", patientId] as const,
  },
  plan: (id: string) => ["plan", id] as const,
  progressLog: (planId: string) => ["progress-log", planId] as const,
  consultation: (id: string) => ["consultation", id] as const,
  sessions: { all: () => ["sessions"] as const, today: () => ["sessions", "today"] as const },

  /* Finance */
  invoices: {
    all: () => ["invoices"] as const,
    list: (params: Params) => ["invoices", "list", params] as const,
  },
  invoice: (id: string) => ["invoice", id] as const,
  invoicePreview: (body: unknown) => ["invoice-preview", body] as const,
  /** The package catalogue; admins also see inactive ones. */
  packages: (includeInactive = false) => ["packages", includeInactive ? "all" : "active"] as const,
  patientPackages: {
    all: () => ["patient-packages"] as const,
    list: (params: Params) => ["patient-packages", "list", params] as const,
    activeFor: (patientId: string) => ["patient-packages", "active", patientId] as const,
  },
  report: (name: string, params: Params = {}) => ["report", name, params] as const,

  /* Administration */
  therapists: {
    all: () => ["therapists"] as const,
    /** One entry per filter: the full admin list (with inactive) and the home-visit list must not share a cache entry. */
    list: (opts: { homeVisit?: boolean; includeInactive?: boolean } = {}) => ["therapists", "list", { homeVisit: !!opts.homeVisit, includeInactive: !!opts.includeInactive }] as const,
  },
  schedule: (therapistId: string) => ["schedule", therapistId] as const,
  specializations: () => ["specializations"] as const,
  users: () => ["users"] as const,
  settings: () => ["settings"] as const,
  dataReset: () => ["data-reset"] as const,

  /* TV board */
  tv: { board: () => ["tv-board"] as const, staff: (key: string) => ["tv-staff", key] as const },
};
