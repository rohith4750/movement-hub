import Ionicons from "@expo/vector-icons/Ionicons";
import { Redirect } from "expo-router";
import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from "react-native-reanimated";
import { Animated, pop, PressScale, useShake } from "@/components/motion";
import { Logo, Text } from "@/components/ui";
import { ApiError, api, messageOf } from "@/lib/api";
import { useAuth, type Session } from "@/lib/auth";
import { API_URL } from "@/lib/config";
import { colors, space } from "@/theme";

const PIN_LENGTH = 6;
const KEYS = [
  "1",
  "2",
  "3",
  "4",
  "5",
  "6",
  "7",
  "8",
  "9",
  "clear",
  "0",
  "del",
] as const;
type Key = (typeof KEYS)[number];
const ROWS: Key[][] = [
  KEYS.slice(0, 3),
  KEYS.slice(3, 6),
  KEYS.slice(6, 9),
  KEYS.slice(9, 12),
];
const CREAM = "#FAF7EE";

/**
 * Staff sign-in: 6-digit PIN only, submitted automatically on the 6th digit.
 * Fits every phone height: the header shrinks on short screens, keypad rows are 52–64 dp depending on the height, and
 * the PIN boxes sit centred in the space between header and keypad, so nothing is pushed off the bottom at 360 × 640.
 */
export default function Login() {
  const status = useAuth((s) => s.status);
  const signIn = useAuth((s) => s.signIn);
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const short = height < 720;
  const tall = height >= 800;
  // Keypad rows and PIN boxes grow a little on taller phones; the PIN area above takes what is left.
  const keyH = height < 680 ? 52 : height < 780 ? 58 : tall ? 68 : 64;
  const slotSize = tall ? { width: 46, height: 56 } : { width: 42, height: 50 };
  const slotsShake = useShake(error); // a wrong PIN shakes the boxes

  // Wake the server (and its database connection) while the PIN is being typed, so sign-in and
  // the first screen don't pay the "cold start" delay. Fire-and-forget: errors are ignored.
  useEffect(() => {
    fetch(`${API_URL}/health`).catch(() => {});
  }, []);

  if (status === "signedIn") return <Redirect href="/" />;

  const submit = async (code: string) => {
    setBusy(true);
    setError(null);
    try {
      const session = await api.post<Session>("/auth/pin/login", { pin: code });
      if (session.user.role === "PATIENT")
        throw new Error("This app is for Movement Hub staff.");
      await signIn(session);
    } catch (e) {
      const network = e instanceof ApiError && e.code === "NETWORK";
      // Show which server was tried, so "can't connect" problems are easy to diagnose.
      setError(
        network
          ? `${messageOf(e)}\nServer: ${API_URL.replace(/\/api\/v1$/, "")}`
          : messageOf(e) || "Sign-in failed. Please try again.",
      );
      setPin("");
    } finally {
      setBusy(false);
    }
  };

  const press = (key: Key) => {
    if (busy) return;
    if (key === "del") return setPin((p) => p.slice(0, -1));
    if (key === "clear") return setPin("");
    if (error) setError(null);
    const next = (pin + key).slice(0, PIN_LENGTH);
    setPin(next);
    if (next.length === PIN_LENGTH) void submit(next);
  };

  return (
    <View style={styles.screen}>
      {/* Navy header: logo and name, curving into the cream sign-in sheet. */}
      <View
        style={[
          styles.hero,
          {
            paddingTop: insets.top + (short ? space.md : space.xl),
            paddingBottom: short ? 40 : tall ? 60 : 52,
          },
        ]}
      >
        <View pointerEvents="none" style={styles.wave} />
        <View pointerEvents="none" style={styles.waveSmall} />
        <Animated.View entering={pop(0)} style={styles.logoRing}>
          <Logo size={short ? 60 : tall ? 92 : 78} />
        </Animated.View>
        <Text weight="bold" style={styles.brand}>
          Movement Hub
        </Text>
        <Text weight="semibold" style={styles.kicker}>
          STAFF SIGN IN
        </Text>
      </View>

      <View style={[styles.sheet, { paddingBottom: insets.bottom + space.md }]}>
        {/* PIN area: centred in the space above the keypad. */}
        <View style={styles.entry}>
          <Text weight="bold" style={styles.title}>
            Enter your PIN
          </Text>
          <Text style={styles.prompt}>Your personal 6-digit app PIN</Text>

          <Animated.View
            style={[styles.slots, slotsShake.style]}
            accessible
            accessibilityLabel={`${pin.length} of ${PIN_LENGTH} digits entered`}
          >
            {Array.from({ length: PIN_LENGTH }, (_, i) => (
              <PinSlot
                key={i}
                filled={i < pin.length}
                active={!busy && !error && i === pin.length}
                error={!!error}
                size={slotSize}
              />
            ))}
          </Animated.View>

          {/* Floats under the boxes (no layout space), so the title and boxes stay truly centred. */}
          <View
            style={[
              styles.message,
              { top: "50%", marginTop: (slotSize.height + 60) / 2 + 6 },
            ]}
          >
            {busy ? (
              <View style={styles.row}>
                <ActivityIndicator color={colors.gold600} size="small" />
                <Text weight="semibold" style={styles.busy}>
                  Signing in…
                </Text>
              </View>
            ) : error ? (
              <View style={[styles.row, styles.errorPill]}>
                <Ionicons name="alert-circle" size={16} color={colors.danger} />
                <Text
                  style={styles.error}
                  numberOfLines={3}
                  accessibilityLiveRegion="polite"
                >
                  {error}
                </Text>
              </View>
            ) : null}
          </View>
        </View>

        <View style={styles.pad}>
          {ROWS.map((row, r) => (
            <View key={r} style={[styles.padRow, { height: keyH }]}>
              {row.map((k) => (
                <KeyButton
                  key={k}
                  k={k}
                  onPress={() => press(k)}
                  disabled={busy}
                  showClear={pin.length > 0}
                />
              ))}
            </View>
          ))}
        </View>

        <View style={[styles.row, styles.help]}>
          <Ionicons name="lock-closed-outline" size={13} color={colors.muted} />
          <Text style={styles.helpText}>
            Forgot your PIN? Ask your admin to reset it.
          </Text>
        </View>
      </View>
    </View>
  );
}

