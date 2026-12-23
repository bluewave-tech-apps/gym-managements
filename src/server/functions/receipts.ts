import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { Prisma } from "@/server/db/generated/prisma/client";
import { AppError } from "@/lib/errors";
import { getPrisma } from "@/server/db/client";
import { requireActiveSession, requirePermission } from "@/server/auth/authorization";
import { resolveActiveOrgId } from "@/server/auth/context";
import { listReceiptsSchema } from "@/features/finance/schemas";
import type { PaginatedResult } from "@/types/api";

export interface ReceiptSummaryRow {
  id: string;
  receiptNumber: string;
  paymentId: string;
  invoiceId: string;
  memberId: string;
  memberName: string;
  memberNumber: string;
  branchName: string;
  amount: string;
  currencyCode: string;
  paymentMethodName: string;
  receivedByName: string;
  issuedAt: string;
}

export const listReceiptsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => listReceiptsSchema.parse(input ?? {}))
  .handler(async ({ data }): Promise<PaginatedResult<ReceiptSummaryRow>> => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "receipts.view", data.branchId ?? null);

    const prisma = getPrisma();
    const search = data.search?.trim();
    const where: Prisma.payment_receiptsWhereInput = {
      organization_id: orgId,
      ...(data.branchId ? { branch_id: data.branchId } : {}),
      ...(data.memberId ? { member_id: data.memberId } : {}),
      ...(data.dateFrom || data.dateTo
        ? {
            issued_at: {
              ...(data.dateFrom ? { gte: new Date(`${data.dateFrom}T00:00:00.000Z`) } : {}),
              ...(data.dateTo ? { lte: new Date(`${data.dateTo}T23:59:59.999Z`) } : {}),
            },
          }
        : {}),
      ...(search
        ? {
            OR: [
              { receipt_number: { contains: search, mode: "insensitive" } },
              { transaction_reference: { contains: search, mode: "insensitive" } },
              { members: { member_number: { contains: search, mode: "insensitive" } } },
              { members: { first_name: { contains: search, mode: "insensitive" } } },
              { members: { last_name: { contains: search, mode: "insensitive" } } },
            ],
          }
        : {}),
    };

    const [totalItems, rows] = await Promise.all([
      prisma.payment_receipts.count({ where }),
      prisma.payment_receipts.findMany({
        where,
        include: {
          branches: { select: { name: true } },
          members: { select: { member_number: true, first_name: true, last_name: true } },
        },
        orderBy: { issued_at: "desc" },
        skip: (data.page - 1) * data.pageSize,
        take: data.pageSize,
      }),
    ]);

    const totalPages = Math.max(1, Math.ceil(totalItems / data.pageSize));
    return {
      items: rows.map((r) => ({
        id: r.id,
        receiptNumber: r.receipt_number,
        paymentId: r.payment_id,
        invoiceId: r.invoice_id,
        memberId: r.member_id,
        memberName: `${r.members.first_name} ${r.members.last_name}`.trim() || r.members.member_number,
        memberNumber: r.members.member_number,
        branchName: r.branches.name,
        amount: r.amount.toFixed(2),
        currencyCode: r.currency_code,
        paymentMethodName: r.payment_method_name,
        receivedByName: r.received_by_name,
        issuedAt: r.issued_at.toISOString(),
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

export const getReceiptDetailsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid().optional(), receiptId: z.string().uuid() }).strict().parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();

    const r = await prisma.payment_receipts.findFirst({
      where: { id: data.receiptId, organization_id: orgId },
      include: {
        invoices: { select: { id: true, invoice_number: true } },
        payments: { select: { id: true, payment_number: true, status: true } },
      },
    });
    if (!r) throw AppError.notFound("Payment receipt");
    await requirePermission(session, orgId, "receipts.view_details", r.branch_id);

    return {
      id: r.id,
      receiptNumber: r.receipt_number,
      amount: r.amount.toFixed(2),
      currencyCode: r.currency_code,
      paymentMethodCode: r.payment_method_code,
      paymentMethodName: r.payment_method_name,
      transactionReference: r.transaction_reference,
      paymentDate: r.payment_date.toISOString(),
      issuedAt: r.issued_at.toISOString(),
      receivedByName: r.received_by_name,
      confirmedByName: r.confirmed_by_name,
      sellerSnapshot: r.seller_snapshot as Record<string, string | number | boolean | null>,
      buyerSnapshot: r.buyer_snapshot as Record<string, string | number | boolean | null>,
      invoice: { id: r.invoices.id, invoiceNumber: r.invoices.invoice_number },
      payment: { id: r.payments.id, paymentNumber: r.payments.payment_number, status: r.payments.status },
    };
  });
