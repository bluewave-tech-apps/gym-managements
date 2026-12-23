import { createServerFn } from "@tanstack/react-start";
import type { Prisma } from "@/server/db/generated/prisma/client";
import { AppError } from "@/lib/errors";
import { getPrisma } from "@/server/db/client";
import { checkUserPermission, requireActiveSession, requirePermission } from "@/server/auth/authorization";
import { resolveActiveOrgId } from "@/server/auth/context";
import { getRequestMeta } from "@/server/auth/cookies";
import { logAuditEvent, logSecurityEvent } from "@/server/lib/audit";
import { enforceRateLimit, RATE_LIMITS } from "@/server/lib/rate-limit";
import { hashCanonicalJson } from "@/server/lib/security";
import { buildCsvDocument, fromMinor, toMinor } from "@/server/finance/money";
import {
  createRefundRequestSchema,
  decideRefundRequestSchema,
  listRefundRequestsSchema,
  processRefundRequestSchema,
} from "@/features/finance/schemas";
import type { PaginatedResult } from "@/types/api";

export interface RefundRequestRow {
  id: string;
  requestNumber: string;
  paymentId: string;
  paymentNumber: string;
  invoiceId: string | null;
  invoiceNumber: string | null;
  memberName: string;
  branchName: string;
  methodCode: string;
  methodName: string;
  originalAmount: string;
  requestedAmount: string;
  currencyCode: string;
  reason: string;
  status: string;
  requestedById: string;
  requestedByName: string;
  decidedByName: string | null;
  refundNumber: string | null;
  creditNoteNumber: string | null;
  createdAt: string;
  processedAt: string | null;
}

