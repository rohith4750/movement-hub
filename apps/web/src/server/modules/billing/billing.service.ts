import { Prisma, prisma, type InvoiceItemType, type InvoiceStatus } from "@movement-hub/database";
import { nextCode } from "../../lib/codes";
import { HttpError, unprocessable } from "../../lib/http-error";

type Tx = Prisma.TransactionClient;
const D = (v: Prisma.Decimal.Value) => new Prisma.Decimal(v);

export interface InvoiceItemInput {
  type: InvoiceItemType;
  description: string;
  quantity: number;
  unitPrice: number;
  discount?: number;
  appointmentId?: string;
  patientPackageId?: string;
}

/* ─────────────── Whose bill is it? ─────────────── */

/** Who is creating or viewing a bill. */
export interface Biller {
  id: string;
  role: string;
  therapistId: string | null;
}

/**
 * Each bill belongs to one physiotherapist: they see it, collect its payments, and it counts in
 * their collections. A physio billing someone always bills for themselves. When the Super Admin
 * bills, it goes to the physio they chose, else the physio who did the billed visit, else the
 * physio of the billed package's plan, else the patient's regular physio.
 */
export async function resolveInvoiceTherapist(tx: Tx, input: { patientId: string; items: InvoiceItemInput[]; therapistId?: string | null; keepTherapist?: boolean }, by: Biller) {
  // `keepTherapist`: editing a draft that already has an owner, so a physio editing a colleague's draft does not take it over.
  if (by.role === "PHYSIOTHERAPIST" && by.therapistId && !input.keepTherapist) return by.therapistId;
  if (input.therapistId) {
    const t = await tx.therapist.findFirst({ where: { id: input.therapistId, isActive: true }, select: { id: true } });
    if (!t) throw unprocessable("THERAPIST_NOT_FOUND", "Physiotherapist not found or inactive");
    return t.id;
  }
  const apptIds = input.items.map((i) => i.appointmentId).filter((x): x is string => !!x);
  if (apptIds.length) {
    const a = await tx.appointment.findFirst({ where: { id: { in: apptIds } }, orderBy: { startAt: "desc" }, select: { therapistId: true } });
    if (a) return a.therapistId;
  }
  const pkgIds = input.items.map((i) => i.patientPackageId).filter((x): x is string => !!x);
  if (pkgIds.length) {
    const pp = await tx.patientPackage.findFirst({ where: { id: { in: pkgIds }, treatmentPlanId: { not: null } }, select: { treatmentPlan: { select: { therapistId: true } } } });
    if (pp?.treatmentPlan) return pp.treatmentPlan.therapistId;
  }
  const p = await tx.patient.findUnique({ where: { id: input.patientId }, select: { primaryTherapistId: true } });
  return p?.primaryTherapistId ?? null;
}

/** Staff can see clinic bills; optionally filtered by a specific physio. */
export function billingScope(user: { role: string; therapistId: string | null } | undefined, requested?: string): string | undefined {
  return requested;
}

/** The signed-in user as a biller. */
export const billerOf = (req: { user?: { id: string; role: string; therapistId: string | null } }): Biller => ({ id: req.user!.id, role: req.user!.role, therapistId: req.user!.therapistId });

/** Staff can view and manage clinic bills. */
export function assertBillAccess(user: { role: string; therapistId: string | null } | undefined, invoice: { therapistId: string | null }) {
  // All clinic staff can access bills
}

export interface InvoiceInput {
  patientId: string;
  /** Super Admin may choose the physio; ignored for physios (they always bill for themselves). */
  therapistId?: string | null;
  /** Editing a draft: keep the physio it already belongs to (see resolveInvoiceTherapist). */
  keepTherapist?: boolean;
  items: InvoiceItemInput[];
  discountAmount?: number;
  discountReason?: string;
  notes?: string;
  dueDate?: Date;
  interState?: boolean; // IGST instead of CGST+SGST
}

/** Calculates line amounts, discount and GST. GST rate comes from hospital settings. */
export function computeTotals(items: InvoiceItemInput[], discountAmount: number, gstPercent: Prisma.Decimal, interState = false) {
  const lines = items.map((i) => {
    const amount = D(i.unitPrice).mul(i.quantity).sub(i.discount ?? 0);
    if (amount.isNeg()) throw unprocessable("INVALID_DISCOUNT", `Line discount exceeds amount for "${i.description}"`);
    return { ...i, amount: amount.toDecimalPlaces(2) };
  });
  const subtotal = lines.reduce((s, l) => s.add(l.amount), D(0));
  if (D(discountAmount).gt(subtotal)) throw unprocessable("INVALID_DISCOUNT", "Discount exceeds subtotal");
  const taxable = subtotal.sub(discountAmount).toDecimalPlaces(2);
  const tax = taxable.mul(gstPercent).div(100).toDecimalPlaces(2);
  const half = tax.div(2).toDecimalPlaces(2);
  return {
    lines,
    subtotal,
    taxableAmount: taxable,
    gstPercent,
    cgstAmount: interState ? D(0) : half,
    sgstAmount: interState ? D(0) : tax.sub(half),
    igstAmount: interState ? tax : D(0),
    totalAmount: taxable.add(tax).toDecimalPlaces(2),
  };
}

