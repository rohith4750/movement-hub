import { useQuery } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { DailyProgressCard } from "@/components/daily-progress";
import { SectionTitle } from "@/components/form";
import { DiagnosisCard, RecordsCard } from "@/components/patient-records";
import { PainProgressCard, TrendCard, usePainProgress } from "@/components/patient-sheets";
import { Button, ErrorBox, Loading, Screen, Text, TopBar } from "@/components/ui";
import { api } from "@/lib/api";
import { hasRole, useAuth } from "@/lib/auth";
import { fullName } from "@/lib/format";
import { usePatient } from "@/lib/queries";
import { qk } from "@/lib/query-keys";

type PlanItems = { id: string; title: string; items: { id: string; name: string; category: string; days?: number | null }[] };

/**
 * Patient Records: the patient's clinical record, in the order the clinic asked for:
 *   1. Records: dated notes (a text box to write one, then the notes, newest first)
 *   2. Diagnosis, from each consultation
 *   3. Progress: one line, is the patient getting better. The day-by-day list and pain charts stay folded away
 *      behind "Show day-by-day progress", so the page isn't a wall of entries (the clinic found it confusing).
 * The treatment plan is NOT here: it has its own row on the patient file.
 * Opened from the patient file ("Patient Records") and from the treatment plan.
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

  const [showDays, setShowDays] = useState(false);

  const back = () => (router.canGoBack() ? router.back() : router.replace({ pathname: "/patient/[id]", params: { id } }));

  return (
    <Screen edges={["top", "bottom"]} refreshing={patient.isRefetching || progress.isRefetching} onRefresh={() => { void patient.refetch(); void progress.refetch(); }}>
      <TopBar title="Patient Records" onBack={back} />
      {loading ? (
        <Loading />
      ) : patient.error && !patient.data ? (
        <ErrorBox error={patient.error} onRetry={() => patient.refetch()} />
      ) : (
        <>
          {name ? <Text weight="bold" style={{ fontSize: 18 }} numberOfLines={2}>{name}</Text> : null}

          {/* 1. Records and 2. Diagnosis */}
          <RecordsCard patientId={id} canWrite={canManage} />
          <DiagnosisCard patientId={id} />

          {/* 3. Progress: is the patient getting better? */}
          <SectionTitle>Progress</SectionTitle>
          <TrendCard patientId={id} />

          {/* The day-by-day list (record a day, catch up a missed one) and the pain charts, only when asked for. */}
          {planId ? (
            <Button
              title={showDays ? "Hide day-by-day progress" : "Show day-by-day progress"}
              variant="ghost"
              icon={showDays ? "chevron-up" : "chevron-down"}
              onPress={() => setShowDays((on) => !on)}
            />
          ) : null}
          {planId && showDays ? <DailyProgressCard planId={planId} canRecord={canManage} therapies={therapies} /> : null}
          {planId && showDays ? <PainProgressCard patientId={id} /> : null}
        </>
      )}
    </Screen>
  );
}
