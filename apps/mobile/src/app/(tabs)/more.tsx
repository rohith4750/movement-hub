import type Ionicons from "@expo/vector-icons/Ionicons";
import { router, type Href } from "expo-router";
import * as Updates from "expo-updates";
import type { ComponentProps } from "react";
import { Linking, View } from "react-native";
import { ListRow, SectionTitle } from "@/components/form";
import { BrandHeader, Muted, Screen } from "@/components/ui";
import { hasRole, useAuth, type Role } from "@/lib/auth";
import { CLINIC_INFO } from "@/lib/clinic-info";
import { dateTime, label } from "@/lib/format";
import { space } from "@/theme";

// Which app version and update this phone runs, so staff can check they're on the latest one.
const APP_VERSION = !Updates.isEnabled
  ? "Development build"
  : Updates.isEmbeddedLaunch || !Updates.createdAt
    ? `App ${Updates.runtimeVersion ?? ""} · no update installed yet`
    : `App ${Updates.runtimeVersion ?? ""} · update of ${dateTime(Updates.createdAt.toISOString())}`;

type Item = { href: Href; title: string; subtitle: string; icon: ComponentProps<typeof Ionicons>["name"]; roles: Role[] };
type Section = { title: string; items: Item[] };

const ITEMS = {
  addPatient: { href: "/patient/new", title: "Add patient", subtitle: "Register a new patient", icon: "person-add-outline", roles: ["ADMIN", "RECEPTIONIST"] },
  planner: { href: "/planner", title: "Day planner", subtitle: "Plan tomorrow's visits", icon: "clipboard-outline", roles: ["ADMIN", "RECEPTIONIST"] },
  reminders: { href: "/reminders", title: "Visit reminders", subtitle: "WhatsApp patients about their visits", icon: "logo-whatsapp", roles: ["ADMIN", "RECEPTIONIST"] },
  book: { href: "/book", title: "Book appointment", subtitle: "New visit for a patient", icon: "add-circle-outline", roles: ["ADMIN", "RECEPTIONIST"] },
  mySlots: { href: "/my-slots", title: "My slots", subtitle: "Add the times you're free, day by day", icon: "time-outline", roles: ["PHYSIOTHERAPIST"] },
  schedule: { href: "/schedule", title: "Schedule", subtitle: "Day grid and blocked slots", icon: "grid-outline", roles: ["ADMIN", "RECEPTIONIST", "PHYSIOTHERAPIST"] },
  homeVisits: { href: "/home-visits", title: "Home visits", subtitle: "Visits at home, GPS check-in", icon: "home-outline", roles: ["ADMIN", "RECEPTIONIST", "PHYSIOTHERAPIST"] },
  plans: { href: "/treatment-plans", title: "Treatment plans", subtitle: "Plans, progress and status", icon: "clipboard-outline", roles: ["ADMIN", "RECEPTIONIST", "PHYSIOTHERAPIST"] },
  allVisits: { href: "/appointments", title: "All appointments", subtitle: "Any day, every physio's visits", icon: "calendar-outline", roles: ["ADMIN", "RECEPTIONIST", "PHYSIOTHERAPIST"] },
  billing: { href: "/billing", title: "Billing", subtitle: "Invoices and payments", icon: "wallet-outline", roles: ["ADMIN", "RECEPTIONIST", "ACCOUNTANT"] },
  packages: { href: "/packages", title: "Packages", subtitle: "Catalogue and patient packages", icon: "pricetags-outline", roles: ["ADMIN", "RECEPTIONIST", "ACCOUNTANT"] },
  reports: { href: "/reports", title: "Reports", subtitle: "Revenue, visits and dues", icon: "bar-chart-outline", roles: ["ADMIN", "ACCOUNTANT"] },
  earnings: { href: "/earnings", title: "Physio earnings", subtitle: "Hub and home visits, home share, salary", icon: "cash-outline", roles: ["ADMIN", "ACCOUNTANT"] },
  myEarnings: { href: "/earnings", title: "My earnings", subtitle: "Hub and home visits, home share, salary", icon: "cash-outline", roles: ["PHYSIOTHERAPIST"] },
  therapists: { href: "/therapists", title: "Therapists", subtitle: "Physios, leave and app PINs", icon: "medkit-outline", roles: ["ADMIN", "RECEPTIONIST"] },
  leave: { href: "/leave", title: "Leave", subtitle: "Approve requests, set yearly days", icon: "airplane-outline", roles: ["ADMIN"] },
  myLeave: { href: "/my-leave", title: "My leave", subtitle: "Days left, apply for leave", icon: "airplane-outline", roles: ["PHYSIOTHERAPIST"] },
  attendance: { href: "/attendance", title: "Attendance", subtitle: "Who's in, late or absent", icon: "finger-print-outline", roles: ["ADMIN"] },
  staff: { href: "/staff", title: "Staff", subtitle: "Accounts, roles and PINs", icon: "people-circle-outline", roles: ["ADMIN"] },
  settings: { href: "/settings", title: "Settings", subtitle: "Fees, GST, slot length, hours", icon: "settings-outline", roles: ["SUPER_ADMIN"] },
} satisfies Record<string, Item>;

