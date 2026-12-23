import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { Prisma } from "@/server/db/generated/prisma/client";
import { AppError } from "@/lib/errors";
import { getPrisma } from "@/server/db/client";
import { requireActiveSession, requirePermission } from "@/server/auth/authorization";
import { resolveActiveOrgId } from "@/server/auth/context";
import { getRequestMeta } from "@/server/auth/cookies";
import { logAuditEvent, logSecurityEvent } from "@/server/lib/audit";
import { enforceRateLimit, RATE_LIMITS } from "@/server/lib/rate-limit";
import { buildCsvDocument } from "@/server/finance/money";
import { listInvoicesSchema, voidInvoiceSchema } from "@/features/finance/schemas";
import type { PaginatedResult } from "@/types/api";

export interface InvoiceSummaryRow {
  id: string;
  invoiceNumber: string;
  paymentId: string;
  paymentNumber: string;
  memberId: string;
  memberName: string;
  memberNumber: string;
  branchId: string;
  branchName: string;
  status: string;
  currencyCode: string;
  subtotalAmount: string;
  discountAmount: string;
  taxAmount: string;
  totalAmount: string;
  taxInclusive: boolean;
  issueDate: string;
  integrationStatus: string;
}

export const listInvoicesFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => listInvoicesSchema.parse(input ?? {}))
  .handler(async ({ data }): Promise<PaginatedResult<InvoiceSummaryRow>> => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "invoices.view", data.branchId ?? null);

    const prisma = getPrisma();
    const search = data.search?.trim();
    const where: Prisma.invoicesWhereInput = {
      organization_id: orgId,
      ...(data.branchId ? { branch_id: data.branchId } : {}),
      ...(data.memberId ? { member_id: data.memberId } : {}),
      ...(data.status ? { status: data.status } : {}),
      ...(data.dateFrom || data.dateTo
        ? {
            issue_date: {
              ...(data.dateFrom ? { gte: new Date(`${data.dateFrom}T00:00:00.000Z`) } : {}),
              ...(data.dateTo ? { lte: new Date(`${data.dateTo}T23:59:59.999Z`) } : {}),
            },
          }
        : {}),
      ...(search
        ? {
            OR: [
              { invoice_number: { contains: search, mode: "insensitive" } },
              { payments: { payment_number: { contains: search, mode: "insensitive" } } },
              { members: { member_number: { contains: search, mode: "insensitive" } } },
              { members: { first_name: { contains: search, mode: "insensitive" } } },
              { members: { last_name: { contains: search, mode: "insensitive" } } },
            ],
          }
        : {}),
    };

    const [totalItems, rows] = await Promise.all([
      prisma.invoices.count({ where }),
      prisma.invoices.findMany({
        where,
        include: {
          payments: { select: { payment_number: true } },
          members: { select: { member_number: true, first_name: true, last_name: true } },
          branches: { select: { name: true } },
          external_invoice_integrations: { select: { submission_status: true }, take: 1 },
        },
        orderBy: { issue_date: "desc" },
        skip: (data.page - 1) * data.pageSize,
        take: data.pageSize,
      }),
    ]);

    const totalPages = Math.max(1, Math.ceil(totalItems / data.pageSize));
    return {
      items: rows.map((inv) => ({
        id: inv.id,
        invoiceNumber: inv.invoice_number,
        paymentId: inv.payment_id,
        paymentNumber: inv.payments.payment_number,
        memberId: inv.member_id,
        memberName: `${inv.members.first_name} ${inv.members.last_name}`.trim() || inv.members.member_number,
        memberNumber: inv.members.member_number,
        branchId: inv.branch_id,
        branchName: inv.branches.name,
        status: inv.status,
        currencyCode: inv.currency_code,
        subtotalAmount: inv.subtotal_amount.toFixed(2),
        discountAmount: inv.discount_amount.toFixed(2),
        taxAmount: inv.tax_amount.toFixed(2),
        totalAmount: inv.total_amount.toFixed(2),
        taxInclusive: inv.tax_inclusive,
        issueDate: inv.issue_date.toISOString(),
        integrationStatus: inv.external_invoice_integrations[0]?.submission_status ?? "not_submitted",
      })),
      pagination: {
        page: data.page,
        pageSize: data.pageSize,
        totalItems,
        totalPages,
        hasNextPage: data.page < totalPages,
        hasPreviousPage: data.page > 1,
      },
    };
  });