export const listRefundRequestsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => listRefundRequestsSchema.parse(input ?? {}))
  .handler(async ({ data }): Promise<PaginatedResult<RefundRequestRow>> => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "refunds.view", data.branchId ?? null);

    const prisma = getPrisma();
    const search = data.search?.trim();
    const where: Prisma.refund_requestsWhereInput = {
      organization_id: orgId,
      ...(data.branchId ? { branch_id: data.branchId } : {}),
      ...(data.paymentId ? { payment_id: data.paymentId } : {}),
      ...(data.status ? { status: data.status } : {}),
      ...(search
        ? {
            OR: [
              { request_number: { contains: search, mode: "insensitive" } },
              { payments: { payment_number: { contains: search, mode: "insensitive" } } },
              { members: { first_name: { contains: search, mode: "insensitive" } } },
              { members: { last_name: { contains: search, mode: "insensitive" } } },
            ],
          }
        : {}),
    };

    const [totalItems, rows] = await Promise.all([
      prisma.refund_requests.count({ where }),
      prisma.refund_requests.findMany({
        where,
        include: {
          payments: { select: { payment_number: true, amount: true } },
          invoices: { select: { invoice_number: true } },
          members: { select: { member_number: true, first_name: true, last_name: true } },
          branches: { select: { name: true } },
          payment_methods: { select: { code: true, name: true } },
          app_users_refund_requests_requested_byToapp_users: { select: { full_name: true } },
          app_users_refund_requests_decided_byToapp_users: { select: { full_name: true } },
          payment_refunds_refund_requests_organization_id_refund_idTopayment_refunds: {
            select: {
              refund_number: true,
              credit_notes: { select: { credit_note_number: true }, take: 1 },
            },
          },
        },
        orderBy: { created_at: "desc" },
        skip: (data.page - 1) * data.pageSize,
        take: data.pageSize,
      }),
    ]);

    const totalPages = Math.max(1, Math.ceil(totalItems / data.pageSize));
    return {
      items: rows.map((r) => ({
        id: r.id,
        requestNumber: r.request_number,
        paymentId: r.payment_id,
        paymentNumber: r.payments.payment_number,
        invoiceId: r.invoice_id,
        invoiceNumber: r.invoices?.invoice_number ?? null,
        memberName: `${r.members.first_name} ${r.members.last_name}`.trim() || r.members.member_number,
        branchName: r.branches.name,
        methodCode: r.payment_methods.code,
        methodName: r.payment_methods.name,
        originalAmount: r.payments.amount.toFixed(2),
        requestedAmount: r.requested_amount.toFixed(2),
        currencyCode: r.currency_code,
        reason: r.reason,
        status: r.status,
        requestedById: r.requested_by,
        requestedByName: r.app_users_refund_requests_requested_byToapp_users.full_name,
        decidedByName: r.app_users_refund_requests_decided_byToapp_users?.full_name ?? null,
        refundNumber: r.payment_refunds_refund_requests_organization_id_refund_idTopayment_refunds?.refund_number ?? null,
        creditNoteNumber:
          r.payment_refunds_refund_requests_organization_id_refund_idTopayment_refunds?.credit_notes[0]
            ?.credit_note_number ?? null,
        createdAt: r.created_at.toISOString(),
        processedAt: r.processed_at?.toISOString() ?? null,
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

export const createRefundRequestFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => createRefundRequestSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    enforceRateLimit(`refund_req:${session.userId}`, RATE_LIMITS.refundRequest);
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();
    const meta = getRequestMeta();

    const existing = await prisma.refund_requests.findFirst({
      where: { organization_id: orgId, idempotency_key: data.idempotencyKey },
    });
    if (existing) {
      return {
        status: existing.status === "pending_approval" ? ("approval_requested" as const) : ("created" as const),
        refundRequestId: existing.id,
        requestNumber: existing.request_number,
        approvalRequestId: existing.approval_request_id,
        refundId: existing.refund_id,
        paymentStatus: "completed",
      };
    }

    const [payment, fs] = await Promise.all([
      prisma.payments.findFirst({
        where: { id: data.paymentId, organization_id: orgId },
        include: {
          payment_refunds: true,
          membership_subscriptions: true,
          invoices: { select: { id: true }, take: 1 },
          payment_methods: true,
        },
      }),
      prisma.financial_settings.findUnique({ where: { organization_id: orgId } }),
    ]);
    if (!payment) throw AppError.notFound("Payment");

    const allowed =
      session.isPlatformAdmin ||
      (await checkUserPermission(session.userId, orgId, "refunds.create", payment.branch_id)).allowed ||
      (await checkUserPermission(session.userId, orgId, "payments.refund", payment.branch_id)).allowed;
    if (!allowed) throw AppError.forbidden("You do not have permission to request refunds.");

    if (payment.status !== "completed") {
      throw AppError.validation(`Only completed payments can be refunded (current: '${payment.status}').`);
    }

    if (fs && !fs.refunds_enabled) {
      await logSecurityEvent({
        organizationId: orgId,
        branchId: payment.branch_id,
        actorUserId: session.userId,
        eventType: "refund_policy_violation",
        severity: "medium",
        metadata: { paymentId: payment.id, rule: "refunds_enabled=false" },
        ...meta,
      });
      throw AppError.validation("Refunds are currently disabled by organization financial settings.");
    }

    if (fs && !fs.allow_refund_after_activation && payment.membership_subscriptions.activated_at) {
      throw AppError.validation("Refunds are not allowed after subscription activation.");
    }

    if (fs?.refund_allowed_days !== null && fs?.refund_allowed_days !== undefined) {
      const deadline = payment.payment_date.getTime() + fs.refund_allowed_days * 86_400_000;
      if (Date.now() > deadline) {
        throw AppError.validation(`Refund window (${fs.refund_allowed_days} days) has expired.`);
      }
    }

    if (fs?.max_refundable_amount !== null && fs?.max_refundable_amount !== undefined) {
      if (toMinor(data.amount) > toMinor(fs.max_refundable_amount.toFixed(2))) {
        throw AppError.validation(
          `Requested refund exceeds maximum allowed (${fs.max_refundable_amount.toFixed(2)} ${payment.currency_code}).`,
        );
      }
    }

    const refundedMinor = payment.payment_refunds.reduce((s, r) => s + toMinor(r.amount.toFixed(2)), 0);
    const remainingMinor = toMinor(payment.amount.toFixed(2)) - refundedMinor;
    const reqMinor = toMinor(data.amount);
    if (reqMinor > remainingMinor) {
      throw AppError.validation(
        `Refund exceeds remaining refundable balance (${fromMinor(Math.max(0, remainingMinor))} ${payment.currency_code}).`,
      );
    }

    const methodId = data.paymentMethodId ?? payment.payment_method_id;
    const refundMethod = await prisma.payment_methods.findFirst({
      where: { id: methodId, organization_id: orgId },
    });
    if (!refundMethod) throw AppError.notFound("Refund payment method");
    if (refundMethod.code === "cash" && fs && !fs.allow_cash_refund) {
      throw AppError.validation("Cash refunds are disabled by organization policy.");
    }
    if (refundMethod.code === "bank_transfer" && fs && !fs.allow_bank_transfer_refund) {
      throw AppError.validation("Bank transfer refunds are disabled by organization policy.");
    }

    // Zero platform_super_admin bypass: ALWAYS honor financial_settings approval requirement!
    const needsApproval = fs?.refund_approval_required ?? true;

    return prisma.$transaction(async (tx) => {
      const seqRows = await tx.$queryRaw<Array<{ num: string }>>`
        SELECT app_security.next_document_number(
          ${orgId}::uuid, ${payment.branch_id}::uuid, 'refund_request'::text, now()
        ) AS num
      `;
      const requestNumber = seqRows[0]?.num ?? `RFR-${Date.now()}`;

      const created = await tx.refund_requests.create({
        data: {
          organization_id: orgId,
          branch_id: payment.branch_id,
          request_number: requestNumber,
          payment_id: payment.id,
          invoice_id: payment.invoices[0]?.id ?? null,
          subscription_id: payment.subscription_id,
          member_id: payment.member_id,
          payment_method_id: methodId,
          cash_shift_id: data.cashShiftId ?? null,
          requested_amount: fromMinor(reqMinor),
          currency_code: payment.currency_code,
          reason: data.reason,
          notes: data.notes ?? null,
          reference_number: data.referenceNumber ?? null,
          status: needsApproval ? "pending_approval" : "approved",
          requested_by: session.userId,
          idempotency_key: data.idempotencyKey,
        },
      });

      let approvalRequestId: string | null = null;
      if (needsApproval) {
        const policy = await tx.approval_policies.findFirst({
          where: { organization_id: orgId, action_code: "refunds.approve", is_active: true },
        });
        const payload = {
          refundRequestId: created.id,
          requestNumber,
          paymentId: payment.id,
          paymentNumber: payment.payment_number,
          amount: fromMinor(reqMinor),
          currencyCode: payment.currency_code,
          reason: data.reason,
        };
        const appr = await tx.approval_requests.create({
          data: {
            organization_id: orgId,
            branch_id: payment.branch_id,
            policy_id: policy?.id ?? null,
            request_type: "refunds.approve",
            entity_type: "refund_request",
            entity_id: created.id,
            requested_by: session.userId,
            status: "pending",
            required_levels: fs?.refund_min_approval_levels ?? policy?.approval_levels ?? 1,
            request_payload: payload,
            original_data_snapshot: payload,
            original_snapshot_hash: hashCanonicalJson(payload),
            reason: data.reason,
            idempotency_key: `refund_req:${data.idempotencyKey}`,
          },
        });
        approvalRequestId = appr.id;
        await tx.refund_requests.update({
          where: { id: created.id },
          data: { approval_request_id: appr.id },
        });
      }

      await tx.notifications.createMany({
        data: [
          {
            organization_id: orgId,
            branch_id: payment.branch_id,
            definition_code: "refund.requested",
            member_id: payment.member_id,
            entity_type: "refund_request",
            entity_id: created.id,
            channel: "in_app",
            payload: {
              request_number: requestNumber,
              amount: fromMinor(reqMinor),
              currency_code: payment.currency_code,
            },
            dedupe_key: `refund.requested:${created.id}`,
          },
        ],
        skipDuplicates: true,
      });

      await logAuditEvent(
        {
          organizationId: orgId,
          branchId: payment.branch_id,
          actorUserId: session.userId,
          action: "refund_request.created",
          entityType: "refund_request",
          entityId: created.id,
          approvalRequestId,
          ...meta,
        },
        tx,
      );

      return {
        status: needsApproval ? ("approval_requested" as const) : ("created" as const),
        refundRequestId: created.id,
        requestNumber,
        approvalRequestId,
        refundId: null,
        paymentStatus: payment.status,
      };
    });
  });

export const decideRefundRequestFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => decideRefundRequestSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();
    const meta = getRequestMeta();

    const [req, fs] = await Promise.all([
      prisma.refund_requests.findFirst({ where: { id: data.refundRequestId, organization_id: orgId } }),
      prisma.financial_settings.findUnique({ where: { organization_id: orgId } }),
    ]);
    if (!req) throw AppError.notFound("Refund request");
    await requirePermission(
      session,
      orgId,
      data.decision === "approve" ? "refunds.approve" : "refunds.reject",
      req.branch_id,
    );

    if (!["requested", "pending_approval"].includes(req.status)) {
      throw AppError.validation(`Refund request cannot be decided in status '${req.status}'.`);
    }

    if ((fs?.enforce_refund_sod ?? true) && req.requested_by === session.userId) {
      await logSecurityEvent({
        organizationId: orgId,
        branchId: req.branch_id,
        actorUserId: session.userId,
        eventType: "self_approval_attempt",
        severity: "high",
        metadata: { refundRequestId: req.id, decision: data.decision },
        ...meta,
      });
      throw AppError.forbidden("Separation of duties: you cannot approve or reject your own refund request.");
    }

    const nextStatus = data.decision === "approve" ? "approved" : "rejected";
    await prisma.$transaction(async (tx) => {
      await tx.refund_requests.update({
        where: { id: req.id },
        data: {
          status: nextStatus,
          decided_by: session.userId,
          decided_at: new Date(),
          decision_notes: data.notes?.trim() || null,
        },
      });
      await tx.notifications.createMany({
        data: [
          {
            organization_id: orgId,
            branch_id: req.branch_id,
            definition_code: data.decision === "approve" ? "refund.approved" : "refund.rejected",
            member_id: req.member_id,
            recipient_user_id: req.requested_by,
            entity_type: "refund_request",
            entity_id: req.id,
            channel: "in_app",
            payload: { request_number: req.request_number, reason: data.notes ?? "" },
            dedupe_key: `refund.${nextStatus}:${req.id}`,
          },
        ],
        skipDuplicates: true,
      });
      await logAuditEvent(
        {
          organizationId: orgId,
          branchId: req.branch_id,
          actorUserId: session.userId,
          action: `refund_request.${nextStatus}`,
          entityType: "refund_request",
          entityId: req.id,
          changes: [{ fieldName: "decision_notes", newValue: data.notes ?? null }],
          ...meta,
        },
        tx,
      );
    });

    return { id: req.id, status: nextStatus };
  });

