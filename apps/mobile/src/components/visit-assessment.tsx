import { useState } from "react";
import { View } from "react-native";
import { PainScale } from "@/components/clinical-plan-form";
import { Sheet } from "@/components/form";
import { Button, Card, ErrorBox, Field, H2, Input, KeyValue, Muted, Row, Text } from "@/components/ui";
import { api } from "@/lib/api";
import { useAction } from "@/lib/refresh";
import { space } from "@/theme";

/**
 * A home visit's pain score (VAS 0–10) and the assessment for the day: shown to staff, recorded by the physio.
 * (A therapy session records the same on its session screen.)
 */
export function VisitAssessmentCard({ homeVisitId, painScore, assessment, canEdit }: { homeVisitId: string; painScore: number | null; assessment: string | null; canEdit: boolean }) {
  const [open, setOpen] = useState(false);
  const [run, setRun] = useState(0);
  const recorded = painScore != null || !!assessment;
  return (
    <Card style={{ gap: space.xs }}>
      <Row style={{ justifyContent: "space-between" }}>
        <H2>Pain & assessment</H2>
        {canEdit ? (
          <Button
            title={recorded ? "Edit" : "Record"}
            variant="ghost"
            small
            icon="create-outline"
            onPress={() => {
              setRun((n) => n + 1);
              setOpen(true);
            }}
          />
        ) : null}
      </Row>
      {recorded ? (
        <>
          <KeyValue k="Pain score (VAS)" v={painScore == null ? "—" : `${painScore}/10`} />
          {assessment ? <Text>{assessment}</Text> : null}
        </>
      ) : (
        <Muted>Not recorded yet.</Muted>
      )}
      <AssessmentSheet key={run} open={open} onClose={() => setOpen(false)} homeVisitId={homeVisitId} painScore={painScore} assessment={assessment} />
    </Card>
  );
}

function AssessmentSheet({ open, onClose, homeVisitId, painScore, assessment }: { open: boolean; onClose: () => void; homeVisitId: string; painScore: number | null; assessment: string | null }) {
  const [pain, setPain] = useState(painScore ?? 5);
  const [text, setText] = useState(assessment ?? "");
  const save = useAction(() => api.put(`/home-visits/${homeVisitId}/assessment`, { painScore: pain, assessment: text.trim() || null }), {
    refresh: ["clinical", "appointments"],
    onSuccess: onClose,
  });
  return (
    <Sheet open={open} onClose={onClose} title="Pain & assessment" footer={<Button title="Save" icon="save-outline" onPress={() => save.mutate()} loading={save.isPending} />}>
      <View style={{ gap: space.md }}>
        <PainScale label="Pain score (VAS)" value={pain} onChange={setPain} />
        <Field label="Assessment for the day">
          <Input value={text} onChangeText={setText} multiline maxLength={2000} placeholder="How the patient is today, what was done, response" />
        </Field>
        <ErrorBox error={save.error} />
      </View>
    </Sheet>
  );
}
