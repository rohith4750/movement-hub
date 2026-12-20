import Ionicons from "@expo/vector-icons/Ionicons";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { goBack, RequireRole } from "@/components/form";
import { Badge, Button, Card, Chips, Empty, ErrorBox, Input, LoadMore, Loading, Muted, Row, Screen, Text, TopBar } from "@/components/ui";
import { hasRole, useAuth } from "@/lib/auth";
import { fullName, inr, shortDate } from "@/lib/format";
import { useListValue } from "@/lib/list-state";
import { usePagedList } from "@/lib/paged";
import { qk } from "@/lib/query-keys";
import { TherapistFilter } from "@/components/therapist-filter";
import { colors, radius, space } from "@/theme";

type Filter = "due" | "DRAFT" | "PAID" | "CANCELLED" | "all";
type Kind = "" | "auto" | "manual";

interface InvoiceRow {
  id: string;
  invoiceNo: string;
  status: string;
  totalAmount: string;
  paidAmount: string;
  dueAmount: string;
  issuedAt: string | null;
  createdAt: string;
  patient: { id: string; patientCode: string; firstName: string; lastName: string | null };
  therapist?: { id: string; user: { name: string } } | null;
  /** Made automatically from a booked visit (false = made by hand). */
  auto?: boolean;
}

const DUE = ["ISSUED", "PARTIALLY_PAID"];

/** Invoices: filter by status, search by invoice no. or patient, record payments from the detail screen. */
export default function Billing() {
  return (
    <RequireRole roles={["ADMIN", "RECEPTIONIST", "ACCOUNTANT"]} title="Billing">
      <BillingList />
    </RequireRole>
  );
}

