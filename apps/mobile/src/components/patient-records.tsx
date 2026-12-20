import Ionicons from "@expo/vector-icons/Ionicons";
import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Button, Card, ErrorBox, H2, Input, Loading, Muted, Row, Text } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { confirm } from "@/lib/confirm";
import { dateTime, date } from "@/lib/format";
import { qk } from "@/lib/query-keys";
import { useAction } from "@/lib/refresh";
import { colors, space } from "@/theme";

interface PatientNote {
  id: string;
  body: string;
  createdAt: string;
  author: { id: string; name: string };
}
interface Consultation {
  id: string;
  appointmentId: string;
  createdAt: string;
  therapist: { user: { name: string } };
  assessment: { diagnosis: string | null } | null;
}

/**
 * Records: dated clinical notes, newest first, like a case sheet. A note is never edited; its author (or an admin)
 * can remove it. Writing and removing both ask first.
 */
export function RecordsCard({ patientId, canWrite }: { patientId: string; canWrite: boolean }) {
  const user = useAuth((s) => s.user);
  const isAdmin = user?.role === "ADMIN" || user?.role === "SUPER_ADMIN";
  const [text, setText] = useState("");
  const q = useQuery({ queryKey: qk.patientRecords(patientId), queryFn: () => api.get<PatientNote[]>(`/patients/${patientId}/records`) });

  const add = useAction(
    async () => {
      const body = text.trim();
      if (!(await confirm("Save this note?", body.length > 140 ? `${body.slice(0, 140)}…` : body, "Save"))) return null;
      return api.post<PatientNote>(`/patients/${patientId}/records`, { body });
    },
    { refresh: ["clinical"], onSuccess: (r) => (r ? setText("") : undefined) },
  );
  const remove = useAction(
    async (n: PatientNote) => {
      if (!(await confirm("Remove this note?", `Written by ${n.author.name} on ${dateTime(n.createdAt)}.`, "Remove", true))) return null;
      return api.del(`/patients/${patientId}/records/${n.id}`);
    },
    { refresh: ["clinical"] },
  );
  const notes = q.data ?? [];

  return (
    <Card style={{ gap: space.sm }}>
      <H2>Records</H2>
      {canWrite ? (
        <>
          <Input value={text} onChangeText={setText} multiline maxLength={5000} placeholder="Write a note: findings, how the patient is, advice given…" style={styles.box} />
          <Button title="Save note" icon="save-outline" small onPress={() => add.mutate()} loading={add.isPending} disabled={!text.trim()} style={{ alignSelf: "flex-end" }} />
          <ErrorBox error={add.error} />
        </>
      ) : null}
      {q.isLoading ? (
        <Loading />
      ) : q.error && !q.data ? (
        <ErrorBox error={q.error} onRetry={() => q.refetch()} />
      ) : !notes.length ? (
        <Muted>No notes yet.</Muted>
      ) : (
        notes.map((n) => {
          const mine = !!user && n.author.id === user.id;
          return (
            <View key={n.id} style={styles.note}>
              <Row gap={space.xs}>
                <Muted numberOfLines={1} style={{ flex: 1, fontSize: 12 }}>{dateTime(n.createdAt)} · {n.author.name}</Muted>
                {mine || isAdmin ? (
                  <Pressable onPress={() => remove.mutate(n)} disabled={remove.isPending} hitSlop={8} accessibilityRole="button" accessibilityLabel="Remove note">
                    <Ionicons name="trash-outline" size={16} color={colors.danger} />
                  </Pressable>
                ) : null}
              </Row>
              <Text style={{ fontSize: 14, lineHeight: 20 }}>{n.body}</Text>
            </View>
          );
        })
      )}
      <ErrorBox error={remove.error} />
    </Card>
  );
}

/** Diagnosis from each consultation, newest first. Tap one to open that consultation, where it is written and changed. */
export function DiagnosisCard({ patientId }: { patientId: string }) {
  const q = useQuery({ queryKey: qk.patientDiagnoses(patientId), queryFn: () => api.get<Consultation[]>(`/patients/${patientId}/consultations`) });
  const rows = (q.data ?? []).filter((c) => c.assessment && c.assessment.diagnosis);
  return (
    <Card style={{ gap: space.sm }}>
      <H2>Diagnosis</H2>
      {q.isLoading ? (
        <Loading />
      ) : q.error && !q.data ? (
        <ErrorBox error={q.error} onRetry={() => q.refetch()} />
      ) : !rows.length ? (
        <Muted>No diagnosis yet. It is written in the patient&apos;s First Consultation.</Muted>
      ) : (
        rows.map((c) => (
          <Pressable key={c.id} onPress={() => router.push({ pathname: "/consultation/new", params: { appointmentId: c.appointmentId } })} accessibilityRole="button" style={styles.note}>
            <Row gap={space.xs}>
              <Muted numberOfLines={1} style={{ flex: 1, fontSize: 12 }}>{date(c.createdAt)} · {c.therapist.user.name}</Muted>
              <Ionicons name="chevron-forward" size={14} color={colors.muted} />
            </Row>
            <Text weight="semibold" style={{ fontSize: 14 }}>{c.assessment ? c.assessment.diagnosis : ""}</Text>
          </Pressable>
        ))
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  box: { minHeight: 110, textAlignVertical: "top" },
  note: { gap: 2, paddingTop: space.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.divider },
});
