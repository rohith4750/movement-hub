import { Alert, Platform } from "react-native";

/** Thrown when someone taps Cancel on an action's confirmation (useAction's `confirm`): never shown as an error. */
export const DECLINED = new Error("Cancelled");

/** Yes/No confirmation that works on iOS, Android and the web preview. */
export function confirm(title: string, message: string, confirmText = "OK", destructive = false): Promise<boolean> {
  if (Platform.OS === "web") {
    return Promise.resolve(typeof window !== "undefined" ? window.confirm(`${title}\n\n${message}`) : false);
  }
  return new Promise((resolve) => {
    Alert.alert(
      title,
      message,
      [
        { text: "Cancel", style: "cancel", onPress: () => resolve(false) },
        { text: confirmText, style: destructive ? "destructive" : "default", onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
}
