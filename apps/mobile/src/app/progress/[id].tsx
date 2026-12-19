import { useQuery } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { DailyProgressCard } from "@/components/daily-progress";
import { ListRow } from "@/components/form";
import { PainProgressCard, TrendCard, usePainProgress } from "@/components/patient-sheets";
import { Button, Card, ErrorBox, H2, Loading, Muted, Screen, Text, TopBar } from "@/components/ui";
import { api } from "@/lib/api";
import { hasRole, useAuth } from "@/lib/auth";
import { fullName } from "@/lib/format";
import { usePatient } from "@/lib/queries";
import { qk } from "@/lib/query-keys";

type PlanItems = { id: string; title: string; items: { id: string; name: string; category: string; days?: number | null }[] };

/**
 * One place for a patient's progress, in the order a physio needs it:
 *   1. Is the patient getting better? (Improving / Same / Worse, pain start -> now)
 *   2. Record today's progress, and the day-by-day list (newest first)
 *   3. The pain charts, and a link to the treatment plan
 * Opened from the patient file ("Progress") and from the treatment plan.
 */
export default function ProgressScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const user = useAuth((s) => s.user);
  const patient = usePatient(id);
  const progress = usePainProgress(id);

  // The plan being tracked: the active one, else the newest plan the patient has.
  const plans = patient.data ? patient.data.treatmentPlans : [];
  const newest = plans.reduce<(typeof plans)[number] | null>((best, t) => (best === null || t.createdAt > best.createdAt ? t : best), null);
  const activeId = progress.data && progress.data.activePlan ? progress.data.activePlan.id : null;
  const planId = activeId ?? (newest ? newest.id : null);
  const plan = useQuery({ queryKey: qk.plan(planId ?? ""), queryFn: () => api.get<PlanItems>(`/treatment-plans/${planId}`), enabled: !!planId });

  const canManage = hasRole(user, "PHYSIOTHERAPIST", "ADMIN");
  const name = patient.data ? fullName(patient.data) : "";
  const loading = patient.isLoading || progress.isLoading;
  const therapies = plan.data ? plan.data.items.map((i) => ({ id: i.id, name: i.name, category: i.category, days: i.days ?? null })) : [];

  const back = () => (router.canGoBack() ? router.back() : router.replace({ pathname: "/patient/[id]", params: { id } }));

  return (
    <Screen edges={["top", "bottom"]} refreshing={patient.isRefetching || progress.isRefetching} onRefresh={() => { void patient.refetch(); void progress.refetch(); }}>
      <TopBar title="Progress" onBack={back} />
      {loading ? (
        <Loading />
      ) : patient.error ? (
        <ErrorBox error={patient.error} onRetry={() => patient.refetch()} />
      ) : (
        <>
          {name ? <Text weight="bold" style={{ fontSize: 18 }} numberOfLines={2}>{name}</Text> : null}

          {/* 1. Is the patient getting better? */}
          <TrendCard patientId={id} />

          {/* 2. Record today, and the day-by-day list */}
          {planId ? (
            <DailyProgressCard planId={planId} canRecord={canManage} therapies={therapies} />
          ) : (
            <Card>
              <H2>No treatment plan yet</H2>
              <Muted>Progress is recorded against a treatment plan.</Muted>
              {canManage ? <Button title="Create treatment plan" icon="clipboard-outline" onPress={() => router.push({ pathname: "/plan/new", params: { patientId: id } })} /> : null}
            </Card>
          )}

          {/* 3. Charts, and the plan itself */}
          <PainProgressCard patientId={id} />
          {planId ? (
            <ListRow icon="clipboard-outline" title="Treatment plan" subtitle={plan.data ? plan.data.title : "Sessions, therapies, discharge"} onPress={() => router.push({ pathname: "/plan/[id]", params: { id: planId } })} />
          ) : null}
        </>
      )}
    </Screen>
  );
}
