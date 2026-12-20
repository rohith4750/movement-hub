import Ionicons from "@expo/vector-icons/Ionicons";
import { useQuery } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";
import { SectionTitle } from "@/components/form";
import { Badge, Card, Empty, ErrorBox, Loading, Muted, Row, Screen, Text, TopBar } from "@/components/ui";
import { api } from "@/lib/api";
import { dateTime, fullName, label } from "@/lib/format";
import { usePatient } from "@/lib/queries";
import { qk } from "@/lib/query-keys";
import { colors, space } from "@/theme";

interface Visit {
  id: string;
  startAt: string;
  type: string;
  status: string;
  therapist: { user: { name: string } };
}

const ACTIVE = ["SCHEDULED", "CONFIRMED", "CHECKED_IN", "IN_PROGRESS"];

/** Every visit of one patient: what's coming (soonest first), then what happened (newest first). From the patient file. */
export default function PatientVisits() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const patient = usePatient(id);
  const q = useQuery({ queryKey: qk.patientVisits(id), queryFn: () => api.get<Visit[]>(`/patients/${id}/appointments`), enabled: !!id });
  const all = q.data ?? [];
  const upcoming = all.filter((v) => ACTIVE.includes(v.status)).sort((a, b) => a.startAt.localeCompare(b.startAt));
  const past = all.filter((v) => !ACTIVE.includes(v.status));
  const back = () => (router.canGoBack() ? router.back() : router.replace({ pathname: "/patient/[id]", params: { id } }));

  return (
    <Screen edges={["top", "bottom"]} refreshing={q.isRefetching} onRefresh={() => q.refetch()}>
      <TopBar title="Visits" onBack={back} />
      {patient.data ? <Text weight="bold" style={{ fontSize: 18 }} numberOfLines={2}>{fullName(patient.data)}</Text> : null}
      {q.isLoading ? (
        <Loading />
      ) : q.error && !q.data ? (
        <ErrorBox error={q.error} onRetry={() => q.refetch()} />
      ) : !all.length ? (
        <Empty icon="calendar-outline" title="No visits yet" message="Book an appointment from the patient file." />
      ) : (
        <>
          <SectionTitle>Upcoming · {upcoming.length}</SectionTitle>
          {upcoming.length ? <VisitList visits={upcoming} /> : <Muted>Nothing booked.</Muted>}
          <SectionTitle>Past · {past.length}</SectionTitle>
          {past.length ? <VisitList visits={past} /> : <Muted>No past visits.</Muted>}
        </>
      )}
    </Screen>
  );
}

function VisitList({ visits }: { visits: Visit[] }) {
  return (
    <Card style={{ gap: 0, paddingVertical: 4 }}>
      {visits.map((v, i) => (
        <Pressable key={v.id} onPress={() => router.push({ pathname: "/appointment/[id]", params: { id: v.id } })} accessibilityRole="button">
          <Row gap={space.sm} style={[styles.row, i === visits.length - 1 ? null : styles.line]}>
            <Ionicons name={v.type === "HOME_VISIT" ? "home-outline" : "business-outline"} size={18} color={colors.navy600} />
            <View style={{ flex: 1, gap: 1 }}>
              <Text weight="semibold" numberOfLines={1} style={{ fontSize: 13 }}>{dateTime(v.startAt)}</Text>
              <Muted numberOfLines={1} style={{ fontSize: 12 }}>{label(v.type)} · {v.therapist.user.name}</Muted>
            </View>
            <Badge status={v.status} />
          </Row>
        </Pressable>
      ))}
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { paddingVertical: 10, alignItems: "center" },
  line: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.divider },
});