export const getInvoiceDetailsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid().optional(), invoiceId: z.string().uuid() }).strict().parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();

    const inv = await prisma.invoices.findFirst({
      where: { id: data.invoiceId, organization_id: orgId },
      include: {
        invoice_items: { orderBy: { line_number: "asc" } },
        credit_notes: { orderBy: { issued_at: "desc" } },
        external_invoice_integrations: { orderBy: { created_at: "desc" } },
        payments: {
          select: {
            id: true,
            payment_number: true,
            status: true,
            payment_receipts: { select: { id: true, receipt_number: true }, take: 1 },
          },
        },
        app_users_invoices_issued_byToapp_users: { select: { full_name: true } },
        app_users_invoices_voided_byToapp_users: { select: { full_name: true } },
      },
    });
    if (!inv) throw AppError.notFound("Invoice");
    await requirePermission(session, orgId, "invoices.view_details", inv.branch_id);

    return {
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
      sellerSnapshot: inv.seller_snapshot as Record<string, string | number | boolean | null>,
      buyerSnapshot: inv.buyer_snapshot as Record<string, string | number | boolean | null>,
      paymentSnapshot: inv.payment_snapshot as Record<string, string | number | boolean | null>,
      issuedByName: inv.app_users_invoices_issued_byToapp_users.full_name,
      voidedByName: inv.app_users_invoices_voided_byToapp_users?.full_name ?? null,
      voidedAt: inv.voided_at?.toISOString() ?? null,
      voidReason: inv.void_reason,
      payment: {
        id: inv.payments.id,
        paymentNumber: inv.payments.payment_number,
        status: inv.payments.status,
      },
      receipt: inv.payments.payment_receipts[0]
        ? {
            id: inv.payments.payment_receipts[0].id,
            receiptNumber: inv.payments.payment_receipts[0].receipt_number,
          }
        : null,
      items: inv.invoice_items.map((item) => ({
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
      })),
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
  });

export const voidInvoiceFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => voidInvoiceSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();
    const meta = getRequestMeta();

    const inv = await prisma.invoices.findFirst({ where: { id: data.invoiceId, organization_id: orgId } });
    if (!inv) throw AppError.notFound("Invoice");
    await requirePermission(session, orgId, "invoices.void", inv.branch_id);

    const res = await prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<
        Array<{ invoice_status: string; credit_note_id: string; credit_note_number: string }>
      >`
        SELECT * FROM app_security.void_invoice_atomic(
          ${orgId}::uuid,
          ${inv.id}::uuid,
          ${session.userId}::uuid,
          ${data.reason}::text,
          ${meta.requestId ?? null}::text
        )
      `;
      await logAuditEvent(
        {
          organizationId: orgId,
          branchId: inv.branch_id,
          actorUserId: session.userId,
          action: "invoice.voided",
          entityType: "invoice",
          entityId: inv.id,
          changes: [{ fieldName: "void_reason", newValue: data.reason }],
          ...meta,
        },
        tx,
      );
      await logSecurityEvent(
        {
          organizationId: orgId,
          branchId: inv.branch_id,
          actorUserId: session.userId,
          eventType: "invoice_voided",
          severity: "high",
          metadata: { invoiceId: inv.id, invoiceNumber: inv.invoice_number, reason: data.reason },
          ...meta,
        },
        { db: tx },
      );
      return rows[0];
    });

    return {
      invoiceStatus: res?.invoice_status ?? "voided",
      creditNoteId: res?.credit_note_id ?? null,
      creditNoteNumber: res?.credit_note_number ?? null,
    };
  });

export const exportInvoicesCsvFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => listInvoicesSchema.omit({ page: true, pageSize: true }).parse(input ?? {}))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    enforceRateLimit(`financial_export:${session.userId}`, RATE_LIMITS.financialExport);
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "invoices.export", data.branchId ?? null);
    const prisma = getPrisma();
    const meta = getRequestMeta();

    const rows = await prisma.invoices.findMany({
      where: {
        organization_id: orgId,
        ...(data.branchId ? { branch_id: data.branchId } : {}),
        ...(data.status ? { status: data.status } : {}),
        ...(data.dateFrom || data.dateTo
          ? {
              issue_date: {
                ...(data.dateFrom ? { gte: new Date(`${data.dateFrom}T00:00:00.000Z`) } : {}),
                ...(data.dateTo ? { lte: new Date(`${data.dateTo}T23:59:59.999Z`) } : {}),
              },
            }
          : {}),
      },
      include: {
        branches: { select: { name: true } },
        members: { select: { member_number: true, first_name: true, last_name: true } },
        payments: { select: { payment_number: true } },
      },
      orderBy: { issue_date: "desc" },
      take: 5000,
    });

    await logSecurityEvent({
      organizationId: orgId,
      branchId: data.branchId ?? null,
      actorUserId: session.userId,
      eventType: "financial_export",
      severity: "info",
      metadata: { dataset: "invoices", rowCount: rows.length },
      ...meta,
    });

    const csv = buildCsvDocument(
      ["Invoice #", "Issue Date", "Payment #", "Branch", "Member #", "Member", "Subtotal", "Discount", "Tax", "Total", "Tax Inclusive", "Currency", "Status"],
      rows.map((i) => [
        i.invoice_number,
        i.issue_date.toISOString(),
        i.payments.payment_number,
        i.branches.name,
        i.members.member_number,
        `${i.members.first_name} ${i.members.last_name}`.trim(),
        i.subtotal_amount.toFixed(2),
        i.discount_amount.toFixed(2),
        i.tax_amount.toFixed(2),
        i.total_amount.toFixed(2),
        i.tax_inclusive ? "Yes" : "No",
        i.currency_code,
        i.status,
      ]),
    );
    return { fileName: `invoices-export-${new Date().toISOString().slice(0, 10)}.csv`, csv };
  });
