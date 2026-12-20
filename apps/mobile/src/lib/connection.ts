import { AppState } from "react-native";
import { create } from "zustand";
import { API_URL } from "./config";

/**
 * How the connection feels right now, for the thin notice under the header (see ConnectionStrip in components/ui.tsx):
 * - "slow": a request has been waiting longer than SLOW_MS (a weak signal, not an error: the app keeps waiting);
 * - "offline": the last request could not reach the server at all;
 * - "ok": everything normal, nothing is shown.
 * This is UI state only (no server data), so it lives in a tiny store next to the request code that feeds it.
 */
export type ConnectionState = "ok" | "slow" | "offline";

export const useConnection = create<{ state: ConnectionState }>(() => ({ state: "ok" }));

const SLOW_MS = 5_000;
let slowRequests = 0;
let offline = false;

const publish = () => useConnection.setState({ state: offline ? "offline" : slowRequests > 0 ? "slow" : "ok" });

/**
 * Back online: called once when the connection returns after "No internet", so the app reloads what failed
 * without the person pulling down or tapping "Try again" (the root layout refetches the screens on show).
 */
const reconnectListeners = new Set<() => void>();
export function onReconnect(fn: () => void) {
  reconnectListeners.add(fn);
  return () => void reconnectListeners.delete(fn);
}

function setOffline(next: boolean) {
  if (offline === next) return;
  offline = next;
  publish();
  if (offline) startProbing();
  else for (const fn of reconnectListeners) fn();
}

/**
 * While offline, ask the server's tiny /health endpoint every few seconds whether it can be reached again.
 * Skipped while the app is in the background (no point using data or battery then).
 */
const PROBE_EVERY_MS = 4_000;
let probing = false;
function startProbing() {
  if (probing) return;
  probing = true;
  void (async () => {
    while (offline) {
      await new Promise((r) => setTimeout(r, PROBE_EVERY_MS));
      if (!offline) break;
      if (AppState.currentState !== "active") continue;
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 8_000);
      try {
        await fetch(`${API_URL}/health`, { method: "GET", signal: ctrl.signal });
        setOffline(false); // any answer means the server is reachable again
      } catch {
        // still offline: try again shortly
      } finally {
        clearTimeout(timer);
      }
    }
    probing = false;
  })();
}

type Outcome = "answered" | "dropped" | "timeout";

/** Called by api.ts around every request: marks the connection slow if no answer comes within SLOW_MS. */
export function trackRequest() {
  let slow = false;
  const timer = setTimeout(() => {
    slow = true;
    slowRequests += 1;
    publish();
  }, SLOW_MS);
  return {
    done(outcome: Outcome) {
      clearTimeout(timer);
      if (slow) slowRequests -= 1;
      if (outcome === "answered") setOffline(false); // any answer from the server, even an error one, means we are connected
      else if (outcome === "dropped") setOffline(true);
      publish();
    },
  };
}