function BillingList() {
  const user = useAuth((s) => s.user);
  // Each physio bills and collects for their own patients; the Super Admin sees everyone's.
  const isPhysio = user?.role === "PHYSIOTHERAPIST";
  // Remembered while signed in, so opening a bill and coming back shows the same list.
  const [physio, setPhysio] = useListValue<string>("billing", "physio", "");
  const [filter, setFilter] = useListValue<Filter>("billing", "filter", "due");
  const [search, setSearch] = useListValue<string>("billing", "search", "");
  const [kind, setKind] = useListValue<Kind>("billing", "kind", "");
  const [debounced, setDebounced] = useState(search.trim());
  useEffect(() => {
    const t = setTimeout(() => setDebounced(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  // Page by page as the list scrolls. "To collect" (issued or part-paid) is filtered on the server, and the totals
  // (outstanding, bills to collect, drafts) come from the server too, so they cover every bill, not just the loaded rows.
  const apiStatus = filter === "due" ? "DUE" : filter === "all" ? undefined : filter;
  const therapistId = isPhysio ? undefined : physio || undefined;
  const q = usePagedList<InvoiceRow>(
    qk.invoices.paged({ status: apiStatus ?? "any", search: debounced, therapistId: isPhysio ? "me" : physio, kind }),
    "/invoices",
    { status: apiStatus, search: debounced || undefined, therapistId, kind: kind || undefined, summary: "true" },
  );
  const rows = q.items;
  const outstanding = q.meta && typeof q.meta.outstanding === "number" ? q.meta.outstanding : 0;
  const dueCount = q.meta && typeof q.meta.dueCount === "number" ? q.meta.dueCount : 0;
  // Bills drafted automatically when visits were booked wait here for the front desk to check and issue.
  const draftCount = q.meta && typeof q.meta.draftCount === "number" ? q.meta.draftCount : 0;
  const canCreate = hasRole(user, "ACCOUNTANT", "RECEPTIONIST", "ADMIN");

  return (
    <Screen edges={["top", "bottom"]} refreshing={q.isRefetching && !q.isFetchingNextPage} onRefresh={() => q.refetch()} onEndReached={q.loadMore}>
      <TopBar title={isPhysio ? "My patients' bills" : "Billing"} onBack={() => goBack("/more")} />
      {isPhysio ? (
        <Muted style={{ fontSize: 12 }}>Bills for your patients. Payments you collect here count in your collections.</Muted>
      ) : (
        <TherapistFilter value={physio} onChange={setPhysio} withUnlinked />
      )}
      {canCreate ? <Button title="New invoice" variant="gold" icon="add-circle-outline" onPress={() => router.push("/invoice/new")} /> : null}

      <Row style={styles.search}>
        <Ionicons name="search" size={18} color={colors.muted} />
        <Input value={search} onChangeText={setSearch} placeholder="Invoice no. or patient name" autoCorrect={false} style={{ flex: 1, borderWidth: 0, paddingHorizontal: 0 }} />
        {search ? (
          <Pressable onPress={() => setSearch("")} hitSlop={8} accessibilityLabel="Clear search">
            <Ionicons name="close-circle" size={18} color={colors.muted} />
          </Pressable>
        ) : null}
      </Row>

      <Chips<Filter>
        value={filter}
        onChange={setFilter}
        options={[
          { value: "due", label: "To collect" },
          { value: "DRAFT", label: "Draft" },
          { value: "PAID", label: "Paid" },
          { value: "CANCELLED", label: "Cancelled" },
          { value: "all", label: "All" },
        ]}
      />
      <Chips<Kind>
        value={kind}
        onChange={setKind}
        options={[
          { value: "", label: "All bills" },
          { value: "auto", label: "Automated" },
          { value: "manual", label: "Manual" },
        ]}
      />

      {draftCount > 0 && filter !== "DRAFT" ? (
        <Pressable onPress={() => setFilter("DRAFT")} accessibilityRole="button" accessibilityLabel={`${draftCount} draft bills to check`}>
          <Card gold>
            <Row gap={space.sm}>
              <Ionicons name="create-outline" size={22} color={colors.gold700} />
              <View style={{ flex: 1 }}>
                <Text weight="semibold">{draftCount === 1 ? "1 draft bill to check" : `${draftCount} draft bills to check`}</Text>
                <Muted style={{ fontSize: 12 }}>Made at booking. Edit, then issue.</Muted>
              </View>
              <Ionicons name="chevron-forward" size={16} color={colors.muted} />
            </Row>
          </Card>
        </Pressable>
      ) : null}

      {outstanding > 0 && (filter === "due" || filter === "all") ? (
        <Card gold>
          <Muted>Outstanding</Muted>
          <Text weight="bold" style={{ fontSize: 26, color: colors.navy700 }}>{inr(outstanding)}</Text>
          <Muted style={{ fontSize: 12 }}>
            {dueCount} invoice(s) · tap one to record a payment
          </Muted>
        </Card>
      ) : null}

      {q.isLoading ? (
        <Loading />
      ) : q.error && !q.data ? (
        <ErrorBox error={q.error} onRetry={() => q.refetch()} />
      ) : rows.length === 0 ? (
        <Empty icon="receipt-outline" title={filter === "due" ? "Nothing to collect" : "No invoices"} message={debounced ? "Try a different search." : undefined} />
      ) : (
        <View style={[{ gap: space.sm }, q.stale && { opacity: 0.6 }]}>
          {rows.map((i) => (
            <Pressable key={i.id} onPress={() => router.push({ pathname: "/invoice/[id]", params: { id: i.id } })} accessibilityRole="button" accessibilityLabel={`${i.invoiceNo}, ${fullName(i.patient)}, ${inr(i.totalAmount)}`}>
              <Card>
                <Row style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
                  <Text weight="semibold" style={{ flex: 1 }} numberOfLines={2}>{fullName(i.patient)}</Text>
                  <Badge status={i.status} />
                </Row>
                <Row style={{ justifyContent: "space-between" }}>
                  <Muted style={{ fontSize: 12, flex: 1 }} numberOfLines={1}>
                    {i.invoiceNo} · {shortDate(i.issuedAt ?? i.createdAt)}{i.auto === undefined ? "" : i.auto ? " · Automated" : " · Manual"}
                  </Muted>
                  <Row gap={4}>
                    <Text weight="bold">{inr(i.totalAmount)}</Text>
                    <Ionicons name="chevron-forward" size={16} color={colors.muted} />
                  </Row>
                </Row>
                {/* The physio and what is still due get their own line, so neither squeezes the invoice number */}
                {!isPhysio || (Number(i.dueAmount) > 0 && DUE.includes(i.status)) ? (
                  <Row style={{ justifyContent: "space-between" }}>
                    {!isPhysio ? <Muted style={{ fontSize: 12, flex: 1 }} numberOfLines={1}>{i.therapist?.user.name ?? "No physio"}</Muted> : <View style={{ flex: 1 }} />}
                    {Number(i.dueAmount) > 0 && DUE.includes(i.status) ? <Text weight="semibold" style={{ color: colors.danger, fontSize: 12 }}>Due {inr(i.dueAmount)}</Text> : null}
                  </Row>
                ) : null}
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
