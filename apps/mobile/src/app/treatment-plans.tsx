import Ionicons from "@expo/vector-icons/Ionicons";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { goBack, RequireRole } from "@/components/form";
import { Badge, Button, Card, Chips, Empty, ErrorBox, Input, LoadMore, Loading, Muted, Row, Screen, Text, TopBar } from "@/components/ui";
import { useHasRole } from "@/lib/auth";
import { fullName, shortDate } from "@/lib/format";
import { useListValue } from "@/lib/list-state";
import { usePagedList } from "@/lib/paged";
import { qk } from "@/lib/query-keys";
import { colors, radius, space } from "@/theme";

type Status = "ACTIVE" | "DRAFT" | "COMPLETED" | "CANCELLED" | "all";

interface PlanRow {
  id: string;
  planNo: string;
  title: string;
  status: string;
  prescribedSessions: number;
  frequencyPerWeek: number;
  createdAt: string;
  patient: { id: string; patientCode: string; firstName: string; lastName: string | null };
  therapist: { id: string; user: { name: string } };
}

export default function TreatmentPlans() {
  return (
    <RequireRole roles={["ADMIN", "RECEPTIONIST", "PHYSIOTHERAPIST"]} title="Treatment plans">
      <PlansList />
    </RequireRole>
  );
}

function PlansList() {
  const canCreate = useHasRole("PHYSIOTHERAPIST", "ADMIN");
  // Remembered while signed in, so opening a plan and coming back shows the same list.
  const [status, setStatus] = useListValue<Status>("plans", "status", "ACTIVE");
  const [search, setSearch] = useListValue<string>("plans", "search", "");
  const [debounced, setDebounced] = useState(search.trim());
  useEffect(() => {
    const t = setTimeout(() => setDebounced(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  const q = usePagedList<PlanRow>(qk.plans.paged({ status, search: debounced }), "/treatment-plans", { status: status === "all" ? undefined : status, search: debounced || undefined });
  const rows = q.items;

  return (
    <Screen
      edges={["top", "bottom"]}
      refreshing={q.isRefetching && !q.isFetchingNextPage}
      onRefresh={() => q.refetch()}
      onEndReached={q.loadMore}
      footer={canCreate ? <Button title="New plan" variant="gold" icon="add-circle-outline" onPress={() => router.push("/plan/new")} /> : undefined}
    >
      <TopBar title="Treatment plans" onBack={() => goBack("/more")} />
      <Muted style={{ fontSize: 12 }}>Plans are written during a consultation, or from a patient&apos;s profile.</Muted>

      <Row style={styles.search}>
        <Ionicons name="search" size={18} color={colors.muted} />
        <Input value={search} onChangeText={setSearch} placeholder="Plan title or plan no." autoCorrect={false} style={{ flex: 1, borderWidth: 0, paddingHorizontal: 0 }} />
        {search ? (
          <Pressable onPress={() => setSearch("")} hitSlop={8} accessibilityLabel="Clear search">
            <Ionicons name="close-circle" size={18} color={colors.muted} />
          </Pressable>
        ) : null}
      </Row>

      <Chips<Status>
        value={status}
        onChange={setStatus}
        options={[
          { value: "ACTIVE", label: "Active" },
          { value: "DRAFT", label: "Draft" },
          { value: "COMPLETED", label: "Completed" },
          { value: "CANCELLED", label: "Cancelled" },
          { value: "all", label: "All" },
        ]}
      />

      {q.isLoading ? (
        <Loading />
      ) : q.error ? (
        <ErrorBox error={q.error} onRetry={() => q.refetch()} />
      ) : rows.length === 0 ? (
        <Empty icon="clipboard-outline" title="No plans" message={debounced ? "Try a different search." : undefined} />
      ) : (
        <View style={[{ gap: space.sm }, q.stale && { opacity: 0.6 }]}>
          {rows.map((p) => (
            <Pressable key={p.id} onPress={() => router.push({ pathname: "/plan/[id]", params: { id: p.id } })} accessibilityRole="button" accessibilityLabel={`${p.title}, ${fullName(p.patient)}`}>
              <Card>
                <Row style={{ justifyContent: "space-between" }}>
                  <Text weight="bold" style={{ flex: 1, fontSize: 15 }} numberOfLines={2}>{p.title}</Text>
                  <Badge status={p.status} />
                </Row>
                <Text weight="semibold" style={{ fontSize: 13 }}>{fullName(p.patient)} · {p.patient.patientCode}</Text>
                <Row style={{ justifyContent: "space-between" }}>
                  <Muted style={{ fontSize: 12, flex: 1 }} numberOfLines={2}>
                    {p.therapist.user.name} · {p.prescribedSessions} sessions · {p.frequencyPerWeek}×/wk · {shortDate(p.createdAt)}
                  </Muted>
                  <Ionicons name="chevron-forward" size={16} color={colors.muted} />
                </Row>
              </Card>
            </Pressable>
          ))}
          <LoadMore shown={rows.length} total={q.total} hasMore={!!q.hasNextPage} loading={q.isFetchingNextPage} onPress={q.loadMore} />
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  search: { backgroundColor: colors.white, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, paddingHorizontal: space.md },
});