export const processRefundRequestFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => processRefundRequestSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();
    const meta = getRequestMeta();

    const req = await prisma.refund_requests.findFirst({ where: { id: data.refundRequestId, organization_id: orgId } });
    if (!req) throw AppError.notFound("Refund request");
    await requirePermission(session, orgId, "refunds.process", req.branch_id);

    const res = await prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<
        Array<{
          refund_id: string;
          refund_number: string;
          credit_note_id: string | null;
          credit_note_number: string | null;
          payment_status: string;
          invoice_status: string | null;
          subscription_status: string;
          replayed: boolean;
        }>
      >`
        SELECT * FROM app_security.execute_refund_request_atomic(
          ${orgId}::uuid,
          ${req.id}::uuid,
          ${data.cashShiftId ?? req.cash_shift_id ?? null}::uuid,
          ${session.userId}::uuid,
          ${meta.requestId ?? null}::text
        )
      `;
      const row = rows[0];
      if (!row) throw AppError.internal("Failed to process refund request.");
      if (!row.replayed) {
        await logAuditEvent(
          {
            organizationId: orgId,
            branchId: req.branch_id,
            actorUserId: session.userId,
            action: "refund_request.processed",
            entityType: "refund_request",
            entityId: req.id,
            ...meta,
          },
          tx,
        );
      }
      return row;
    });

    return {
      refundId: res.refund_id,
      refundNumber: res.refund_number,
      creditNoteId: res.credit_note_id,
      creditNoteNumber: res.credit_note_number,
      paymentStatus: res.payment_status,
      invoiceStatus: res.invoice_status,
      subscriptionStatus: res.subscription_status,
      replayed: res.replayed,
    };
  });

