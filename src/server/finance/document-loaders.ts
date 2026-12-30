import type { PrismaClient } from "@/server/db/generated/prisma/client";
import type {
  PrintableBuyerInfo,
  PrintableInvoiceData,
  PrintableMemberContacts,
  PrintableReceiptData,
  PrintableSellerInfo,
  PrintableSubscriptionInfo,
} from "@/features/finance/document-format";

type JsonRecord = Record<string, unknown>;

function asRecord(value: unknown): JsonRecord {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as JsonRecord;
  }
  return {};
}

function asString(value: unknown): string | null {
  if (typeof value === "string" && value.trim().length > 0) return value.trim();
  return null;
}

function extractDurationLabel(durationSnapshot: unknown): string | null {
  const snap = asRecord(durationSnapshot);
  const value = snap.value ?? snap.durationValue ?? snap.count;
  const unit = asString(snap.unit ?? snap.durationUnit ?? snap.type);
  if (typeof value === "number" && Number.isFinite(value) && unit) {
    return `${value} ${unit}`;
  }
  return asString(snap.label);
}

function extractSubscriptionInfo(
  sub: {
    subscription_number: string;
    start_date: Date;
    end_date: Date;
    plan_snapshot: unknown;
    duration_snapshot: unknown;
  } | null,
): PrintableSubscriptionInfo | null {
  if (!sub) return null;
  const planSnap = asRecord(sub.plan_snapshot);
  return {
    subscriptionNumber: sub.subscription_number,
    planName: asString(planSnap.plan_name ?? planSnap.planName ?? planSnap.name),
    planCode: asString(planSnap.plan_code ?? planSnap.planCode ?? planSnap.code),
    startDate: sub.start_date.toISOString().slice(0, 10),
    endDate: sub.end_date.toISOString().slice(0, 10),
    durationLabel: extractDurationLabel(sub.duration_snapshot),
  };
}

function extractMemberContacts(
  contacts: Array<{ contact_type: string; contact_value: string; is_primary: boolean }>,
  buyerSnapshot: JsonRecord,
): PrintableMemberContacts {
  const findBest = (type: string): string | null => {
    const primary = contacts.find((c) => c.contact_type === type && c.is_primary);
    if (primary?.contact_value?.trim()) return primary.contact_value.trim();
    const anyMatch = contacts.find((c) => c.contact_type === type && c.contact_value?.trim());
    return anyMatch?.contact_value?.trim() ?? null;
  };
  return {
    email: findBest("email") ?? asString(buyerSnapshot.email),
    primaryPhone: findBest("phone") ?? asString(buyerSnapshot.primaryPhone),
    whatsappPhone: findBest("whatsapp"),
  };
}

function buildSellerInfo(
  sellerSnapshot: JsonRecord,
  org: { name: string; legal_name: string | null; logo_url: string | null; email: string | null; phone: string | null },
  branch: { name: string; branch_code: string; address: string | null; phone: string | null; email: string | null },
  fs: { tax_registration_number: string | null; tax_office_code: string | null } | null,
): PrintableSellerInfo {
  return {
    organizationName: asString(sellerSnapshot.organizationName) ?? org.name,
    legalName: asString(sellerSnapshot.legalName) ?? org.legal_name,
    logoUrl: org.logo_url ?? asString(sellerSnapshot.logoUrl),
    orgPhone: org.phone ?? asString(sellerSnapshot.orgPhone),
    orgEmail: org.email ?? asString(sellerSnapshot.orgEmail),
    branchName: asString(sellerSnapshot.branchName) ?? branch.name,
    branchCode: asString(sellerSnapshot.branchCode) ?? branch.branch_code,
    branchAddress: asString(sellerSnapshot.branchAddress) ?? branch.address,
    branchPhone: asString(sellerSnapshot.branchPhone) ?? branch.phone,
    branchEmail: branch.email ?? asString(sellerSnapshot.branchEmail),
    taxRegistrationNumber:
      asString(sellerSnapshot.taxRegistrationNumber) ?? fs?.tax_registration_number ?? null,
    taxOfficeCode: asString(sellerSnapshot.taxOfficeCode) ?? fs?.tax_office_code ?? null,
  };
}

function buildBuyerInfo(buyerSnapshot: JsonRecord, contacts: PrintableMemberContacts): PrintableBuyerInfo {
  return {
    fullName: asString(buyerSnapshot.fullName) ?? asString(buyerSnapshot.memberNumber) ?? "—",
    memberNumber: asString(buyerSnapshot.memberNumber) ?? "—",
    primaryPhone: asString(buyerSnapshot.primaryPhone) ?? contacts.primaryPhone,
    email: asString(buyerSnapshot.email) ?? contacts.email,
  };
}

