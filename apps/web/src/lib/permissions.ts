import { hasRole, type Role, type SessionUser } from "./auth-store";

/**
 * Single source of truth for Movement Hub web permissions — mirrors every
 * `authorize(...)` check in `apps/web/src/server/modules/**`.
 *
 * Remember: `hasRole` implements the clinic's rule that `SUPER_ADMIN` passes
 * everything, and `PHYSIOTHERAPIST` also holds `RECEPTIONIST` + `ACCOUNTANT`
 * permissions (because Movement Hub has no separate receptionist/accountant).
 */
export const PERMISSIONS = {
  "dashboard.view": ["ADMIN", "RECEPTIONIST", "PHYSIOTHERAPIST", "ACCOUNTANT"],
  "planner.use": ["ADMIN", "RECEPTIONIST"],
  "schedule.view": ["ADMIN", "RECEPTIONIST", "PHYSIOTHERAPIST"],

  "appointments.view": ["ADMIN", "RECEPTIONIST", "PHYSIOTHERAPIST", "PATIENT"],
  "appointments.book": ["ADMIN", "RECEPTIONIST", "PATIENT"],
  "appointments.manage": ["ADMIN", "RECEPTIONIST"],
  "appointments.delete": ["ADMIN"],

  "patients.view": ["ADMIN", "RECEPTIONIST", "PHYSIOTHERAPIST", "ACCOUNTANT"],
  "patients.create": ["ADMIN", "RECEPTIONIST"],
  "patients.delete": ["ADMIN"],
  "patients.progress": ["ADMIN", "PHYSIOTHERAPIST"],

  "homeVisits.view": ["ADMIN", "RECEPTIONIST", "PHYSIOTHERAPIST"],
  "homeVisits.run": ["PHYSIOTHERAPIST"],

  "sessions.view": ["ADMIN", "PHYSIOTHERAPIST", "RECEPTIONIST"],
  "sessions.run": ["PHYSIOTHERAPIST"],
  "consultations.create": ["PHYSIOTHERAPIST", "ADMIN"],
  "plans.view": ["ADMIN", "PHYSIOTHERAPIST", "RECEPTIONIST", "PATIENT"],
  "plans.manage": ["ADMIN", "PHYSIOTHERAPIST"],

  "attendance.me": ["ADMIN", "RECEPTIONIST", "PHYSIOTHERAPIST", "ACCOUNTANT"],
  "attendance.manage": ["ADMIN"],
  "leave.me": ["PHYSIOTHERAPIST"],
  "leave.manage": ["ADMIN"],

  "billing.view": ["ADMIN", "ACCOUNTANT", "RECEPTIONIST", "PATIENT"],
  "billing.create": ["ADMIN", "ACCOUNTANT", "RECEPTIONIST"],
  "billing.cancel": ["ADMIN", "ACCOUNTANT"],
  "packages.view": ["ADMIN", "RECEPTIONIST", "ACCOUNTANT", "PATIENT"],
  "packages.manage": ["ADMIN"],

  "reports.view": ["ADMIN", "ACCOUNTANT"],
  "reports.admin": ["ADMIN"],

  "therapists.view": ["ADMIN", "RECEPTIONIST"],
  "therapists.manage": ["ADMIN"],
  "staff.manage": ["ADMIN"],
  "settings.manage": ["SUPER_ADMIN"],
  "tv.view": ["ADMIN", "RECEPTIONIST", "PHYSIOTHERAPIST"],
} as const satisfies Record<string, readonly Role[]>;

export type Permission = keyof typeof PERMISSIONS;

export function can(user: SessionUser | null, permission: Permission): boolean {
  return hasRole(user, ...PERMISSIONS[permission]);
}

export function homeForRole(role?: Role | null): string {
  return role === "PATIENT" ? "/appointments" : "/dashboard";
}

export const ROLE_SUMMARY: Record<
  Role,
  { title: string; badge: string; description: string }
> = {
  SUPER_ADMIN: {
    title: "Super Admin",
    badge: "badge-gold",
    description: "Full access to every clinic feature, staff accounts, PINs, branches, TV settings and system resets.",
  },
  ADMIN: {
    title: "Admin",
    badge: "badge-neutral",
    description: "Manages clinic operations, team register, leave approvals, therapist schedules, staff and analytics.",
  },
  PHYSIOTHERAPIST: {
    title: "Physiotherapist",
    badge: "badge-success",
    description: "Full clinical care plus front-desk and billing access: consultations, plans, sessions, planner, patients, billing, finance reports, own attendance and leave.",
  },
  RECEPTIONIST: {
    title: "Receptionist",
    badge: "badge-neutral",
    description: "Front-desk operations: day planner, appointments, check-ins, patients, home visits, packages and basic billing.",
  },
  ACCOUNTANT: {
    title: "Accountant",
    badge: "badge-warning",
    description: "Finance operations: invoices, payments, refunds, packages, revenue reports and CSV exports.",
  },
  PATIENT: {
    title: "Patient",
    badge: "badge-neutral",
    description: "Self-service access to own appointments, treatment plans, packages and bills.",
  },
};

export const PERMISSION_MATRIX: {
  group: string;
  items: { label: string; key: Permission }[];
}[] = [
  {
    group: "Overview & Scheduling",
    items: [
      { label: "Clinic dashboard", key: "dashboard.view" },
      { label: "Day planner & batch booking", key: "planner.use" },
      { label: "Therapist schedule grid", key: "schedule.view" },
      { label: "Waiting-room TV board", key: "tv.view" },
    ],
  },
  {
    group: "Patients & Front Desk",
    items: [
      { label: "View patients", key: "patients.view" },
      { label: "Register & edit patients", key: "patients.create" },
      { label: "Delete patients", key: "patients.delete" },
      { label: "Book & manage visits", key: "appointments.manage" },
      { label: "Delete past appointments", key: "appointments.delete" },
      { label: "Home visits (view)", key: "homeVisits.view" },
      { label: "Home visits (GPS check-in/out)", key: "homeVisits.run" },
    ],
  },
  {
    group: "Clinical Care",
    items: [
      { label: "View therapy sessions", key: "sessions.view" },
      { label: "Start / complete sessions", key: "sessions.run" },
      { label: "Consultations & assessments", key: "consultations.create" },
      { label: "Create / edit / complete plans", key: "plans.manage" },
      { label: "Patient pain & progress charts", key: "patients.progress" },
    ],
  },
  {
    group: "Team & HR",
    items: [
      { label: "Personal attendance check-in", key: "attendance.me" },
      { label: "Team attendance register & edits", key: "attendance.manage" },
      { label: "Apply for personal leave", key: "leave.me" },
      { label: "Approve leave & set allowances", key: "leave.manage" },
    ],
  },
  {
    group: "Finance & Reports",
    items: [
      { label: "View & collect billing", key: "billing.create" },
      { label: "Cancel / refund invoices", key: "billing.cancel" },
      { label: "Manage package catalogue", key: "packages.manage" },
      { label: "Revenue & finance analytics", key: "reports.view" },
      { label: "Clinic-wide & outcome analytics", key: "reports.admin" },
    ],
  },
  {
    group: "Administration",
    items: [
      { label: "View physiotherapists", key: "therapists.view" },
      { label: "Manage therapists & schedules", key: "therapists.manage" },
      { label: "Manage staff & app PINs", key: "staff.manage" },
      { label: "Clinic settings & data reset", key: "settings.manage" },
    ],
  },
];
