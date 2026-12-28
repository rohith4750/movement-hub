import Ionicons from "@expo/vector-icons/Ionicons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { DateField, goBack, RequireRole, Sheet } from "@/components/form";
import { Badge, Button, Card, Empty, ErrorBox, Field, FormProblem, H2, Input, Loading, Muted, Row, Screen, Text, TopBar } from "@/components/ui";
import { api, ApiError, fieldErrors } from "@/lib/api";
import { confirm } from "@/lib/confirm";
import { date, dayParts, today } from "@/lib/format";
import { refresh, useAction } from "@/lib/refresh";
import { minLen, useValidation } from "@/lib/validation";
import { colors, radius, space } from "@/theme";

type Holiday = { id: string; date: string; name: string; bookedCount: number; createdAt: string };

const HOLIDAYS_KEY = ["holidays"] as const;

/** Admin: clinic-wide holidays calendar (paired with Mon–Sat 6:00 AM – 9:00 PM default hours, Sundays closed). */
export default function HolidaysScreen() {
  return (
    <RequireRole roles={["ADMIN"]} title="Holidays">
      <HolidaysContent />
    </RequireRole>
  );
}

function HolidaysContent() {
  const qc = useQueryClient();
  const thisYear = Number(today().slice(0, 4));
  const [year, setYear] = useState(thisYear);
  const [addOpen, setAddOpen] = useState(false);
  const [addKey, setAddKey] = useState(0);

  const q = useQuery({
    queryKey: [...HOLIDAYS_KEY, year],
    queryFn: () => api.get<Holiday[]>("/holidays", { year }),
  });

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: HOLIDAYS_KEY });
    void refresh(qc, "appointments");
    void refresh(qc, "attendance");
  };

  const remove = useAction(
    async (h: Holiday) => {
      const ok = await confirm("Remove holiday?", `${h.name} (${date(`${h.date}T06:00:00Z`)}) will reopen for booking (unless it is a Sunday).`, "Remove", true);
      if (!ok) return false;
      await api.del(`/holidays/${h.id}`);
      return true;
    },
    { onSuccess: (ok) => { if (ok) invalidate(); } },
  );

  const rows = q.data ?? [];
  const todayStr = today();
  const upcoming = rows.filter((h) => h.date >= todayStr);
  const past = rows.filter((h) => h.date < todayStr);

  return (
    <Screen edges={["top", "bottom"]} refreshing={q.isRefetching} onRefresh={() => q.refetch()}>
      <TopBar title="Holidays" onBack={() => goBack("/more")} />

      <Card style={{ backgroundColor: colors.cream, borderColor: colors.creamBorder, gap: 4 }}>
        <Text weight="semibold" style={{ fontSize: 13, color: colors.navy900 }}>Default schedule: Mon–Sat · 6:00 AM – 9:00 PM</Text>
        <Muted style={{ fontSize: 12 }}>Sundays are closed automatically. Add festivals or maintenance days below — bookings are blocked and staff are marked Day off automatically.</Muted>
      </Card>

      <Row style={{ justifyContent: "space-between", alignItems: "center" }}>
        <Row gap={space.sm}>
          <Pressable onPress={() => setYear((y) => y - 1)} hitSlop={8} accessibilityRole="button" accessibilityLabel="Previous year" style={{ padding: 6 }}>
            <Ionicons name="chevron-back" size={20} color={colors.navy700} />
          </Pressable>
          <Text weight="bold" style={{ fontSize: 18, color: colors.navy900, minWidth: 56, textAlign: "center" }}>{year}</Text>
          <Pressable onPress={() => setYear((y) => y + 1)} hitSlop={8} accessibilityRole="button" accessibilityLabel="Next year" style={{ padding: 6 }}>
            <Ionicons name="chevron-forward" size={20} color={colors.navy700} />
          </Pressable>
        </Row>
        <Button
          title="Add holiday"
          variant="gold"
          small
          icon="add"
          onPress={() => {
            setAddKey((k) => k + 1);
            setAddOpen(true);
          }}
        />
      </Row>

      {remove.error ? <ErrorBox error={remove.error} /> : null}

      {q.isLoading ? (
        <Loading />
      ) : q.error && !q.data ? (
        <ErrorBox error={q.error} onRetry={() => q.refetch()} />
      ) : rows.length === 0 ? (
        <Empty icon="calendar-clear-outline" title={`No holidays in ${year}`} message="Add festivals like Sankranti, Ugadi, Diwali, or maintenance days." />
      ) : (
        <View style={{ gap: space.md }}>
          {upcoming.length ? (
            <Card style={{ gap: space.sm }}>
              <H2>Upcoming ({upcoming.length})</H2>
              {upcoming.map((h) => (
                <HolidayRow key={h.id} h={h} onRemove={() => remove.mutate(h)} busy={remove.isPending} />
              ))}
            </Card>
          ) : null}
          {past.length ? (
            <Card style={{ gap: space.sm, opacity: 0.85 }}>
              <H2>Earlier in {year} ({past.length})</H2>
              {past.map((h) => (
                <HolidayRow key={h.id} h={h} onRemove={() => remove.mutate(h)} busy={remove.isPending} past />
              ))}
            </Card>
          ) : null}
        </View>
      )}

      <AddHolidaySheet
        key={`add-${addKey}`}
        open={addOpen}
        defaultDate={todayStr.startsWith(String(year)) ? todayStr : `${year}-01-01`}
        onClose={() => setAddOpen(false)}
        onCreated={() => {
          setAddOpen(false);
          invalidate();
        }}
      />
    </Screen>
  );
}

