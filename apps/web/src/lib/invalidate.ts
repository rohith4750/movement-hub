import type { QueryClient } from "@tanstack/react-query";

/**
 * Groups of query keys that change together. After a save, refresh only the group it affects
 * instead of every query in the app (`qc.invalidateQueries()` with no filter).
 */
export const KEYS = {
  appointments: [
    "appointments",
    "appointment",
    "calendar",
    "schedule",
    "planner",
    "availability",
    "availability-summary",
    "recurring-preview",
    "sessions",
    "home-visits",
    "patient",
    "patient-attendance",
    "plans",
    "plan",
    "progress-log",
    "patient-packages",
    "progress",
    "consultation",
    "invoices",
    "invoice",
    "dashboard",
    "report",
    "tv-board",
  ],
  patients: [
    "patients",
    "patient",
    "patient-lite",
    "patient-attendance",
    "addresses",
    "appointments",
    "calendar",
    "planner",
    "availability",
    "availability-summary",
    "sessions",
    "home-visits",
    "plans",
    "invoices",
    "patient-packages",
    "dashboard",
    "report",
  ],
  /** Consultations, plans, sessions and progress. */
  clinical: ["consultation", "plans", "plan", "progress-log", "progress", "patient", "patients", "sessions", "appointment", "appointments", "planner", "patient-packages", "dashboard", "report"],
  packageSale: ["patient-packages", "patient", "invoices", "invoice", "plans", "plan", "dashboard", "report"],
  /** The package catalogue. */
  packages: ["packages", "patient-packages"],
  billing: ["invoices", "invoice", "invoice-preview", "patient", "patient-packages", "dashboard", "report"],
  staff: ["users", "therapists", "attendance-register", "attendance-history", "me"],
  therapists: ["therapists", "users", "schedule", "planner", "availability", "availability-summary", "calendar", "appointments", "specializations", "dashboard", "tv-board"],
  attendance: ["attendance-me", "attendance-history", "attendance-register", "dashboard", "tv-staff", "tv-board"],
  leave: ["leave-me", "leave-requests", "leave-balances", "leave-pending-count", "calendar", "planner", "attendance-register", "attendance-me", "dashboard"],
  settings: ["settings", "data-reset", "invoice-preview", "dashboard"],
  account: ["me", "notifications-me"],
  tv: ["tv-board", "tv-staff"],
} as const;

export type RefreshGroup = keyof typeof KEYS;

export function refresh(qc: QueryClient, ...groups: RefreshGroup[]) {
  const roots = new Set<string>(groups.flatMap((g) => KEYS[g]));
  return qc.invalidateQueries({ predicate: (q) => roots.has(String(q.queryKey[0])) });
}