export async function loadPrintableInvoice(prisma: PrismaClient, orgId: string, invoiceId: string) {
  const [inv, fs] = await Promise.all([
    prisma.invoices.findFirst({
      where: { id: invoiceId, organization_id: orgId },
      include: {
        organizations: { select: { name: true, legal_name: true, logo_url: true, email: true, phone: true } },
        branches: { select: { name: true, branch_code: true, address: true, phone: true, email: true } },
        membership_subscriptions: {
          select: {
            subscription_number: true,
            start_date: true,
            end_date: true,
            plan_snapshot: true,
            duration_snapshot: true,
          },
        },
        members: {
          select: {
            member_contacts: {
              select: { contact_type: true, contact_value: true, is_primary: true },
            },
          },
        },
        invoice_items: { orderBy: { line_number: "asc" } },
        credit_notes: { orderBy: { issued_at: "desc" } },
        external_invoice_integrations: { orderBy: { created_at: "desc" } },
        payments: {
          select: {
            id: true,
            payment_number: true,
            status: true,
            transaction_reference: true,
            payment_date: true,
            payment_methods: { select: { code: true, name: true } },
            payment_receipts: {
              select: { id: true, receipt_number: true, amount: true, issued_at: true },
              take: 1,
            },
          },
        },
        app_users_invoices_issued_byToapp_users: { select: { full_name: true } },
        app_users_invoices_voided_byToapp_users: { select: { full_name: true } },
      },
    }),
    prisma.financial_settings.findUnique({
      where: { organization_id: orgId },
      select: { tax_registration_number: true, tax_office_code: true },
    }),
  ]);

  if (!inv) return null;

  const sellerSnapshot = asRecord(inv.seller_snapshot);
  const buyerSnapshot = asRecord(inv.buyer_snapshot);
  const paymentSnapshot = asRecord(inv.payment_snapshot);
  const memberContacts = extractMemberContacts(inv.members.member_contacts, buyerSnapshot);
  const seller = buildSellerInfo(sellerSnapshot, inv.organizations, inv.branches, fs);
  const buyer = buildBuyerInfo(buyerSnapshot, memberContacts);
  const subscription = extractSubscriptionInfo(inv.membership_subscriptions);
  const linkedReceipt = inv.payments.payment_receipts[0] ?? null;
  const einvoiceQrData =
    inv.external_invoice_integrations.find((e) => e.verification_qr_data?.trim())
      ?.verification_qr_data ?? null;

  const printable: PrintableInvoiceData = {
    id: inv.id,
    invoiceNumber: inv.invoice_number,
    status: inv.status,
    issueDate: inv.issue_date.toISOString(),
    currencyCode: inv.currency_code,
    subtotalAmount: inv.subtotal_amount.toFixed(2),
    discountAmount: inv.discount_amount.toFixed(2),
    taxAmount: inv.tax_amount.toFixed(2),
    totalAmount: inv.total_amount.toFixed(2),
    taxInclusive: inv.tax_inclusive,
    notes: inv.notes,
    seller,
    buyer,
    subscription,
    payment: {
      id: inv.payments.id,
      paymentNumber: inv.payments.payment_number,
      status: inv.payments.status,
      methodCode:
        inv.payments.payment_methods?.code ?? asString(paymentSnapshot.methodCode),
      methodName:
        asString(paymentSnapshot.methodName) ?? inv.payments.payment_methods?.name ?? null,
      transactionReference:
        inv.payments.transaction_reference ?? asString(paymentSnapshot.transactionReference),
      paymentDate: inv.payments.payment_date.toISOString(),
    },
    receipt: linkedReceipt
      ? {
          id: linkedReceipt.id,
          receiptNumber: linkedReceipt.receipt_number,
          amount: linkedReceipt.amount.toFixed(2),
          issuedAt: linkedReceipt.issued_at.toISOString(),
        }
      : null,
    issuedByName: inv.app_users_invoices_issued_byToapp_users.full_name,
    voidedByName: inv.app_users_invoices_voided_byToapp_users?.full_name ?? null,
    voidedAt: inv.voided_at?.toISOString() ?? null,
    voidReason: inv.void_reason,
    items: inv.invoice_items.map((item) => {
      const meta = asRecord(item.metadata);
      return {
        id: item.id,
        lineNumber: item.line_number,
        itemType: item.item_type,
        description: item.description,
        quantity: item.quantity.toFixed(2),
        unitPrice: item.unit_price.toFixed(2),
        discountAmount: item.discount_amount.toFixed(2),
        taxRatePercent: item.tax_rate_percent.toFixed(2),
        taxAmount: item.tax_amount.toFixed(2),
        lineTotal: item.line_total.toFixed(2),
        metadata: {
          subscriptionNumber: asString(meta.subscriptionNumber),
          planCode: asString(meta.planCode),
          planVersionNumber:
            typeof meta.planVersionNumber === "number" || typeof meta.planVersionNumber === "string"
              ? meta.planVersionNumber
              : null,
          startDate: asString(meta.startDate),
          endDate: asString(meta.endDate),
          taxInclusive: typeof meta.taxInclusive === "boolean" ? meta.taxInclusive : null,
        },
      };
    }),
    creditNotes: inv.credit_notes.map((cn) => ({
      id: cn.id,
      creditNoteNumber: cn.credit_note_number,
      noteType: cn.note_type,
      amount: cn.amount.toFixed(2),
      taxAmount: cn.tax_amount.toFixed(2),
      currencyCode: cn.currency_code,
      reason: cn.reason,
      issuedAt: cn.issued_at.toISOString(),
    })),
    einvoiceQrData,
  };

  return {
    raw: inv,
    branchId: inv.branch_id,
    memberContacts,
    printable,
    sellerSnapshot: inv.seller_snapshot as Record<string, string | number | boolean | null>,
    buyerSnapshot: inv.buyer_snapshot as Record<string, string | number | boolean | null>,
    paymentSnapshot: inv.payment_snapshot as Record<string, string | number | boolean | null>,
    integrations: inv.external_invoice_integrations.map((eii) => ({
      id: eii.id,
      providerCode: eii.provider_code,
      submissionStatus: eii.submission_status,
      externalDocumentId: eii.external_document_id,
      externalUuid: eii.external_uuid,
      attemptCount: eii.attempt_count,
      lastErrorMessage: eii.last_error_message,
      verificationQrData: eii.verification_qr_data,
    })),
  };
}