/** The calculated money fields, the line rows and the owning physio for an invoice input. */
async function invoiceParts(tx: Tx, input: InvoiceInput, by: Biller) {
  const patient = await tx.patient.findUniqueOrThrow({ where: { id: input.patientId } });
  const settings = await tx.hospitalSetting.findUnique({ where: { branchId: patient.branchId } });
  const t = computeTotals(input.items, input.discountAmount ?? 0, settings?.gstPercent ?? D(0), input.interState);
  const therapistId = await resolveInvoiceTherapist(tx, input, by);
  const money = {
    therapistId,
    subtotal: t.subtotal,
    discountAmount: input.discountAmount ?? 0,
    discountReason: input.discountReason,
    taxableAmount: t.taxableAmount,
    gstPercent: t.gstPercent,
    cgstAmount: t.cgstAmount,
    sgstAmount: t.sgstAmount,
    igstAmount: t.igstAmount,
    totalAmount: t.totalAmount,
    dueAmount: t.totalAmount,
    dueDate: input.dueDate,
    notes: input.notes,
  };
  const lines = t.lines.map((l) => ({
    type: l.type,
    description: l.description,
    quantity: l.quantity,
    unitPrice: l.unitPrice,
    discount: l.discount ?? 0,
    amount: l.amount,
    appointmentId: l.appointmentId,
    patientPackageId: l.patientPackageId,
  }));
  return { patient, money, lines };
}

export async function createInvoice(tx: Tx, input: InvoiceInput, by: Biller, issue = false) {
  const { patient, money, lines } = await invoiceParts(tx, input, by);
  return tx.invoice.create({
    data: {
      ...money,
      invoiceNo: await nextCode(tx, "invoice"),
      branchId: patient.branchId,
      patientId: patient.id,
      status: issue ? "ISSUED" : "DRAFT",
      issuedAt: issue ? new Date() : undefined,
      createdById: by.id,
      items: { create: lines },
    },
    include: { items: true },
  });
}

/**
 * Edit a DRAFT in place: same invoice, same number, new lines and totals. (Editing used to delete and
 * recreate it, which changed the id and number and broke the link from the visit it was drafted for.)
 */
export async function updateDraftInvoice(tx: Tx, invoiceId: string, input: InvoiceInput, by: Biller) {
  const { money, lines } = await invoiceParts(tx, input, by);
  return tx.invoice.update({
    where: { id: invoiceId },
    data: { ...money, items: { deleteMany: {}, create: lines } },
    include: { items: true },
  });
}

/**
 * A draft bill for a booked visit, so the front desk does not have to build one by hand: it holds what
 * the visit normally costs (the clinic's price for each treatment in the plan, else the flat fee in
 * settings) and stays a DRAFT until staff check it, edit it if needed and issue it.
 *
 * Nothing is drafted when the visit is already on a bill, is paid for by a package, or the clinic has
 * not set a price yet (a bill of zero would be noise). Returns the draft, or null when none was made.
 */
/** Visits that don't count when numbering the days of a plan. */
const NOT_HELD_VISIT = ["CANCELLED", "RESCHEDULED", "NO_SHOW"] as const;

/**
 * The bill lines a plan's price declaration gives one visit, or null when the plan has no declared prices (then the
 * clinic's price list is used, as before). A therapy is billed on a visit at its place (In Hub for a therapy session,
 * Home for a home visit) while the visit's day number at that place is within the therapy's days.
 */
