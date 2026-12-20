import Ionicons from "@expo/vector-icons/Ionicons";
import { StyleSheet, View } from "react-native";
import type { Appointment } from "@/lib/types";
import { placeColors, radius } from "@/theme";
import { Text } from "./ui";

export type VisitPlace = "hub" | "home";

/** Where a visit happens: at the patient's home (a home visit, or a first consultation held there) or at the hub. */
export function visitPlace(a: Pick<Appointment, "type" | "homeVisit">): VisitPlace {
  return a.type === "HOME_VISIT" || !!a.homeVisit ? "home" : "hub";
}

export const PLACE_TEXT: Record<VisitPlace, string> = { hub: "Hub", home: "Home" };
const ICON = { hub: "business", home: "home" } as const;

/** A small tag, "Hub" or "Home", so the physio sees at a glance where each visit is. */
export function PlaceTag({ place }: { place: VisitPlace }) {
  const c = placeColors[place];
  return (
    <View style={[styles.tag, { backgroundColor: c.bg }]} accessible accessibilityLabel={place === "home" ? "Home visit" : "At the hub"}>
      <Ionicons name={ICON[place]} size={12} color={c.fg} />
      <Text weight="bold" style={{ fontSize: 12, color: c.fg }}>{PLACE_TEXT[place]}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  tag: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 8, paddingVertical: 2, borderRadius: radius.pill },
});