/** One keypad key. "clear" only shows once something is typed; backspace is a plain icon key. */
function KeyButton({
  k,
  onPress,
  disabled,
  showClear,
}: {
  k: Key;
  onPress: () => void;
  disabled: boolean;
  showClear: boolean;
}) {
  if (k === "clear" && !showClear) return <View style={styles.keySlot} />;
  const digit = k !== "clear" && k !== "del";
  return (
    <View style={styles.keySlot}>
      <PressScale
        onPress={onPress}
        disabled={disabled}
        scaleTo={0.92}
        accessibilityRole="button"
        accessibilityLabel={
          k === "del" ? "Delete digit" : k === "clear" ? "Clear PIN" : k
        }
        style={[styles.key, !digit && styles.keyPlain]}
      >
        {k === "del" ? (
          <Ionicons name="backspace-outline" size={26} color={colors.navy700} />
        ) : k === "clear" ? (
          <Text weight="semibold" style={styles.keyClear}>
            Clear
          </Text>
        ) : (
          <Text weight="semibold" style={styles.keyText}>
            {k}
          </Text>
        )}
      </PressScale>
    </View>
  );
}

/** One PIN box: the next one to fill has a gold border; a filled one shows a navy dot that pops in. */
function PinSlot({
  filled,
  active,
  error,
  size,
}: {
  filled: boolean;
  active: boolean;
  error: boolean;
  size: { width: number; height: number };
}) {
  const on = useSharedValue(filled ? 1 : 0);
  useEffect(() => {
    on.value = withSpring(filled ? 1 : 0, {
      damping: 10,
      stiffness: 320,
      mass: 0.5,
      reduceMotion: ReduceMotion.System,
    });
  }, [filled, on]);
  const dot = useAnimatedStyle(() => ({
    opacity: on.value,
    transform: [{ scale: on.value }],
  }));
  return (
    <View
      style={[
        styles.slot,
        size,
        active && styles.slotActive,
        filled && styles.slotFilled,
        error && styles.slotError,
      ]}
    >
      <Animated.View
        style={[
          styles.slotDot,
          error && { backgroundColor: colors.danger },
          dot,
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.navy900 },
  row: { flexDirection: "row", alignItems: "center", gap: 6 },

  hero: { alignItems: "center", overflow: "hidden", gap: 4 },
  // Fine gold arcs across the header (the header clips the rest of each circle).
  wave: {
    position: "absolute",
    left: -170,
    bottom: -150,
    width: 420,
    height: 420,
    borderRadius: 210,
    borderWidth: 2,
    borderColor: "rgba(229,198,127,0.32)",
  },
  waveSmall: {
    position: "absolute",
    right: -200,
    top: -230,
    width: 420,
    height: 420,
    borderRadius: 210,
    borderWidth: 2,
    borderColor: "rgba(229,198,127,0.16)",
  },
  logoRing: {
    padding: 3,
    borderRadius: 60,
    borderWidth: 2,
    borderColor: "rgba(229,198,127,0.8)",
    marginBottom: 6,
  },
  brand: { color: colors.white, fontSize: 19, letterSpacing: 0.3 },
  kicker: { color: colors.gold300, fontSize: 11, letterSpacing: 2.2 },

  sheet: {
    flex: 1,
    marginTop: -26,
    backgroundColor: CREAM,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingTop: space.md,
    paddingHorizontal: space.lg,
    alignItems: "center",
  },
  entry: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    alignSelf: "stretch",
    minHeight: 150,
  },
  title: { color: colors.navy900, fontSize: 20, letterSpacing: -0.2 },
  prompt: { color: colors.muted, fontSize: 13, marginTop: 2 },

  slots: { flexDirection: "row", gap: 8, marginTop: space.lg },
  slot: {
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: colors.navy100,
    backgroundColor: colors.white,
    alignItems: "center",
    justifyContent: "center",
  },
  slotActive: { borderColor: colors.gold500, borderWidth: 2 },
  slotFilled: { borderColor: colors.navy500 },
  slotError: { borderColor: colors.danger, backgroundColor: colors.dangerBg },
  slotDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: colors.navy900,
  },

  message: {
    position: "absolute",
    left: 0,
    right: 0,
    height: 44,
    justifyContent: "center",
    alignItems: "center",
  },
  busy: { color: colors.navy700, fontSize: 13 },
  errorPill: {
    backgroundColor: colors.dangerBg,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
    maxWidth: "100%",
  },
  error: { color: colors.danger, fontSize: 12.5, flexShrink: 1 },

  // Keypad: fixed row height chosen from the screen height (keyH); the PIN area above takes the rest.
  pad: { alignSelf: "center", maxWidth: 340, width: "100%", gap: 10 },
  padRow: { flexDirection: "row", gap: 10 },
  keySlot: { flex: 1 },
  key: {
    flex: 1,
    borderRadius: 16,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.navy50,
    alignItems: "center",
    justifyContent: "center",
  },
  keyPlain: { backgroundColor: "transparent", borderWidth: 0 },
  keyText: { color: colors.navy900, fontSize: 25 },
  keyClear: { color: colors.navy600, fontSize: 14 },

  help: { marginTop: space.md },
  helpText: { color: colors.muted, fontSize: 12.5 },
});
