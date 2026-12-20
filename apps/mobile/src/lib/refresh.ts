import { useMutation, useQueryClient, type QueryClient, type QueryKey } from "@tanstack/react-query";
import { useEffect } from "react";
import { confirm as ask, DECLINED } from "./confirm";
import { onEdit } from "./form-activity";

/**
 * After a save, refresh exactly the data it can change — by GROUP, never by hand-picked keys.
 * Each group lists the query roots (first key part, see lib/query-keys.ts) that depend on it.
 * Only queries currently on screen refetch immediately; the rest are marked stale and refetch
 * when next shown, so this stays cheap.
 */
const GROUPS = {
  /** Booking, rescheduling, cancelling, status changes, walk-ins, the day planner. A booking drafts a bill, and a cancel removes it, so the bill lists refresh too. */
  appointments: ["appointments", "appointment", "planner", "calendar", "availability", "availability-summary", "sessions", "session", "home-visits", "patient", "patients", "plans", "plan", "patient-packages", "invoices", "invoice", "dashboard", "report", "reminders"],
  /** Registering or editing a patient. */
  patients: ["patients", "patient", "progress", "planner", "appointments", "appointment", "dashboard"],
  /** Consultations, treatment plans, therapy sessions, daily progress. */
  clinical: ["consultation", "plans", "plan", "progress-log", "progress", "patient", "patients", "sessions", "session", "appointment", "appointments", "planner", "patient-packages", "dashboard"],
  /** Invoices, payments, refunds. */
  billing: ["invoices", "invoice", "invoice-preview", "patient", "patient-packages", "dashboard", "report"],
  /** Package catalogue and patient packages. */
  packages: ["packages", "patient-packages", "patient", "invoices", "planner", "dashboard"],
  /** Physio schedules, slots, leave. */
  schedule: ["calendar", "availability", "availability-summary", "planner", "therapist", "therapists", "leaves", "appointments", "dashboard"],
  /** Staff accounts, PINs. */
  staff: ["users", "therapists", "therapist"],
  /** Leave requests, approvals, yearly allowances. Approved leave blocks slots and shows in attendance. */
  leave: ["leave", "leaves", "therapist", "therapists", "calendar", "availability", "availability-summary", "planner", "attendance", "dashboard"],
  /** Staff check-in / check-out and admin corrections. */
  attendance: ["attendance"],
  /** My notification switches. */
  preferences: ["notification-prefs"],
  /** Patient visit reminders sent (or undone) from the Reminders screen. */
  reminders: ["reminders"],
  /** Clinic settings (fees, hours). */
  settings: ["settings", "treatment-prices", "dashboard", "invoice-preview"],
} as const;

export type RefreshGroup = keyof typeof GROUPS;

export function refresh(qc: QueryClient, ...groups: RefreshGroup[]) {
  const roots = new Set<string>(groups.flatMap((g) => GROUPS[g]));
  return qc.invalidateQueries({ predicate: (q) => roots.has(String(q.queryKey[0])) });
}

/** Drop a cache entry that no longer exists (e.g. after a delete) so nothing refetches it. */
export function forget(qc: QueryClient, key: QueryKey) {
  qc.removeQueries({ queryKey: key, exact: true });
}

export function useRefresh() {
  const qc = useQueryClient();
  return (...groups: RefreshGroup[]) => refresh(qc, ...groups);
}

/**
 * useMutation with the app's conventions: on success it refreshes the given groups (in the
 * background, so navigation isn't delayed), then runs `onSuccess`. Errors stay on `.error`
 * for the screen's ErrorBox.
 */
type Snapshot = [QueryKey, unknown][];
/** Edit every cached query matching `filter` (e.g. { queryKey: qk.appointments.all() }) with `update`. */
export type OptimisticEdit = (filter: { queryKey: QueryKey }, update: (data: any) => unknown) => void;

/** What to ask before an action runs ("Register patient?"). */
export type ConfirmAsk = { title: string; message: string; ok?: string; destructive?: boolean };

export function useAction<TData = unknown, TVars = void>(
  fn: (vars: TVars) => Promise<TData>,
  opts: {
    refresh?: RefreshGroup[];
    onSuccess?: (data: TData, vars: TVars) => void;
    onError?: (e: Error, vars: TVars) => void;
    /**
     * Change the cached data straight away, before the server answers, so a tap shows its result instantly on a slow
     * connection. Return nothing; if the request fails, every query touched here is put back as it was.
     */
    optimistic?: (edit: OptimisticEdit, vars: TVars) => void;
    /**
     * Ask before running (the clinic's rule: every create and delete is a two-step action). Return null to skip
     * asking for this call. Tapping Cancel stops the action without an error.
     */
    confirm?: ConfirmAsk | ((vars: TVars) => ConfirmAsk | null);
  } = {},
) {
  const qc = useQueryClient();
  const m = useMutation<TData, Error, TVars, Snapshot>({
    mutationFn: async (vars) => {
      const c = typeof opts.confirm === "function" ? opts.confirm(vars) : opts.confirm;
      if (c && !(await ask(c.title, c.message, c.ok ?? "OK", c.destructive))) throw DECLINED;
      return fn(vars);
    },
    onMutate: opts.optimistic
      ? async (vars) => {
          const snapshot: Snapshot = [];
          const optimistic = opts.optimistic;
          if (optimistic) {
            const edit: OptimisticEdit = (filter, update) => {
              void qc.cancelQueries(filter);
              for (const [key, data] of qc.getQueriesData(filter)) {
                snapshot.push([key, data]);
                if (data !== undefined) qc.setQueryData(key, update(data));
              }
            };
            optimistic(edit, vars);
          }
          return snapshot;
        }
      : undefined,
    onSuccess: (data, vars) => {
      if (opts.refresh?.length) void refresh(qc, ...opts.refresh);
      opts.onSuccess?.(data, vars);
    },
    onError: (e, vars, snapshot) => {
      for (const [key, data] of snapshot ?? []) qc.setQueryData(key, data);
      if (e === DECLINED) return; // Cancelled on the confirmation: nothing was sent, nothing to show.
      if (opts.refresh?.length) void refresh(qc, ...opts.refresh);
      opts.onError?.(e, vars);
    },
  });
  // A cancelled confirmation leaves no error on screen.
  const declined = m.error === DECLINED;
  const resetMutation = m.reset;
  useEffect(() => {
    if (declined) resetMutation();
  }, [declined, resetMutation]);
  // While an error is showing, the first edit to any field on the screen clears it.
  const hasError = m.isError;
  const reset = m.reset;
  useEffect(() => (hasError ? onEdit(reset) : undefined), [hasError, reset]);
  return m;
}