async function declaredLines(tx: Tx, a: { id: string; type: string; startAt: Date; treatmentPlanId: string | null }) {
  if (!a.treatmentPlanId || (a.type !== "THERAPY_SESSION" && a.type !== "HOME_VISIT")) return null;
  const priced = await tx.treatmentPlanItem.findMany({ where: { treatmentPlanId: a.treatmentPlanId, price: { not: null } }, orderBy: { sortOrder: "asc" } });
  if (!priced.length) return null;
  const place = a.type === "HOME_VISIT" ? "HOME" : "IN_HUB";
  const earlier = await tx.appointment.count({
    where: {
      treatmentPlanId: a.treatmentPlanId,
      // Hub and home visits share the plan's days: day 6 is day 6 wherever it is given.
      type: { in: ["THERAPY_SESSION", "HOME_VISIT"] },
      status: { notIn: [...NOT_HELD_VISIT] },
      OR: [{ startAt: { lt: a.startAt } }, { startAt: a.startAt, id: { lt: a.id } }],
    },
  });
  const day = earlier + 1;
  const lines = priced
    .filter((i) => (i.place ?? "IN_HUB") === place && (i.days == null || day <= i.days))
    .map((i) => {
      const price = Number(i.price);
      return {
        item: { type: (a.type === "HOME_VISIT" ? "HOME_VISIT" : "THERAPY_SESSION") as InvoiceItemType, description: i.name, quantity: 1, unitPrice: price, discount: Math.min(Number(i.discount), price) },
        reason: Number(i.discount) > 0 ? i.discountReason?.trim() || null : null,
      };
    });
  const reasons = [...new Set(lines.map((l) => l.reason).filter((r): r is string => !!r))];
  return { items: lines.map((l) => l.item), discountReason: reasons.length ? reasons.join("; ").slice(0, 300) : undefined };
}

export async function draftInvoiceForAppointment(appointmentId: string) {
  return prisma.$transaction(async (tx) => {
    const a = await tx.appointment.findUnique({
      where: { id: appointmentId },
      include: {
        therapySession: { select: { patientPackageId: true } },
        treatmentPlan: { select: { items: { select: { category: true } } } },
        invoiceItems: { select: { id: true }, take: 1 },
      },
    });
    if (!a || a.invoiceItems.length) return null;
    if (["CANCELLED", "RESCHEDULED", "NO_SHOW"].includes(a.status)) return null;
    if (a.therapySession?.patientPackageId) return null; // the package already paid for it

    const settings = await tx.hospitalSetting.findUnique({ where: { branchId: a.branchId } });
    if (!settings) return null;

    let items: InvoiceItemInput[] = [];
    // The plan's price declaration, when there is one, decides what each session costs.
    const declared = await declaredLines(tx, a);
    if (declared) {
      items = declared.items;
    } else if (a.type === "THERAPY_SESSION") {
      const categories = [...new Set((a.treatmentPlan?.items ?? []).map((i) => i.category))];
      const priced = categories.length
        ? await tx.treatmentPrice.findMany({ where: { category: { in: categories }, isActive: true, price: { gt: 0 } }, orderBy: [{ sortOrder: "asc" }, { category: "asc" }] })
        : [];
      items = priced.length
        ? priced.map((p) => ({ type: "THERAPY_SESSION" as const, description: p.category, quantity: 1, unitPrice: Number(p.price) }))
        : [{ type: "THERAPY_SESSION" as const, description: "Therapy session", quantity: 1, unitPrice: Number(settings.therapySessionFee) }];
    } else if (a.type === "HOME_VISIT") {
      items = [{ type: "HOME_VISIT", description: "Home visit", quantity: 1, unitPrice: Number(settings.homeVisitFee) }];
    } else {
      items = [{ type: "CONSULTATION", description: a.type === "FOLLOW_UP_CONSULTATION" ? "Follow-up consultation" : "Consultation", quantity: 1, unitPrice: Number(settings.consultationFee) }];
    }
    items = items.filter((i) => i.unitPrice > 0).map((i) => ({ ...i, appointmentId: a.id }));
    if (!items.length) return null;

    // Billed to the visit's physio (createInvoice finds them from the linked appointment).
    return createInvoice(tx, { patientId: a.patientId, items, discountReason: declared?.discountReason }, { id: a.bookedById, role: "ADMIN", therapistId: null });
  });
}

/**
 * After a plan's prices change, redraw the unissued bills of its visits still to come. A visit whose bill was issued
 * is left alone (it's a financial record). Returns how many visits were redrawn.
 */
export async function redraftPlanBills(planId: string) {
  const visits = await prisma.appointment.findMany({
    where: { treatmentPlanId: planId, status: { in: ["SCHEDULED", "CONFIRMED", "CHECKED_IN", "IN_PROGRESS"] } },
    select: { id: true, invoiceItems: { select: { invoice: { select: { status: true, deletedAt: true } } } } },
    orderBy: { startAt: "asc" },
  });
  let redrawn = 0;
  for (const v of visits) {
    if (v.invoiceItems.some((i) => i.invoice.status !== "DRAFT" && !i.invoice.deletedAt)) continue;
    await prisma.$transaction((tx) => discardDraftBills(tx, v.id));
    await draftInvoiceForAppointment(v.id);
    redrawn++;
  }
  return redrawn;
}

