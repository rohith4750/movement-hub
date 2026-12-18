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
    "sessions",
    "home-visits",
    "patient",
    "patient-attendance",
    "plans",
    "plan",
    "patient-packages",
    "progress",
    "consultation",
    "dashboard",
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
  ],
  packageSale: ["patient-packages", "patient", "invoices", "invoice", "plans", "plan", "dashboard"],
  billing: ["invoices", "invoice", "invoice-preview", "patient", "patient-packages", "dashboard"],
  staff: ["users", "therapists", "attendance-register", "attendance-history"],
  therapists: ["therapists", "users", "schedule", "planner", "availability", "availability-summary", "calendar", "appointments", "dashboard"],
  attendance: ["attendance-me", "attendance-history", "attendance-register", "dashboard"],
  leave: ["leave-me", "leave-requests", "leave-balances", "leave-pending-count", "calendar", "planner", "attendance-register", "attendance-me", "dashboard"],
} as const;

export function refresh(qc: QueryClient, ...groups: (keyof typeof KEYS)[]) {
  const roots = new Set<string>(groups.flatMap((g) => KEYS[g]));
  return qc.invalidateQueries({ predicate: (q) => roots.has(String(q.queryKey[0])) });
}
