import * as Sentry from "@sentry/react-native";
import type { ComponentType } from "react";
import { useAuth } from "@/lib/auth";

/**
 * Crash reporting (Sentry). Off unless EXPO_PUBLIC_SENTRY_DSN is set at bundle time, and never in development, so the
 * key can be added later with an over-the-air update (the native part is already in the APK).
 *
 * Privacy: reports carry the staff member's id and role only (no name, email or phone), no console logs, no URL query
 * strings (list searches hold patient names), and no screenshots or screen recordings.
 */
const DSN = process.env.EXPO_PUBLIC_SENTRY_DSN ?? "";
export const sentryOn = DSN.length > 0 && !__DEV__;

/** "…/patients?search=Kiran" → "…/patients". */
const stripQuery = (url: unknown) => (typeof url === "string" ? url.split("?")[0] : url);

export function initSentry() {
  if (!sentryOn) return;
  Sentry.init({
    dsn: DSN,
    environment: "production",
    sendDefaultPii: false,
    // Crash and error reports only: no performance tracing, screenshots, view trees or screen recordings.
    tracesSampleRate: 0,
    attachScreenshot: false,
    attachViewHierarchy: false,
    // Screen changes as breadcrumbs ("/invoice/[id]": the route template, never the ids).
    integrations: [Sentry.expoRouterIntegration()],
    beforeBreadcrumb(crumb) {
      if (crumb.category === "console") return null; // logs can hold patient details
      if ((crumb.category === "fetch" || crumb.category === "xhr") && crumb.data) {
        crumb.data = { ...crumb.data, url: stripQuery(crumb.data.url) };
      }
      return crumb;
    },
    beforeSend(event) {
      if (event.request) event.request = { url: stripQuery(event.request.url) as string | undefined };
      if (event.user) event.user = { id: event.user.id };
      return event;
    },
  });

  // Tag reports with who was signed in (id and role only); cleared at sign-out.
  const tag = (user: { id: string; role: string } | null) => {
    Sentry.setUser(user ? { id: user.id } : null);
    Sentry.setTag("role", user ? user.role : "signed-out");
  };
  tag(useAuth.getState().user);
  useAuth.subscribe((state, prev) => {
    if (state.user !== prev.user) tag(state.user);
  });
}

/** Wraps the root layout so render crashes are reported (a no-op while Sentry is off). */
export function withCrashReporting(Root: ComponentType<Record<string, unknown>>): ComponentType<Record<string, unknown>> {
  return sentryOn ? Sentry.wrap(Root) : Root;
}

/** Send any queued reports before the app restarts itself (e.g. into a downloaded update). */
export async function flushCrashReports() {
  if (sentryOn) await Sentry.flush().catch(() => false);
}
