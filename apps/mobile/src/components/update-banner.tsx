import Ionicons from "@expo/vector-icons/Ionicons";
import * as Updates from "expo-updates";
import { useEffect, useRef, useState } from "react";
import { AppState, Platform, Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { flushCrashReports } from "@/lib/sentry";
import { colors, radius, space } from "@/theme";
import { Text } from "./ui";

/** Over-the-air updates only run in a release APK (not in Expo Go, dev builds or the web preview). */
const otaOn = Platform.OS !== "web" && Updates.isEnabled;
/** When the app comes back to the front, look for a new version at most this often. */
const RECHECK_MS = 30 * 60_000;

/**
 * Over-the-air updates (EAS Update, channel "production"). The app checks on launch (app.json `checkAutomatically`) and
 * again when it returns to the front, downloading in the background. Once a new version is downloaded, this banner
 * offers to restart into it; otherwise it is used the next time the app is opened from scratch.
 */
export function UpdateBanner() {
  if (!otaOn) return null;
  return <UpdateBannerInner />;
}

function UpdateBannerInner() {
  const insets = useSafeAreaInsets();
  const { isUpdatePending } = Updates.useUpdates();
  const [hidden, setHidden] = useState(false);
  // Launch already checked (app.json checkAutomatically), so the first foreground check waits RECHECK_MS from here.
  const lastCheck = useRef(0);

  useEffect(() => {
    lastCheck.current = Date.now();
    const sub = AppState.addEventListener("change", (s) => {
      if (s !== "active" || Date.now() - lastCheck.current < RECHECK_MS) return;
      lastCheck.current = Date.now();
      Updates.checkForUpdateAsync()
        .then((r) => (r.isAvailable ? Updates.fetchUpdateAsync() : null))
        .catch(() => {}); // offline or server busy: try again next time
    });
    return () => sub.remove();
  }, []);

  if (!isUpdatePending || hidden) return null;
  return (
    <View style={[styles.wrap, { top: insets.top + space.sm }]} pointerEvents="box-none">
      <View style={styles.banner}>
        <Ionicons name="cloud-download-outline" size={18} color={colors.gold300} />
        <Text weight="semibold" style={styles.text} numberOfLines={1}>New version ready</Text>
        <Pressable onPress={() => setHidden(true)} hitSlop={8} accessibilityRole="button">
          <Text style={styles.later}>Later</Text>
        </Pressable>
        <Pressable onPress={() => flushCrashReports().then(() => Updates.reloadAsync()).catch(() => {})} style={styles.button} accessibilityRole="button">
          <Text weight="bold" style={styles.buttonText}>Restart</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: "absolute", left: space.md, right: space.md, zIndex: 100 },
  banner: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    backgroundColor: colors.navy900,
    borderRadius: radius.md,
    paddingVertical: space.sm,
    paddingHorizontal: space.md,
    elevation: 6,
    shadowColor: "#000",
    shadowOpacity: 0.2,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
  },
  text: { flex: 1, color: "#fff", fontSize: 13 },
  later: { color: "rgba(255,255,255,0.7)", fontSize: 13 },
  button: { backgroundColor: colors.gold500, borderRadius: radius.sm, paddingVertical: 6, paddingHorizontal: 12 },
  buttonText: { color: colors.navy900, fontSize: 13 },
});
