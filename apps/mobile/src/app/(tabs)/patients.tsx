import Ionicons from "@expo/vector-icons/Ionicons";
import { useQueryClient } from "@tanstack/react-query";
import { CategoryBadge, VisitLine } from "@/components/patient-visits";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { PressScale, Reveal } from "@/components/motion";
import { Avatar, BrandHeader, Button, Card, Chips, Empty, ErrorBox, Input, LoadMore, Muted, Row, Screen, SkeletonCards, Text } from "@/components/ui";
import { useAuth, useHasRole } from "@/lib/auth";
import { ageFrom, fullName, label } from "@/lib/format";
import { useListValue } from "@/lib/list-state";
import { usePagedList } from "@/lib/paged";
import { patientListKey, patientListParams, patientOptions } from "@/lib/queries";
import type { PatientListItem } from "@/lib/types";
import { colors, compact, radius, space } from "@/theme";

/** Search patients by name, phone or patient code. */
export default function Patients() {
  const canAdd = useHasRole("ADMIN", "RECEPTIONIST"); // Super Admin + physiotherapists (who run the front desk)
  const isPhysio = useAuth((s) => s.user?.role === "PHYSIOTHERAPIST");
  // Remembered while signed in, so opening a patient and coming back shows the same list.
  const [scope, setScope] = useListValue<"mine" | "all">("patients", "scope", "mine");
  const [search, setSearch] = useListValue<string>("patients", "search", "");
  const [debounced, setDebounced] = useState(search.trim());
  useEffect(() => {
    const t = setTimeout(() => setDebounced(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);
  // A name that is typed in is searched among ALL patients: looking for someone must never come back empty
  // just because "My patients" was selected.
  const searching = debounced.length > 0;
  const mine = isPhysio && scope === "mine" && !searching;

  // Page by page as the list scrolls; the old rows stay on screen while a new search loads.
  const q = usePagedList<PatientListItem>(patientListKey(debounced, mine), "/patients", patientListParams(debounced, mine));
  const qc = useQueryClient();

  return (
    <Screen
      refreshing={q.isRefetching && !q.isFetchingNextPage}
      onRefresh={() => q.refetch()}
      onEndReached={q.loadMore}
      footer={canAdd ? <Button title="Add patient" variant="gold" icon="person-add-outline" onPress={() => router.push("/patient/new")} /> : undefined}
    >
      <BrandHeader title="Patients" subtitle={q.meta ? `${q.total} ${searching ? "found" : "registered"}` : "Search by name, phone or code"} />
      <Row style={styles.search}>
        <Ionicons name="search" size={20} color={colors.gold700} />
        <Input value={search} onChangeText={setSearch} placeholder="Type a name or phone number" autoCorrect={false} style={{ flex: 1, borderWidth: 0, paddingHorizontal: 0, backgroundColor: "transparent" }} returnKeyType="search" />
        {search ? (
          <Pressable onPress={() => setSearch("")} hitSlop={8} accessibilityLabel="Clear search">
            <Ionicons name="close-circle" size={18} color={colors.muted} />
          </Pressable>
        ) : null}
      </Row>
      {isPhysio ? (
        searching ? (
          <Muted style={{ fontSize: 12 }}>Searching all patients</Muted>
        ) : (
          <Chips<"mine" | "all"> value={scope} onChange={setScope} options={[{ value: "mine", label: "My patients" }, { value: "all", label: "All patients" }]} />
        )
      ) : null}

      {q.isLoading ? (
        <SkeletonCards />
      ) : q.error && !q.data ? (
        <ErrorBox error={q.error} onRetry={() => q.refetch()} />
      ) : !q.items.length ? (
        <Empty
          icon="people-outline"
          title="No patients found"
          message={searching ? "Try a different name or number." : mine ? "No regular patients yet — switch to All patients, or set yourself as their regular physio." : undefined}
          action={canAdd ? <Button title="Add a new patient" variant="ghost" small icon="person-add-outline" onPress={() => router.push("/patient/new")} /> : undefined}
        />
      ) : (
        <>
        <Card style={[styles.list, q.stale && { opacity: 0.6 }]}>
          {q.items.map((p, i) => (
            <Reveal key={p.id} index={Math.min(i, 10)}>
            <PressScale
              // Start loading the file as the finger goes down, so it is usually there by the time the screen opens.
              onPressIn={() => void qc.prefetchQuery(patientOptions(p.id))}
              onPress={() => router.push({ pathname: "/patient/[id]", params: { id: p.id } })}
              scaleTo={0.98}
              dim
              accessibilityRole="button"
              style={[styles.row, i > 0 && styles.rowDivider]}
            >
              <Avatar name={fullName(p)} size={compact ? 40 : 46} />
              <View style={{ flex: 1, gap: 2 }}>
                <Row style={{ justifyContent: "space-between" }}>
                  <Text weight="bold" style={{ fontSize: 12, color: colors.navy700 }}>{p.patientCode}</Text>
                  <CategoryBadge visits={p.visits} />
                </Row>
                <Text weight="semibold" style={{ fontSize: 15 }} numberOfLines={2}>{fullName(p)}</Text>
                <Muted style={{ fontSize: 12 }} numberOfLines={2}>{p.phone} · {p.patientType === "HOME" ? "Home" : "Hub"} · {label(p.gender)}{ageFrom(p.dateOfBirth) !== null ? ` · ${ageFrom(p.dateOfBirth)} yrs` : ""}</Muted>
                <VisitLine visits={p.visits} />
                {p.primaryTherapist && !mine ? <Muted style={{ fontSize: 12 }} numberOfLines={1}>Physio: {p.primaryTherapist.user.name}</Muted> : null}
                {p.treatmentPlans?.[0] ? <Muted style={{ fontSize: 12, color: colors.gold700 }} numberOfLines={1}>{p.treatmentPlans[0].title}</Muted> : null}
              </View>
              <Ionicons name="chevron-forward" size={16} color={colors.muted} />
            </PressScale>
            </Reveal>
          ))}
        </Card>
        <LoadMore shown={q.items.length} total={q.total} hasMore={!!q.hasNextPage} loading={q.isFetchingNextPage} onPress={q.loadMore} />
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  search: { backgroundColor: colors.navy50, borderRadius: radius.md, paddingHorizontal: space.md },
  list: { paddingVertical: space.xs, paddingHorizontal: space.md, gap: 0 },
  row: { flexDirection: "row", alignItems: "center", gap: space.md, paddingVertical: 12 },
  rowDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.divider },
});