/**
 * Removes the unissued draft bills of a visit that is cancelled or deleted. Issued, paid and cancelled
 * bills are never touched: those are financial records.
 */
export async function discardDraftBills(tx: Tx, appointmentId: string) {
  const drafts = await tx.invoice.findMany({ where: { status: "DRAFT", deletedAt: null, items: { some: { appointmentId } } }, select: { id: true } });
  if (drafts.length) await tx.invoice.deleteMany({ where: { id: { in: drafts.map((d) => d.id) } } });
  return drafts.length;
}

/* ─────────────── The amount charged for one visit ─────────────── */

/**
 * What a visit costs, as shown on the session and on the physio's day list. The amount is the visit's own lines on
 * its bill, before GST. DRAFT: on an unissued bill, so it can still be changed; BILLED / PAID: the bill went out, so
 * it is locked; PACKAGE: a package session, nothing to charge; NONE: no bill (no price set, or marked free).
 */
export type VisitCharge = { amount: number | null; state: "DRAFT" | "BILLED" | "PAID" | "PACKAGE" | "NONE"; invoiceId: string | null; invoiceNo: string | null; editable: boolean };

const LIVE_BILL = { deletedAt: null, status: { notIn: ["CANCELLED", "REFUNDED"] as InvoiceStatus[] } };

export async function visitCharges(appointmentIds: string[], db: Tx | typeof prisma = prisma): Promise<Map<string, VisitCharge>> {
  const out = new Map<string, VisitCharge>();
  if (!appointmentIds.length) return out;
  const [visits, items] = await Promise.all([
    db.appointment.findMany({ where: { id: { in: appointmentIds } }, select: { id: true, status: true, therapySession: { select: { patientPackageId: true } } } }),
    db.invoiceItem.findMany({ where: { appointmentId: { in: appointmentIds }, invoice: LIVE_BILL }, select: { appointmentId: true, amount: true, invoice: { select: { id: true, invoiceNo: true, status: true } } } }),
  ]);
  for (const v of visits) {
    const mine = items.filter((i) => i.appointmentId === v.id);
    const closed = ["CANCELLED", "RESCHEDULED"].includes(v.status);
    if (mine.length) {
      const bill = mine.find((i) => i.invoice.status !== "DRAFT")?.invoice ?? mine[0].invoice;
      const state = bill.status === "DRAFT" ? "DRAFT" : bill.status === "PAID" ? "PAID" : "BILLED";
      const amount = mine.reduce((sum, i) => sum.add(i.amount), D(0)).toNumber();
      out.set(v.id, { amount, state, invoiceId: bill.id, invoiceNo: bill.invoiceNo, editable: state === "DRAFT" && !closed });
    } else if (v.therapySession?.patientPackageId) {
      out.set(v.id, { amount: null, state: "PACKAGE", invoiceId: null, invoiceNo: null, editable: false });
    } else {
      out.set(v.id, { amount: null, state: "NONE", invoiceId: null, invoiceNo: null, editable: !closed });
    }
  }
  return out;
}

const ITEM_TYPE: Record<string, InvoiceItemType> = { THERAPY_SESSION: "THERAPY_SESSION", HOME_VISIT: "HOME_VISIT", INITIAL_CONSULTATION: "CONSULTATION", FOLLOW_UP_CONSULTATION: "CONSULTATION" };
const ITEM_NAME: Record<string, string> = { THERAPY_SESSION: "Therapy session", HOME_VISIT: "Home visit", INITIAL_CONSULTATION: "Consultation", FOLLOW_UP_CONSULTATION: "Follow-up consultation" };

/**
 * Change what one visit costs. On its draft bill the visit's lines become one line at the new amount (other visits on
 * the same bill are left alone); with no bill yet, a draft is made. 0 means "no charge": the visit's lines are removed,
 * and the draft too if nothing else is on it. Issued bills and package sessions cannot be changed here.
 */