export const exportRefundsCsvFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => listRefundRequestsSchema.omit({ page: true, pageSize: true }).parse(input ?? {}))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    enforceRateLimit(`financial_export:${session.userId}`, RATE_LIMITS.financialExport);
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "refunds.export", data.branchId ?? null);
    const prisma = getPrisma();
    const meta = getRequestMeta();

    const rows = await prisma.refund_requests.findMany({
      where: {
        organization_id: orgId,
        ...(data.branchId ? { branch_id: data.branchId } : {}),
        ...(data.status ? { status: data.status } : {}),
      },
      include: {
        payments: { select: { payment_number: true } },
        branches: { select: { name: true } },
        members: { select: { first_name: true, last_name: true } },
        payment_refunds_refund_requests_organization_id_refund_idTopayment_refunds: { select: { refund_number: true } },
      },
      orderBy: { created_at: "desc" },
      take: 5000,
    });

    await logSecurityEvent({
      organizationId: orgId,
      branchId: data.branchId ?? null,
      actorUserId: session.userId,
      eventType: "financial_export",
      severity: "info",
      metadata: { dataset: "refunds", rowCount: rows.length },
      ...meta,
    });

    const csv = buildCsvDocument(
      ["Request #", "Payment #", "Refund #", "Branch", "Member", "Amount", "Currency", "Status", "Reason", "Created"],
      rows.map((r) => [
        r.request_number,
        r.payments.payment_number,
        r.payment_refunds_refund_requests_organization_id_refund_idTopayment_refunds?.refund_number ?? "",
        r.branches.name,
        `${r.members.first_name} ${r.members.last_name}`.trim(),
        r.requested_amount.toFixed(2),
        r.currency_code,
        r.status,
        r.reason,
        r.created_at.toISOString(),
      ]),
    );
    return { fileName: `refunds-export-${new Date().toISOString().slice(0, 10)}.csv`, csv };
  });