export async function loadPrintableReceipt(prisma: PrismaClient, orgId: string, receiptId: string) {
  const [r, fs] = await Promise.all([
    prisma.payment_receipts.findFirst({
      where: { id: receiptId, organization_id: orgId },
      include: {
        organizations: { select: { name: true, legal_name: true, logo_url: true, email: true, phone: true } },
        branches: { select: { name: true, branch_code: true, address: true, phone: true, email: true } },
        members: {
          select: {
            member_contacts: {
              select: { contact_type: true, contact_value: true, is_primary: true },
            },
          },
        },
        invoices: {
          select: {
            id: true,
            invoice_number: true,
            status: true,
            issue_date: true,
            total_amount: true,
            currency_code: true,
            external_invoice_integrations: {
              select: { verification_qr_data: true },
              take: 1,
            },
          },
        },
        payments: {
          select: {
            id: true,
            payment_number: true,
            status: true,
            membership_subscriptions: {
              select: {
                subscription_number: true,
                start_date: true,
                end_date: true,
                plan_snapshot: true,
                duration_snapshot: true,
              },
            },
          },
        },
      },
    }),
    prisma.financial_settings.findUnique({
      where: { organization_id: orgId },
      select: { tax_registration_number: true, tax_office_code: true },
    }),
  ]);

  if (!r) return null;

  const sellerSnapshot = asRecord(r.seller_snapshot);
  const buyerSnapshot = asRecord(r.buyer_snapshot);
  const memberContacts = extractMemberContacts(r.members.member_contacts, buyerSnapshot);
  const seller = buildSellerInfo(sellerSnapshot, r.organizations, r.branches, fs);
  const buyer = buildBuyerInfo(buyerSnapshot, memberContacts);
  const subscription = extractSubscriptionInfo(r.payments.membership_subscriptions);
  const einvoiceQrData =
    r.invoices.external_invoice_integrations[0]?.verification_qr_data?.trim() || null;

  const printable: PrintableReceiptData = {
    id: r.id,
    receiptNumber: r.receipt_number,
    status: r.payments.status,
    amount: r.amount.toFixed(2),
    currencyCode: r.currency_code,
    paymentMethodCode: r.payment_method_code,
    paymentMethodName: r.payment_method_name,
    transactionReference: r.transaction_reference,
    paymentDate: r.payment_date.toISOString(),
    issuedAt: r.issued_at.toISOString(),
    receivedByName: r.received_by_name,
    confirmedByName: r.confirmed_by_name,
    seller,
    buyer,
    subscription,
    payment: {
      id: r.payments.id,
      paymentNumber: r.payments.payment_number,
      status: r.payments.status,
    },
    invoice: {
      id: r.invoices.id,
      invoiceNumber: r.invoices.invoice_number,
      status: r.invoices.status,
      issueDate: r.invoices.issue_date.toISOString(),
      totalAmount: r.invoices.total_amount.toFixed(2),
      currencyCode: r.invoices.currency_code,
    },
    einvoiceQrData,
  };

  return {
    raw: r,
    branchId: r.branch_id,
    memberContacts,
    printable,
    sellerSnapshot: r.seller_snapshot as Record<string, string | number | boolean | null>,
    buyerSnapshot: r.buyer_snapshot as Record<string, string | number | boolean | null>,
  };
}
