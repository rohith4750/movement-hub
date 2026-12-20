import Ionicons from "@expo/vector-icons/Ionicons";
import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { Pressable, Switch, View } from "react-native";
import { goBack, RequireRole, SectionTitle, SelectField, Sheet } from "@/components/form";
import { PatientPickerSheet } from "@/components/patient-picker";
import { SellPackageSheet } from "@/components/patient-sheets";
import { TherapyList, therapyTotals, usePricedTherapies } from "@/components/therapy-package";
import { Badge, Button, Card, Chips, Empty, ErrorBox, Field, FormProblem, Input, LoadMore, Loading, Muted, Row, Screen, Text, TopBar } from "@/components/ui";
import { api, fieldErrors } from "@/lib/api";
import { hasRole, useAuth } from "@/lib/auth";
import { date, fullName, inr, label } from "@/lib/format";
import { useListValue } from "@/lib/list-state";
import { usePagedList } from "@/lib/paged";
import { qk } from "@/lib/query-keys";
import { useAction } from "@/lib/refresh";
import { amountProblem, minLen, useValidation } from "@/lib/validation";
import { colors, space } from "@/theme";

type Tier = "BASIC" | "STANDARD" | "PREMIUM" | "CUSTOM";
type PkgStatus = "ACTIVE" | "EXHAUSTED" | "EXPIRED" | "CANCELLED" | "all";

interface PackageDef {
  id: string;
  name: string;
  tier: Tier;
  description: string | null;
  sessionCount: number;
  validityDays: number;
  price: string;
  includesHomeVisit: boolean;
  isActive: boolean;
}
interface PatientPackageRow {
  id: string;
  totalSessions: number;
  usedSessions: number;
  remainingSessions: number;
  pricePaid: string;
  expiryDate: string;
  status: string;
  package: { name: string };
  patient: { id: string; patientCode: string; firstName: string; lastName: string | null };
}

/** Package catalogue (admin can create / edit) and the packages patients have bought. */
export default function Packages() {
  return (
    <RequireRole roles={["ADMIN", "RECEPTIONIST", "ACCOUNTANT"]} title="Packages">
      <PackagesScreen />
    </RequireRole>
  );
}