function HolidayRow({ h, onRemove, busy, past }: { h: Holiday; onRemove: () => void; busy: boolean; past?: boolean }) {
  const p = dayParts(h.date);
  return (
    <Row gap={space.md} style={{ paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: colors.divider }}>
      <View style={{ width: 46, alignItems: "center", paddingVertical: 4, borderRadius: radius.sm, backgroundColor: past ? colors.navy50 : colors.dangerBg }}>
        <Text weight="bold" style={{ fontSize: 15, color: past ? colors.muted : colors.danger }}>{p.day}</Text>
        <Text weight="semibold" style={{ fontSize: 11, color: past ? colors.muted : colors.danger }}>{p.month}</Text>
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text weight="semibold" style={{ fontSize: 15, color: colors.navy900 }}>{h.name}</Text>
        <Muted style={{ fontSize: 12 }}>{p.weekday}, {date(`${h.date}T06:00:00Z`)}</Muted>
        {h.bookedCount > 0 ? <Badge status="CHECKED_IN" text={`${h.bookedCount} booked`} /> : null}
      </View>
      <Pressable onPress={onRemove} disabled={busy} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Remove ${h.name}`} style={{ padding: 6 }}>
        <Ionicons name="trash-outline" size={18} color={colors.danger} />
      </Pressable>
    </Row>
  );
}

function AddHolidaySheet({ open, defaultDate, onClose, onCreated }: { open: boolean; defaultDate: string; onClose: () => void; onCreated: () => void }) {
  const [day, setDay] = useState(defaultDate);
  const [name, setName] = useState("");

  const save = useAction(
    async () => {
      try {
        return await api.post<Holiday>("/holidays", { date: day, name: name.trim() });
      } catch (e) {
        if (e instanceof ApiError && e.code === "HAS_BOOKINGS") {
          const ok = await confirm("Visits already booked", `${e.message}`, "Close anyway", true);
          if (!ok) return null;
          return api.post<Holiday>("/holidays", { date: day, name: name.trim(), allowWithBookings: true });
        }
        throw e;
      }
    },
    { onSuccess: (r) => { if (r) onCreated(); } },
  );

  const errors = {
    date: /^\d{4}-\d{2}-\d{2}$/.test(day) ? undefined : "Pick a date",
    name: minLen(name, 2, "Holiday name"),
  };
  const v = useValidation(errors, fieldErrors(save.error));

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Add holiday"
      footer={
        <View style={{ gap: space.sm }}>
          <FormProblem show={v.showSummary} />
          <Button title="Save holiday" variant="gold" icon="checkmark-circle-outline" onPress={() => v.attempt(() => save.mutate())} loading={save.isPending} />
        </View>
      }
    >
      <View style={{ gap: space.md }}>
        <DateField label="Date" value={day} onChange={setDay} required error={v.err("date")} />
        <Field label="Holiday name" required error={v.err("name")}>
          <Input value={name} onChangeText={setName} onBlur={() => v.mark("name")} invalid={!!v.err("name")} placeholder="e.g. Diwali, Sankranti, Maintenance" maxLength={80} />
        </Field>
        <ErrorBox error={save.error} />
      </View>
    </Sheet>
  );
}