/** Everything that doesn't fit in the tab bar, grouped like the web sidebar and filtered by role. */
const SECTIONS: Section[] = [
  { title: "Front desk", items: [ITEMS.addPatient, ITEMS.planner, ITEMS.book, ITEMS.reminders, ITEMS.schedule, ITEMS.homeVisits] },
  { title: "Clinical", items: [ITEMS.plans] },
  { title: "Finance", items: [ITEMS.billing, ITEMS.packages, ITEMS.reports, ITEMS.earnings] },
  { title: "Administration", items: [ITEMS.attendance, ITEMS.leave, ITEMS.therapists, ITEMS.staff, ITEMS.settings] },
];

/**
 * Physiotherapists: their own work comes first, then the front-desk jobs they also do. Today's patients are on the
 * My day tab and patient search is the Patients tab, so this menu is only for the less frequent jobs.
 */
const THERAPIST_SECTIONS: Section[] = [
  { title: "My work", items: [ITEMS.mySlots, ITEMS.plans, ITEMS.myEarnings, ITEMS.myLeave, ITEMS.homeVisits, ITEMS.schedule, ITEMS.allVisits] },
  { title: "Front desk", items: [ITEMS.book, ITEMS.addPatient, ITEMS.planner, ITEMS.reminders] },
  { title: "Billing", items: [ITEMS.billing, ITEMS.packages] },
  { title: "Clinic", items: [ITEMS.reports, ITEMS.therapists] },
];

export default function More() {
  const user = useAuth((s) => s.user);
  const base = user?.role === "PHYSIOTHERAPIST" ? THERAPIST_SECTIONS : SECTIONS;
  const sections = base.map((s) => ({ ...s, items: s.items.filter((i) => hasRole(user, ...i.roles)) })).filter((s) => s.items.length);
  // An MH Admin (founder) who also treats patients adds their own free time too.
  if (user && user.role === "SUPER_ADMIN" && user.therapistId) sections.unshift({ title: "My work", items: [ITEMS.mySlots] });

  return (
    <Screen>
      <BrandHeader title="More" subtitle={`${user?.name ?? ""} · ${label(user?.role)}`} />
      {sections.map((s) => (
        <View key={s.title} style={{ gap: space.sm }}>
          <SectionTitle>{s.title}</SectionTitle>
          {s.items.map((i) => (
            <ListRow key={i.title} icon={i.icon} title={i.title} subtitle={i.subtitle} onPress={() => router.push(i.href)} />
          ))}
        </View>
      ))}
      <View style={{ gap: space.sm }}>
        <SectionTitle>Account</SectionTitle>
        {user && user.role !== "SUPER_ADMIN" ? <ListRow icon="calendar-number-outline" title="My attendance" subtitle="Check-ins, late days and hours this month" onPress={() => router.push("/attendance-history")} /> : null}
        <ListRow icon="person-circle-outline" title="My account" subtitle="Profile, change PIN, sign out" onPress={() => router.push("/me")} />
      </View>
      <View style={{ gap: space.sm }}>
        <SectionTitle>Clinic Info</SectionTitle>
        <ListRow
          icon="call-outline"
          title={CLINIC_INFO.phone}
          subtitle={`${CLINIC_INFO.opensLabel} · Call for appointments`}
          onPress={() => Linking.openURL(`tel:${CLINIC_INFO.phoneRaw}`).catch(() => {})}
        />
        <ListRow
          icon="location-outline"
          title="Puppalguda, Hyderabad 500089"
          subtitle={CLINIC_INFO.address}
          onPress={() => Linking.openURL(CLINIC_INFO.googleUrl).catch(() => {})}
        />
        <ListRow
          icon="star-outline"
          title={`${CLINIC_INFO.googleRating.toFixed(1)} ★ · ${CLINIC_INFO.googleReviewCount} Google Reviews`}
          subtitle={CLINIC_INFO.services.join(" · ")}
          onPress={() => Linking.openURL(CLINIC_INFO.googleUrl).catch(() => {})}
        />
      </View>
      <Muted style={{ textAlign: "center", fontSize: 12 }}>
        {CLINIC_INFO.name} · {CLINIC_INFO.tagline}
      </Muted>
      <Muted style={{ textAlign: "center", fontSize: 11 }}>{APP_VERSION}</Muted>
    </Screen>
  );
}