function PackagesScreen() {
  const user = useAuth((s) => s.user);
  const isAdmin = hasRole(user, "ADMIN");
  const [status, setStatus] = useListValue<PkgStatus>("packages", "status", "ACTIVE"); // remembered while signed in
  const [editing, setEditing] = useState<PackageDef | "new" | null>(null);
  // "Sell to patient": choose the patient, then build a package from therapies (or pick one from the catalogue).
  const canSell = hasRole(user, "ADMIN", "RECEPTIONIST");
  const [picking, setPicking] = useState(false);
  const [sellFor, setSellFor] = useState<{ id: string; name: string } | null>(null);

  const catalogue = useQuery({
    queryKey: qk.packages(isAdmin ? "all" : "active"),
    queryFn: () => api.get<PackageDef[]>("/packages", { includeInactive: isAdmin || undefined }),
  });
  const sold = usePagedList<PatientPackageRow>(qk.patientPackages.paged({ status }), "/patient-packages", { status: status === "all" ? undefined : status });

  return (
    <Screen
      edges={["top", "bottom"]}
      footer={
        isAdmin || canSell ? (
          <Row gap={space.sm}>
            {isAdmin ? <Button title="New package" variant="ghost" icon="add" onPress={() => setEditing("new")} style={{ flex: 1 }} /> : null}
            {canSell ? <Button title="Sell to patient" variant="gold" icon="pricetags-outline" onPress={() => setPicking(true)} style={{ flex: 1 }} /> : null}
          </Row>
        ) : undefined
      }
      refreshing={catalogue.isRefetching || (sold.isRefetching && !sold.isFetchingNextPage)}
      onEndReached={sold.loadMore}
      onRefresh={() => {
        catalogue.refetch();
        sold.refetch();
      }}
    >
      <TopBar title="Packages" onBack={() => goBack("/more")} />

      <SectionTitle>Catalogue</SectionTitle>
      {catalogue.isLoading ? (
        <Loading />
      ) : catalogue.error && !catalogue.data ? (
        <ErrorBox error={catalogue.error} onRetry={() => catalogue.refetch()} />
      ) : !catalogue.data?.length ? (
        <Empty icon="pricetags-outline" title="No packages yet" message={isAdmin ? "Tap “New package” to create one." : undefined} />
      ) : (
        catalogue.data.map((p) => {
          const premium = p.tier === "PREMIUM";
          return (
            <Card key={p.id} gold={premium} style={[premium ? { borderWidth: 2 } : null, !p.isActive ? { opacity: 0.55 } : null]}>
              <Row style={{ justifyContent: "space-between" }}>
                <Text weight="bold" style={{ color: colors.gold700, fontSize: 11, letterSpacing: 1.5 }}>{label(p.tier).toUpperCase()}</Text>
                {!p.isActive ? <Badge status="CANCELLED" text="Not offered" /> : null}
              </Row>
              <Text weight="bold" style={{ fontSize: 17, color: colors.navy700 }}>{p.name}</Text>
              <Text weight="bold" style={{ fontSize: 24, color: colors.navy700 }}>{inr(p.price)}</Text>
              <View style={{ gap: 3 }}>
                <Feature text={`${p.sessionCount} sessions · valid ${p.validityDays} days`} />
                <Feature text={`${inr(Number(p.price) / Math.max(p.sessionCount, 1))} per session`} />
                {p.includesHomeVisit ? <Feature text="Home visits included" /> : null}
              </View>
              {p.description ? <Muted style={{ fontSize: 12 }}>{p.description}</Muted> : null}
              {isAdmin ? <Button title="Edit" variant="ghost" small icon="create-outline" onPress={() => setEditing(p)} style={{ alignSelf: "flex-start" }} /> : null}
            </Card>
          );
        })
      )}
      <Muted style={{ fontSize: 12 }}>{canSell ? "Tap “Sell to patient” to build a package from therapies — the price is the one-session prices from Settings × the number of sessions — or to sell one of the packages above." : "To sell a package to a patient, ask the front desk."}</Muted>

      <SectionTitle>Patient packages</SectionTitle>
      <Chips<PkgStatus>
        value={status}
        onChange={setStatus}
        options={[
          { value: "ACTIVE", label: "Active" },
          { value: "EXHAUSTED", label: "Used up" },
          { value: "EXPIRED", label: "Expired" },
          { value: "CANCELLED", label: "Cancelled" },
          { value: "all", label: "All" },
        ]}
      />
      {sold.isLoading ? (
        <Loading />
      ) : sold.error && !sold.data ? (
        <ErrorBox error={sold.error} onRetry={() => sold.refetch()} />
      ) : !sold.items.length ? (
        <Empty icon="pricetags-outline" title="No packages in this list" />
      ) : (
        <View style={[{ gap: space.sm }, sold.stale && { opacity: 0.6 }]}>
          {sold.items.map((p) => (
            <Pressable key={p.id} onPress={() => router.push({ pathname: "/patient/[id]", params: { id: p.patient.id } })} accessibilityRole="button">
              <Card>
                <Row style={{ justifyContent: "space-between" }}>
                  <Text weight="semibold" style={{ flex: 1 }} numberOfLines={1}>{fullName(p.patient)}</Text>
                  <Badge status={p.status} />
                </Row>
                <Muted style={{ fontSize: 12 }}>{p.package.name} · {p.patient.patientCode}</Muted>
                <Row style={{ justifyContent: "space-between" }}>
                  <Text weight="bold" style={{ color: colors.navy700 }}>{p.remainingSessions} left <Text style={{ fontSize: 12, color: colors.muted }}>({p.usedSessions}/{p.totalSessions} used)</Text></Text>
                  <Muted style={{ fontSize: 12 }}>till {date(p.expiryDate)}</Muted>
                </Row>
                <Muted style={{ fontSize: 12 }}>Paid {inr(p.pricePaid)}</Muted>
              </Card>
            </Pressable>
          ))}
          <LoadMore shown={sold.items.length} total={sold.total} hasMore={!!sold.hasNextPage} loading={sold.isFetchingNextPage} onPress={sold.loadMore} />
        </View>
      )}

      {editing ? <PackageEditor pkg={editing === "new" ? null : editing} onClose={() => setEditing(null)} /> : null}

      <PatientPickerSheet
        open={picking}
        onClose={() => setPicking(false)}
        title="Sell package to…"
        onPick={(p) => {
          setPicking(false);
          // Let the first sheet finish closing before the next one opens.
          setTimeout(() => setSellFor({ id: p.id, name: fullName(p) }), 300);
        }}
      />
      <SellPackageSheet key={sellFor ? sellFor.id : "none"} patientId={sellFor ? sellFor.id : ""} patientName={sellFor ? sellFor.name : undefined} open={!!sellFor} onClose={() => setSellFor(null)} />
    </Screen>
  );
}