export async function setVisitCharge(appointmentId: string, amount: number, by: Biller) {
  return prisma.$transaction(async (tx) => {
    // Lock the visit so two quick saves don't both create a draft.
    await tx.$queryRaw`SELECT "id" FROM "Appointment" WHERE "id" = ${appointmentId} FOR UPDATE`;
    const a = await tx.appointment.findUniqueOrThrow({ where: { id: appointmentId }, select: { id: true, type: true, patientId: true } });
    const now = (await visitCharges([a.id], tx)).get(a.id)!;
    if (now.state === "PACKAGE") throw unprocessable("PACKAGE_SESSION", "This session is paid for by the patient's package.");
    if (now.state === "BILLED" || now.state === "PAID") throw unprocessable("INVOICE_LOCKED", "The bill for this visit has been issued, so the amount can't be changed here. Cancel or refund the bill instead.");
    if (!now.editable) throw unprocessable("INVALID_STATUS", "This visit was cancelled, so it has no charge.");

    if (!now.invoiceId) {
      if (amount > 0) await createInvoice(tx, { patientId: a.patientId, items: [{ type: ITEM_TYPE[a.type], description: ITEM_NAME[a.type], quantity: 1, unitPrice: amount, appointmentId: a.id }] }, { id: by.id, role: "ADMIN", therapistId: null });
    } else {
      const inv = await tx.invoice.findUniqueOrThrow({ where: { id: now.invoiceId }, include: { items: true } });
      const others = inv.items.filter((i) => i.appointmentId !== a.id);
      const mine = inv.items.filter((i) => i.appointmentId === a.id);
      // Keep what the visit was for in the line's words: "Therapy session (IFT, Ultrasound)".
      const description = mine.length === 1 ? mine[0].description : mine.length > 1 ? `${ITEM_NAME[a.type]} (${mine.map((i) => i.description).join(", ")})`.slice(0, 200) : ITEM_NAME[a.type];
      const items: InvoiceItemInput[] = [
        ...others.map((i) => ({ type: i.type, description: i.description, quantity: i.quantity, unitPrice: Number(i.unitPrice), discount: Number(i.discount), appointmentId: i.appointmentId ?? undefined, patientPackageId: i.patientPackageId ?? undefined })),
        ...(amount > 0 ? [{ type: mine[0]?.type ?? ITEM_TYPE[a.type], description, quantity: 1, unitPrice: amount, appointmentId: a.id }] : []),
      ];
      if (!items.length) await tx.invoice.delete({ where: { id: inv.id } });
      else {
        // A bill-level discount larger than the new subtotal would be refused: cap it.
        const subtotal = items.reduce((sum, i) => sum + i.unitPrice * i.quantity - (i.discount ?? 0), 0);
        await updateDraftInvoice(tx, inv.id, {
          patientId: inv.patientId,
          items,
          discountAmount: Math.min(Number(inv.discountAmount), subtotal),
          discountReason: inv.discountReason ?? undefined,
          notes: inv.notes ?? undefined,
          dueDate: inv.dueDate ?? undefined,
          interState: Number(inv.igstAmount) > 0,
          therapistId: inv.therapistId,
          keepTherapist: inv.therapistId !== null,
        }, by);
      }
    }
    return (await visitCharges([a.id], tx)).get(a.id)!;
  });
}

/** Recalculate paid/due/status after a payment or refund. */
export async function refreshInvoiceBalance(tx: Tx, invoiceId: string) {
  const inv = await tx.invoice.findUniqueOrThrow({ where: { id: invoiceId }, include: { payments: { include: { refunds: true } } } });
  let paid = D(0);
  for (const p of inv.payments) {
    if (p.status === "SUCCESS" || p.status === "PARTIALLY_REFUNDED" || p.status === "REFUNDED") {
      paid = paid.add(p.amount);
      for (const r of p.refunds) if (r.status !== "FAILED") paid = paid.sub(r.amount);
    }
  }
  const due = inv.totalAmount.sub(paid);
  let status: InvoiceStatus = inv.status;
  if (inv.status !== "CANCELLED" && inv.status !== "DRAFT") {
    const anyRefund = inv.payments.some((p) => p.refunds.length > 0);
    status = due.lte(0) ? "PAID" : paid.gt(0) ? "PARTIALLY_PAID" : anyRefund ? "REFUNDED" : "ISSUED";
  }
  return tx.invoice.update({ where: { id: inv.id }, data: { paidAmount: paid, dueAmount: due.isNeg() ? D(0) : due, status } });
}

export async function invoiceWithDetails(id: string) {
  return prisma.invoice.findUniqueOrThrow({
    where: { id },
    include: {
      items: { include: { appointment: { select: { id: true, appointmentNo: true, startAt: true, type: true } } } },
      therapist: { select: { id: true, user: { select: { name: true } } } },
      payments: { include: { refunds: true }, orderBy: { createdAt: "asc" } },
      patient: { select: { id: true, patientCode: true, firstName: true, lastName: true, phone: true, email: true, addresses: { where: { isDefault: true }, take: 1 } } },
      branch: { select: { name: true, address: true, city: true, state: true, pincode: true, gstin: true, phone: true, email: true } },
    },
  });
}
