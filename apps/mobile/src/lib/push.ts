/**
 * Push notifications (Firebase Cloud Messaging, Android).
 * After sign-in the phone's FCM token is sent to the API, which pushes visit changes and package alerts to it.
 * Nothing here ever throws: a notification problem must not get in the way of using the app.
 */
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import { AndroidImportance } from "expo-notifications";
import { router, type Href } from "expo-router";
import { Platform } from "react-native";
import { api } from "./api";

/** Push exists only in the Android app (not the web preview). */
export const pushSupported = Platform.OS === "android";

// Show messages as a banner (with sound) even while the app is open.
if (pushSupported) {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
  });
}

let currentToken: string | null = null;

/** Ask for permission (Android 13+), create the channel, get the FCM token and give it to the API. */
export async function registerForPush(): Promise<void> {
  try {
    if (!pushSupported || !Device.isDevice) return;
    await Notifications.setNotificationChannelAsync("default", {
      name: "Visits and alerts",
      importance: AndroidImportance.HIGH,
      vibrationPattern: [0, 250, 250, 250],
    });
    let { status } = await Notifications.getPermissionsAsync();
    if (status !== "granted") status = (await Notifications.requestPermissionsAsync()).status;
    if (status !== "granted") return;
    const device = await Notifications.getDevicePushTokenAsync();
    const token = String(device.data);
    currentToken = token;
    await api.post("/notifications/devices", { token, platform: "android" });
  } catch (e) {
    // Missing google-services.json, no Play Services or no network: push is simply off for now.
    console.warn("[push] could not register:", e instanceof Error ? e.message : e);
  }
}

/** Stop alerts reaching this phone (called at sign-out, while the session is still valid). */
export async function unregisterPush(): Promise<void> {
  const token = currentToken;
  currentToken = null;
  if (!token) return;
  try {
    await api.post("/notifications/devices/remove", { token });
  } catch {
    /* the next person to sign in on this phone takes the token over anyway */
  }
}

/** Open the screen a notification points at (its `route`), e.g. "/appointment/<id>". */
export function openFromNotification(response: Notifications.NotificationResponse | null) {
  if (!response) return;
  const data: Record<string, unknown> = response.notification.request.content.data ?? {};
  const raw = data["route"];
  const route = typeof raw === "string" ? raw : "";
  if (route.startsWith("/")) router.push(route as Href);
}
