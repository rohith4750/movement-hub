/**
 * Clinical building blocks shared by the consultation, plan, session and home-visit screens: the treatment categories
 * offered when the clinic's price list is empty, and the 0–10 pain scale (VAS).
 */
import { Pressable, StyleSheet, View } from "react-native";
import { Field, Text } from "@/components/ui";
import { colors, radius } from "@/theme";

export const PLAN_CATEGORIES = ["Exercise Therapy", "Manual Therapy", "Myofascial Release", "Mobility", "Strength & Conditioning", "Electrotherapy", "Taping", "Dry Needling", "Hot/Cold Therapy", "Traction", "Education"];

export function PainScale({ label, value, onChange }: { label: string; value: number; onChange: (n: number) => void }) {
  return (
    <Field label={`${label}: ${value}/10`}>
      <View style={styles.scale}>
        {Array.from({ length: 11 }, (_, n) => {
          const on = n === value;
          const hue = n <= 3 ? colors.success : n <= 6 ? colors.warning : colors.danger;
          return (
            <Pressable key={n} onPress={() => onChange(n)} accessibilityRole="button" accessibilityLabel={`Pain ${n}`} accessibilityState={{ selected: on }} style={[styles.scaleBtn, on && { backgroundColor: hue, borderColor: hue }]}>
              <Text weight="semibold" style={{ fontSize: 13, color: on ? colors.white : colors.navy700 }}>{n}</Text>
            </Pressable>
          );
        })}
      </View>
    </Field>
  );
}

const styles = StyleSheet.create({
  scale: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  scaleBtn: { width: 34, height: 34, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.border, alignItems: "center", justifyContent: "center", backgroundColor: colors.white },
});
