/**
 * The app's motion, in one place, so everything moves the same way:
 *  - PressScale: anything tappable springs down a little under the finger and back when released.
 *  - Reveal / enter(): content fades up as it arrives; lists cascade (each row a beat after the one above).
 *  - GrowBar: chart bars grow up from the baseline.
 *  - useShake: a short side-to-side shake for "that's wrong" (e.g. a wrong PIN).
 *
 * Rules that keep it feeling quick on small, older Android phones: short (≈200–320 ms), native-driven (Reanimated
 * runs it on the UI thread), the cascade is capped so a long list never waits, and every animation follows the
 * phone's "Remove animations" setting (ReduceMotion.System).
 */
import { useEffect, type ReactNode } from "react";
import { Pressable, type PressableProps, type StyleProp, type ViewStyle } from "react-native";
import Animated, {
  Easing,
  FadeIn,
  FadeInDown,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
  ZoomIn,
} from "react-native-reanimated";

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/** A soft, quick spring with almost no wobble: feels physical without looking bouncy. */
const PRESS_SPRING = { damping: 18, stiffness: 420, mass: 0.6, reduceMotion: ReduceMotion.System } as const;

/** Each step of a cascade starts this much after the previous one; steps past MAX_STEPS all start together. */
const STEP_MS = 45;
const MAX_STEPS = 8;

/** Fade-up entrance for the i-th item of a screen or list (i = 0 starts at once). */
export function enter(i = 0) {
  return FadeInDown.duration(300)
    .delay(Math.min(i, MAX_STEPS) * STEP_MS)
    .withInitialValues({ opacity: 0, transform: [{ translateY: 12 }] })
    .reduceMotion(ReduceMotion.System);
}

/** A small pop-in (icons, numbers, dots). */
export function pop(i = 0) {
  return ZoomIn.springify().damping(14).stiffness(220).delay(Math.min(i, MAX_STEPS) * STEP_MS).reduceMotion(ReduceMotion.System);
}

/** A plain fade, for things that should not move (overlays, swapped text). */
export const fade = FadeIn.duration(220).reduceMotion(ReduceMotion.System);

/**
 * Wraps a block so it fades up when it first appears; `index` places it in a cascade.
 * Drives opacity and a small slide directly (not a layout animation), so it never changes the block's size or
 * position in the layout: safe inside lists and cards, and identical on Android, iOS and web.
 */
export function Reveal({ children, index = 0, style }: { children: ReactNode; index?: number; style?: StyleProp<ViewStyle> }) {
  const shown = useSharedValue(0);
  useEffect(() => {
    shown.value = withDelay(Math.min(index, MAX_STEPS) * STEP_MS, withTiming(1, { duration: 300, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.System }));
  }, [shown, index]);
  const animated = useAnimatedStyle(() => ({ opacity: shown.value, transform: [{ translateY: (1 - shown.value) * 12 }] }));
  return <Animated.View style={[style, animated]}>{children}</Animated.View>;
}

type PressScaleProps = Omit<PressableProps, "style"> & {
  style?: StyleProp<ViewStyle>;
  /** How far it shrinks under the finger: 0.97 for big cards, 0.95 for small buttons. */
  scaleTo?: number;
  /** Also dims a little while pressed (useful on flat, borderless items). */
  dim?: boolean;
};

/** A Pressable that springs down while pressed. Use it in place of Pressable for buttons, tiles, rows and cards. */
export function PressScale({ children, style, scaleTo = 0.96, dim = false, disabled, onPressIn, onPressOut, ...rest }: PressScaleProps) {
  const pressed = useSharedValue(0);
  const animated = useAnimatedStyle(() => ({
    transform: [{ scale: 1 - (1 - scaleTo) * pressed.value }],
    opacity: dim ? 1 - 0.12 * pressed.value : 1,
  }));
  return (
    <AnimatedPressable
      {...rest}
      disabled={disabled}
      onPressIn={(e) => {
        pressed.value = withSpring(1, PRESS_SPRING);
        if (onPressIn) onPressIn(e);
      }}
      onPressOut={(e) => {
        pressed.value = withSpring(0, PRESS_SPRING);
        if (onPressOut) onPressOut(e);
      }}
      style={[style, animated]}
    >
      {children}
    </AnimatedPressable>
  );
}

/** A chart bar that grows up from the baseline when it appears. Give it the bar's own style (height, colour, width). */
export function GrowBar({ style, index = 0 }: { style: StyleProp<ViewStyle>; index?: number }) {
  const grow = useSharedValue(0);
  useEffect(() => {
    grow.value = withDelay(120 + Math.min(index, 12) * 40, withTiming(1, { duration: 520, reduceMotion: ReduceMotion.System }));
  }, [grow, index]);
  const animated = useAnimatedStyle(() => ({ transform: [{ scaleY: grow.value }], opacity: 0.4 + 0.6 * grow.value }));
  return <Animated.View style={[{ transformOrigin: "bottom" }, style, animated]} />;
}

/**
 * A side-to-side shake. Call `shake()` when something is wrong; put `style` on the view that should shake.
 * `trigger` re-runs it whenever the value changes to something truthy (e.g. an error message).
 */
export function useShake(trigger?: unknown) {
  const x = useSharedValue(0);
  const shake = () => {
    const t = (to: number) => withTiming(to, { duration: 55, reduceMotion: ReduceMotion.System });
    x.value = withSequence(t(-10), t(10), t(-7), t(7), t(-3), t(0));
  };
  useEffect(() => {
    if (trigger) shake();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trigger]);
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));
  return { style, shake };
}

export { Animated };
