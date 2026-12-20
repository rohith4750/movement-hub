// Import only the four weights the app uses (the package root would bundle all 18 font files).
import { PlusJakartaSans_400Regular } from "@expo-google-fonts/plus-jakarta-sans/400Regular";
import { PlusJakartaSans_500Medium } from "@expo-google-fonts/plus-jakarta-sans/500Medium";
import { PlusJakartaSans_600SemiBold } from "@expo-google-fonts/plus-jakarta-sans/600SemiBold";
import { PlusJakartaSans_700Bold } from "@expo-google-fonts/plus-jakarta-sans/700Bold";
import { useFonts } from "expo-font";
import { QueryClient, QueryClientProvider, focusManager, onlineManager } from "@tanstack/react-query";
import { Stack, useRouter, useSegments } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useEffect, useRef, useState } from "react";
import { AppState, Platform, type AppStateStatus } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { useAuth } from "@/lib/auth";
import { useListStore } from "@/lib/list-state";
import { usePlannerStore } from "@/lib/planner-store";
import { welcome } from "@/lib/welcome";
import { ApiError, warmUp } from "@/lib/api";
import { onReconnect } from "@/lib/connection";
import * as Notifications from "expo-notifications";
import { openFromNotification, pushSupported, registerForPush } from "@/lib/push";
import { colors } from "@/theme";
import { UpdateBanner } from "@/components/update-banner";
import { initSentry, withCrashReporting } from "@/lib/sentry";

SplashScreen.preventAutoHideAsync().catch(() => {});

// Refetch when the app comes back to the foreground (React Query's "window focus" for native).
function onAppStateChange(status: AppStateStatus) {
  if (Platform.OS !== "web") focusManager.setFocused(status === "active");
  // Back from the background: replace any dead connection now, so the first submit isn't the one that finds it.
  if (status === "active") void warmUp(true);
}
onlineManager.setOnline(true);

// Crash reporting: a no-op until a Sentry DSN is configured (see lib/sentry.ts).
initSentry();

const LOCK_AFTER_MS = 5 * 60_000; // ask for the PIN again after 5 minutes away

function RootLayout() {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30_000,
            // Screens already visited stay in memory for half an hour, so going back to one is instant on any connection
            // (it shows what it has and refreshes quietly behind it).
            gcTime: 30 * 60_000,
            // Don't hammer the server on auth/validation errors; a slow or flaky network gets two more tries, a little further apart.
            retry: (count, err) => count < 2 && !(err instanceof ApiError && err.status >= 400 && err.status < 500),
            retryDelay: (attempt) => Math.min(1_000 * 2 ** attempt, 6_000),
          },
        },
      }),
  );
  const [fontsLoaded, fontError] = useFonts({ PlusJakartaSans_400Regular, PlusJakartaSans_500Medium, PlusJakartaSans_600SemiBold, PlusJakartaSans_700Bold });
  const status = useAuth((s) => s.status);
  const hydrate = useAuth((s) => s.hydrate);
  const router = useRouter();
  const segments = useSegments();
  const hasNavigated = useRef(false);

  useEffect(() => {
    hydrate();
  }, [hydrate]);

  useEffect(() => {
    const sub = AppState.addEventListener("change", onAppStateChange);
    return () => sub.remove();
  }, []);

  // The internet came back after "No internet": reload what is on screen (anything that failed or is out of date),
  // so the person doesn't have to pull down or tap "Try again".
  useEffect(
    () =>
      onReconnect(() => {
        void queryClient.refetchQueries({ type: "active", predicate: (query) => query.state.status === "error" || query.isStale() });
      }),
    [queryClient],
  );

  // Lock the app (back to the PIN screen) after it has been in the background for a while.
  useEffect(() => {
    let backgroundedAt: number | null = null;
    const sub = AppState.addEventListener("change", (next) => {
      if (next === "background") backgroundedAt = Date.now();
      else if (next === "active" && backgroundedAt !== null) {
        const away = Date.now() - backgroundedAt;
        backgroundedAt = null;
        if (away > LOCK_AFTER_MS && useAuth.getState().status === "signedIn") useAuth.getState().signOut();
      }
    });
    return () => sub.remove();
  }, []);

  // Push notifications: give the API this phone's token once someone is signed in. A tap on a notification opens its
  // screen; if the app was locked (PIN screen) the tap waits until the person has signed in.
  const pendingTap = useRef<Notifications.NotificationResponse | null>(null);
  useEffect(() => {
    if (status !== "signedIn") return;
    void registerForPush();
    const waiting = pendingTap.current;
    if (waiting) {
      pendingTap.current = null;
      setTimeout(() => openFromNotification(waiting), 400); // after the sign-in redirect to the home tabs
    }
  }, [status]);
  useEffect(() => {
    if (!pushSupported) return;
    const handle = (response: Notifications.NotificationResponse) => {
      if (useAuth.getState().status === "signedIn") openFromNotification(response);
      else pendingTap.current = response;
    };
    const sub = Notifications.addNotificationResponseReceivedListener(handle);
    const launched = Notifications.getLastNotificationResponse(); // the app was opened by tapping a notification
    if (launched) handle(launched);
    return () => sub.remove();
  }, []);

  // Clear cached data and drafts when the user signs out so the next person never sees them.
  useEffect(() => {
    if (status === "signedOut") {
      queryClient.clear();
      usePlannerStore.setState({ days: {} });
      useListStore.setState({ lists: {} }); // the next person starts with clean searches and filters
    }
  }, [status, queryClient]);

  // Redirect to /login when signed out, regardless of which screen the user is on.
  // The very first time after the app opens, the welcome screen comes first, then the PIN screen.
  useEffect(() => {
    if (status === "loading") return;
    const inLogin = segments[0] === "login";
    const inWelcome = segments[0] === "welcome";
    if (status === "signedOut" && !inLogin && !inWelcome) {
      // Use replace so the back button doesn't go to a protected screen.
      router.replace(welcome.seen ? "/login" : "/welcome");
      hasNavigated.current = true;
    } else if (status === "signedIn" && (inLogin || inWelcome)) {
      router.replace("/");
      hasNavigated.current = true;
    }
  }, [status, segments, router]);

  const ready = (fontsLoaded || !!fontError) && status !== "loading";
  useEffect(() => {
    if (ready) SplashScreen.hideAsync().catch(() => {});
  }, [ready]);

  if (!ready) return null;

  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        {/* Every screen has a navy top band (light icons). The welcome picture covers the whole screen, so the status bar is hidden there. */}
        <StatusBar style="light" hidden={segments[0] === "welcome"} />
        {/* Every file in src/app is a route; they are registered automatically. */}
        {/* Pushed screens slide in from the right with the platform's smooth native transition (and swipe back on iOS). */}
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg }, animation: "ios_from_right", gestureEnabled: true }}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="welcome" options={{ animation: "fade" }} />
          <Stack.Screen name="login" options={{ animation: "fade" }} />
        </Stack>
        <UpdateBanner />
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}

export default withCrashReporting(RootLayout);