function Feature({ text }: { text: string }) {
  return (
    <Row gap={6}>
      <Ionicons name="checkmark-circle" size={15} color={colors.gold500} />
      <Text style={{ fontSize: 13 }}>{text}</Text>
    </Row>
  );
}

const TIERS: { value: Tier; label: string }[] = [
  { value: "BASIC", label: "Basic" },
  { value: "STANDARD", label: "Standard" },
  { value: "PREMIUM", label: "Premium" },
  { value: "CUSTOM", label: "Custom" },
];

/** Admin: create a package or edit an existing one (incl. whether it's offered for sale). */
function PackageEditor({ pkg, onClose }: { pkg: PackageDef | null; onClose: () => void }) {
  const [f, setF] = useState({
    name: pkg?.name ?? "",
    tier: (pkg?.tier ?? "CUSTOM") as Tier,
    price: pkg ? String(Number(pkg.price)) : "",
    sessionCount: pkg ? String(pkg.sessionCount) : "10",
    validityDays: pkg ? String(pkg.validityDays) : "60",
    description: pkg?.description ?? "",
    includesHomeVisit: pkg?.includesHomeVisit ?? false,
    isActive: pkg?.isActive ?? true,
  });
  // Optional helper: tick therapies and the price is worked out from the one-session prices in Settings.
  const [picked, setPicked] = useState<string[]>([]);
  const { list: therapyList } = usePricedTherapies();

  const price = Number(f.price);
  const sessions = Number(f.sessionCount);
  const validity = Number(f.validityDays);
  const calc = therapyTotals({ therapies: picked, sessions: f.sessionCount, validity: f.validityDays }, therapyList);
  // The API's own rules: name 2+ characters, price 0 or more, 1-500 sessions, valid for 1-730 days.
  // Sessions sits in a half-width cell, so its message is short.
  const errors = {
    name: minLen(f.name, 2, "Name"),
    price: amountProblem(f.price, "Price"),
    sessionCount: Number.isInteger(sessions) && sessions >= 1 && sessions <= 500 ? undefined : "Enter 1 to 500",
    validityDays: Number.isInteger(validity) && validity >= 1 && validity <= 730 ? undefined : "Enter a number from 1 to 730",
  };

  const save = useAction(
    async () => {
      const body = {
        name: f.name.trim(),
        tier: f.tier,
        price,
        sessionCount: sessions,
        validityDays: validity,
        description: f.description.trim() || undefined,
        includesHomeVisit: f.includesHomeVisit,
      };
      if (!pkg) return api.post("/packages", body);
      await api.patch(`/packages/${pkg.id}`, body);
      if (f.isActive !== pkg.isActive) await api.patch(`/packages/${pkg.id}/status`, { isActive: f.isActive });
    },
    {
      refresh: ["packages"],
      confirm: () => (pkg ? null : { title: "Create package?", message: `${f.name.trim()} · ${f.sessionCount} sessions · ${inr(f.price)}`, ok: "Create" }),
      onSuccess: onClose,
    },
  );
  // The editor is mounted afresh each time the sheet opens (see `editing` above), so the touched / submitted state starts clean.
  const v = useValidation(errors, fieldErrors(save.error));
  const err = v.err;
  const mark = v.mark;

  return (
    <Sheet
      open
      onClose={onClose}
      title={pkg ? `Edit ${pkg.name}` : "New package"}
      footer={
        <View style={{ gap: space.sm }}>
          <FormProblem show={v.showSummary} />
          <Button title={pkg ? "Save changes" : "Create package"} onPress={() => v.attempt(() => save.mutate())} loading={save.isPending} />
        </View>
      }
    >
      <Field label="Name" required error={err("name")}><Input value={f.name} onChangeText={(t) => setF({ ...f, name: t })} onBlur={() => mark("name")} invalid={!!err("name")} placeholder="e.g. Back Rehab 12" /></Field>
      <SelectField<Tier> label="Tier" value={f.tier} options={TIERS} onChange={(t) => setF({ ...f, tier: t })} />
      <Row gap={space.sm} style={{ alignItems: "flex-start" }}>
        <View style={{ flex: 1 }}><Field label="Price (₹)" required error={err("price")}><Input value={f.price} onChangeText={(t) => setF({ ...f, price: t.replace(/[^\d.]/g, "") })} onBlur={() => mark("price")} invalid={!!err("price")} keyboardType="decimal-pad" /></Field></View>
        <View style={{ flex: 1 }}><Field label="Sessions" required error={err("sessionCount")}><Input value={f.sessionCount} onChangeText={(t) => setF({ ...f, sessionCount: t.replace(/\D/g, "") })} onBlur={() => mark("sessionCount")} invalid={!!err("sessionCount")} keyboardType="number-pad" /></Field></View>
      </Row>
      <Field label="Validity (days)" required error={err("validityDays")}><Input value={f.validityDays} onChangeText={(t) => setF({ ...f, validityDays: t.replace(/\D/g, "") })} onBlur={() => mark("validityDays")} invalid={!!err("validityDays")} keyboardType="number-pad" /></Field>
      <Field label="Work out the price from therapies (optional)">
        <TherapyList selected={picked} onToggle={(c) => setPicked(picked.includes(c) ? picked.filter((x) => x !== c) : [...picked, c])} />
      </Field>
      {picked.length > 0 ? (
        <Card gold style={{ gap: 6 }}>
          <Muted>1 session of {picked.join(" + ")} = {inr(calc.perSession)}</Muted>
          <Muted>× {calc.sessionsOk ? calc.sessions : "—"} sessions = {calc.sessionsOk ? inr(calc.total) : "—"}</Muted>
          <Button
            title={calc.sessionsOk ? `Use ${inr(calc.total)} as the price` : "Enter the sessions first"}
            variant="ghost"
            small
            icon="calculator-outline"
            disabled={!calc.sessionsOk}
            onPress={() => setF({ ...f, price: String(calc.total), name: f.name.trim() ? f.name : picked.join(" + "), description: f.description.trim() ? f.description : `Includes: ${picked.join(", ")}` })}
            style={{ alignSelf: "flex-start" }}
          />
        </Card>
      ) : null}
      <Field label="Description (optional)"><Input value={f.description} onChangeText={(t) => setF({ ...f, description: t })} multiline /></Field>
      <ToggleRow title="Includes home visits" value={f.includesHomeVisit} onChange={(on) => setF({ ...f, includesHomeVisit: on })} />
      {pkg ? <ToggleRow title="Offered for sale" value={f.isActive} onChange={(on) => setF({ ...f, isActive: on })} /> : null}
      {price > 0 && sessions > 0 ? <Muted style={{ fontSize: 12 }}>{inr(price / sessions)} per session, before GST.</Muted> : null}
      <ErrorBox error={save.error} />
    </Sheet>
  );
}

function ToggleRow({ title, value, onChange }: { title: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <Row style={{ justifyContent: "space-between" }}>
      <Text>{title}</Text>
      <Switch value={value} onValueChange={onChange} trackColor={{ true: colors.gold500, false: colors.navy100 }} thumbColor={colors.white} />
    </Row>
  );
}
