import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { Prisma } from "@/server/db/generated/prisma/client";
import { AppError } from "@/lib/errors";
import { getPrisma } from "@/server/db/client";
import { checkUserPermission, requireActiveSession, requirePermission } from "@/server/auth/authorization";
import { resolveActiveOrgId } from "@/server/auth/context";
import { getRequestMeta } from "@/server/auth/cookies";
import { logAuditEvent, logSecurityEvent } from "@/server/lib/audit";
import { enforceRateLimit, RATE_LIMITS } from "@/server/lib/rate-limit";
import { buildCsvDocument, moneyEq } from "@/server/finance/money";
import {
  buildPaymentProofPath,
  createPrivateSignedUrl,
  decodeBase64File,
  PAYMENT_PROOF_BUCKET,
  removePrivateMemberFile,
  uploadPrivateMemberFile,
  validatePaymentProofUpload,
} from "@/server/supabase/storage";
import {
  cancelPaymentSchema,
  listPaymentsSchema,
  recordPaymentSchema,
  refundPaymentSchema,
  verifyPaymentSchema,
} from "@/features/payments/schemas";
import type { PaginatedResult } from "@/types/api";

export interface PaymentSummaryRow {
  id: string;
  paymentNumber: string;
  memberId: string;
  memberNumber: string;
  memberName: string;
  subscriptionId: string;
  subscriptionNumber: string;
  branchId: string;
  branchName: string;
  methodName: string;
  methodCode: string;
  amount: string;
  currencyCode: string;
  status: string;
  transactionReference: string | null;
  transferBankName: string | null;
  transferDate: string | null;
  hasProof: boolean;
  receivedById: string;
  receivedByName: string;
  verifiedByName: string | null;
  paymentDate: string;
  submittedAt: string | null;
  invoiceId: string | null;
  invoiceNumber: string | null;
  receiptId: string | null;
  receiptNumber: string | null;
}

export const listPaymentMethodsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid().optional() }).strict().parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const allowed =
      session.isPlatformAdmin ||
      (await checkUserPermission(session.userId, orgId, "payments.view")).allowed ||
      (await checkUserPermission(session.userId, orgId, "payments.create")).allowed;
    if (!allowed) throw AppError.forbidden("You do not have permission to view payment methods.");

    const prisma = getPrisma();
    const rows = await prisma.payment_methods.findMany({
      where: { organization_id: orgId, is_active: true },
      orderBy: { sort_order: "asc" },
    });

    return rows.map((m) => ({
      id: m.id,
      code: m.code,
      name: m.name,
      requiresVerification: m.requires_verification,
      requiresReference: m.requires_reference,
    }));
  });

export const listPaymentsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => listPaymentsSchema.parse(input ?? {}))
  .handler(async ({ data }): Promise<PaginatedResult<PaymentSummaryRow>> => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "payments.view", data.branchId ?? null);

    const prisma = getPrisma();
    const search = data.search?.trim();
    const where: Prisma.paymentsWhereInput = {
      organization_id: orgId,
      ...(data.branchId ? { branch_id: data.branchId } : {}),
      ...(data.memberId ? { member_id: data.memberId } : {}),
      ...(data.subscriptionId ? { subscription_id: data.subscriptionId } : {}),
      ...(data.status ? { status: data.status } : {}),
      ...(data.paymentMethodId ? { payment_method_id: data.paymentMethodId } : {}),
      ...(data.receivedBy ? { received_by: data.receivedBy } : {}),
      ...(data.dateFrom || data.dateTo
        ? {
            payment_date: {
              ...(data.dateFrom ? { gte: new Date(`${data.dateFrom}T00:00:00.000Z`) } : {}),
              ...(data.dateTo ? { lte: new Date(`${data.dateTo}T23:59:59.999Z`) } : {}),
            },
          }
        : {}),
      ...(search
        ? {
            OR: [
              { payment_number: { contains: search, mode: "insensitive" } },
              { transaction_reference: { contains: search, mode: "insensitive" } },
              { members: { member_number: { contains: search, mode: "insensitive" } } },
              { members: { first_name: { contains: search, mode: "insensitive" } } },
              { members: { last_name: { contains: search, mode: "insensitive" } } },
              { membership_subscriptions: { subscription_number: { contains: search, mode: "insensitive" } } },
            ],
          }
        : {}),
    };

    const orderBy: Prisma.paymentsOrderByWithRelationInput = {
      [data.sortBy]: data.sortDir,
    };

    const [totalItems, rows] = await Promise.all([
      prisma.payments.count({ where }),
      prisma.payments.findMany({
        where,
        include: {
          members: { select: { id: true, member_number: true, first_name: true, last_name: true } },
          membership_subscriptions: { select: { id: true, subscription_number: true } },
          branches: { select: { id: true, name: true } },
          payment_methods: { select: { name: true, code: true } },
          app_users_payments_received_byToapp_users: { select: { full_name: true } },
          app_users_payments_verified_byToapp_users: { select: { full_name: true } },
          invoices: { select: { id: true, invoice_number: true }, take: 1 },
          payment_receipts: { select: { id: true, receipt_number: true }, take: 1 },
        },
        orderBy,
        skip: (data.page - 1) * data.pageSize,
        take: data.pageSize,
      }),
    ]);

    const totalPages = Math.max(1, Math.ceil(totalItems / data.pageSize));
    return {
      items: rows.map((p) => ({
        id: p.id,
        paymentNumber: p.payment_number,
        memberId: p.member_id,
        memberNumber: p.members.member_number,
        memberName: `${p.members.first_name} ${p.members.last_name}`.trim() || p.members.member_number,
        subscriptionId: p.subscription_id,
        subscriptionNumber: p.membership_subscriptions.subscription_number,
        branchId: p.branch_id,
        branchName: p.branches.name,
        methodName: p.payment_methods.name,
        methodCode: p.payment_methods.code,
        amount: p.amount.toFixed(2),
        currencyCode: p.currency_code,
        status: p.status,
        transactionReference: p.transaction_reference,
        transferBankName: p.transfer_bank_name,
        transferDate: p.transfer_date ? p.transfer_date.toISOString().slice(0, 10) : null,
        hasProof: Boolean(p.proof_storage_path),
        receivedById: p.received_by,
        receivedByName: p.app_users_payments_received_byToapp_users.full_name,
        verifiedByName: p.app_users_payments_verified_byToapp_users?.full_name ?? null,
        paymentDate: p.payment_date.toISOString(),
        submittedAt: p.submitted_at?.toISOString() ?? null,
        invoiceId: p.invoices[0]?.id ?? null,
        invoiceNumber: p.invoices[0]?.invoice_number ?? null,
        receiptId: p.payment_receipts[0]?.id ?? null,
        receiptNumber: p.payment_receipts[0]?.receipt_number ?? null,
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

export const getPaymentDetailsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid().optional(), paymentId: z.string().uuid() }).strict().parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();

    const p = await prisma.payments.findFirst({
      where: { id: data.paymentId, organization_id: orgId },
      include: {
        members: { select: { id: true, member_number: true, first_name: true, last_name: true, primary_phone: true } },
        membership_subscriptions: {
          include: { membership_plans: { select: { name: true, plan_code: true } } },
        },
        branches: { select: { id: true, name: true } },
        payment_methods: { select: { id: true, name: true, code: true, requires_verification: true } },
        cash_shifts: {
          select: { id: true, shift_number: true, cash_registers: { select: { name: true, register_code: true } } },
        },
        app_users_payments_received_byToapp_users: { select: { full_name: true } },
        app_users_payments_verified_byToapp_users: { select: { full_name: true } },
        app_users_payments_rejected_byToapp_users: { select: { full_name: true } },
        invoices: { select: { id: true, invoice_number: true, status: true }, take: 1 },
        payment_receipts: { select: { id: true, receipt_number: true }, take: 1 },
        payment_refunds: {
          include: { app_users: { select: { full_name: true } } },
          orderBy: { processed_at: "desc" },
        },
        refund_requests: {
          orderBy: { created_at: "desc" },
          select: { id: true, request_number: true, requested_amount: true, status: true, reason: true, created_at: true },
        },
      },
    });
    if (!p) throw AppError.notFound("Payment");

    await requirePermission(session, orgId, "payments.view", p.branch_id);

    const proofSignedUrl = p.proof_storage_path
      ? await createPrivateSignedUrl(PAYMENT_PROOF_BUCKET, p.proof_storage_path, 300)
      : null;

    const refundedTotal = p.payment_refunds.reduce((sum, r) => sum + Number(r.amount), 0);

    return {
      id: p.id,
      paymentNumber: p.payment_number,
      status: p.status,
      amount: p.amount.toFixed(2),
      currencyCode: p.currency_code,
      refundedTotal: refundedTotal.toFixed(2),
      refundableRemaining: Math.max(0, Number(p.amount) - refundedTotal).toFixed(2),
      transactionReference: p.transaction_reference,
      transferBankName: p.transfer_bank_name,
      transferAccountLast4: p.transfer_account_last4,
      transferDate: p.transfer_date ? p.transfer_date.toISOString().slice(0, 10) : null,
      proofFileName: p.proof_file_name,
      proofMimeType: p.proof_mime_type,
      proofSignedUrl,
      failureReason: p.failure_reason,
      rejectionReason: p.rejection_reason,
      notes: p.notes,
      paymentDate: p.payment_date.toISOString(),
      submittedAt: p.submitted_at?.toISOString() ?? null,
      verifiedAt: p.verified_at?.toISOString() ?? null,
      rejectedAt: p.rejected_at?.toISOString() ?? null,
      receivedById: p.received_by,
      receivedByName: p.app_users_payments_received_byToapp_users.full_name,
      verifiedByName: p.app_users_payments_verified_byToapp_users?.full_name ?? null,
      rejectedByName: p.app_users_payments_rejected_byToapp_users?.full_name ?? null,
      cashShift: p.cash_shifts
        ? {
            id: p.cash_shifts.id,
            shiftNumber: p.cash_shifts.shift_number,
            registerName: p.cash_shifts.cash_registers.name,
            registerCode: p.cash_shifts.cash_registers.register_code,
          }
        : null,
      invoice: p.invoices[0]
        ? { id: p.invoices[0].id, invoiceNumber: p.invoices[0].invoice_number, status: p.invoices[0].status }
        : null,
      receipt: p.payment_receipts[0]
        ? { id: p.payment_receipts[0].id, receiptNumber: p.payment_receipts[0].receipt_number }
        : null,
      member: {
        id: p.members.id,
        memberNumber: p.members.member_number,
        fullName: `${p.members.first_name} ${p.members.last_name}`.trim() || p.members.member_number,
        primaryPhone: p.members.primary_phone,
      },
      subscription: {
        id: p.membership_subscriptions.id,
        subscriptionNumber: p.membership_subscriptions.subscription_number,
        planName: p.membership_subscriptions.membership_plans.name,
        status: p.membership_subscriptions.status,
      },
      branch: {
        id: p.branches.id,
        name: p.branches.name,
      },
      method: {
        id: p.payment_methods.id,
        name: p.payment_methods.name,
        code: p.payment_methods.code,
        requiresVerification: p.payment_methods.requires_verification,
      },
      refunds: p.payment_refunds.map((r) => ({
        id: r.id,
        refundNumber: r.refund_number,
        amount: r.amount.toFixed(2),
        currencyCode: r.currency_code,
        reason: r.reason,
        referenceNumber: r.reference_number,
        processedByName: r.app_users.full_name,
        processedAt: r.processed_at.toISOString(),
      })),
      refundRequests: p.refund_requests.map((rr) => ({
        id: rr.id,
        requestNumber: rr.request_number,
        requestedAmount: rr.requested_amount.toFixed(2),
        status: rr.status,
        reason: rr.reason,
        createdAt: rr.created_at.toISOString(),
      })),
    };
  });

/**
 * Record a FULL subscription payment atomically:
 * - Cash -> validates open shift & responsible employee -> completes -> activates -> Invoice + Receipt
 * - Bank Transfer -> uploads validated proof -> awaiting_verification (NO invoice/receipt/activation)
 */
export const recordPaymentFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => recordPaymentSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    enforceRateLimit(`payment_record:${session.userId}`, RATE_LIMITS.paymentRecord);
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();
    const meta = getRequestMeta();

    const [sub, method, finSettings, currency] = await Promise.all([
      prisma.membership_subscriptions.findFirst({
        where: { id: data.subscriptionId, organization_id: orgId },
      }),
      prisma.payment_methods.findFirst({
        where: { id: data.paymentMethodId, organization_id: orgId, is_active: true },
      }),
      prisma.financial_settings.findUnique({ where: { organization_id: orgId } }),
      prisma.currencies.findUnique({ where: { code: data.currencyCode } }),
    ]);

    if (!sub) throw AppError.notFound("Subscription");
    if (!method) throw AppError.notFound("Active payment method");
    if (!currency || !currency.is_active) throw AppError.validation(`Unsupported currency: ${data.currencyCode}.`);
    if (currency.decimal_places > 2) {
      throw AppError.validation(`Currency ${currency.code} (${currency.decimal_places} decimals) is not yet enabled in V1.`);
    }

    await requirePermission(session, orgId, "payments.create", sub.branch_id);

    if (sub.status !== "pending_payment") {
      throw AppError.validation(`Subscription is not awaiting payment (current: '${sub.status}').`);
    }
    if (data.currencyCode !== sub.currency_code) {
      throw AppError.validation(
        `Payment currency (${data.currencyCode}) must match subscription currency (${sub.currency_code}).`,
      );
    }
    if (!moneyEq(data.amount, sub.final_price.toFixed(2))) {
      await logSecurityEvent({
        organizationId: orgId,
        branchId: sub.branch_id,
        actorUserId: session.userId,
        eventType: "payment_tamper_attempt",
        severity: "high",
        metadata: {
          subscriptionId: sub.id,
          expected: sub.final_price.toFixed(2),
          submitted: data.amount,
        },
        ...meta,
      });
      throw AppError.validation(
        `Full payment required: expected ${sub.final_price.toFixed(2)} ${sub.currency_code}. Partial payments are not permitted.`,
      );
    }

    if (method.code === "cash") {
      const res = await prisma.$transaction(async (tx) => {
        const rows = await tx.$queryRaw<
          Array<{
            payment_id: string;
            payment_number: string;
            payment_status: string;
            subscription_status: string;
            invoice_id: string | null;
            invoice_number: string | null;
            receipt_id: string | null;
            receipt_number: string | null;
            replayed: boolean;
          }>
        >`
          SELECT * FROM app_security.record_cash_payment_atomic(
            ${orgId}::uuid,
            ${sub.id}::uuid,
            ${data.cashShiftId ?? null}::uuid,
            ${sub.final_price.toFixed(2)}::numeric,
            ${sub.currency_code}::char(3),
            ${session.userId}::uuid,
            ${data.notes ?? null}::text,
            ${data.idempotencyKey}::text,
            ${meta.requestId ?? null}::text
          )
        `;
        const row = rows[0];
        if (!row) throw AppError.internal("Failed to record cash payment.");

        if (!row.replayed) {
          await logAuditEvent(
            {
              organizationId: orgId,
              branchId: sub.branch_id,
              actorUserId: session.userId,
              action: "payment.cash_completed",
              entityType: "payment",
              entityId: row.payment_id,
              ...meta,
            },
            tx,
          );
        }
        return row;
      });

      return {
        id: res.payment_id,
        paymentNumber: res.payment_number,
        status: res.payment_status,
        subscriptionStatus: res.subscription_status,
        invoiceId: res.invoice_id,
        invoiceNumber: res.invoice_number,
        receiptId: res.receipt_id,
        receiptNumber: res.receipt_number,
        replayed: res.replayed,
      };
    }

    if (method.code === "bank_transfer") {
      const ref = data.transactionReference?.trim() ?? "";
      if (ref.length < 3) {
        throw AppError.validation("Bank transfer reference is required.");
      }

      const requireProof = finSettings?.require_transfer_proof ?? true;
      let proofPath: string | null = null;
      let proofFileName: string | null = null;
      let proofMimeType: string | null = null;
      let proofSizeBytes: number | null = null;

      if (data.proof) {
        enforceRateLimit(`proof_upload:${session.userId}`, RATE_LIMITS.proofUpload);
        const bytes = decodeBase64File(data.proof.base64Data);
        const validated = validatePaymentProofUpload(data.proof.fileName, data.proof.mimeType, bytes);
        proofPath = buildPaymentProofPath(orgId, sub.id, validated.extension);
        await uploadPrivateMemberFile({
          bucket: PAYMENT_PROOF_BUCKET,
          objectPath: proofPath,
          bytes: validated.bytes,
          mimeType: validated.mimeType,
        });
        proofFileName = validated.safeFileName;
        proofMimeType = validated.mimeType;
        proofSizeBytes = validated.bytes.byteLength;
      } else if (requireProof) {
        throw AppError.validation("Supporting transfer proof upload (JPEG, PNG, WebP, or PDF) is required.");
      }

      try {
        const res = await prisma.$transaction(async (tx) => {
          const rows = await tx.$queryRaw<
            Array<{
              payment_id: string;
              payment_number: string;
              payment_status: string;
              replayed: boolean;
            }>
          >`
            SELECT * FROM app_security.submit_bank_transfer_payment(
              ${orgId}::uuid,
              ${sub.id}::uuid,
              ${sub.final_price.toFixed(2)}::numeric,
              ${sub.currency_code}::char(3),
              ${ref}::text,
              ${data.transferBankName ?? null}::text,
              ${data.transferAccountLast4 ?? null}::text,
              ${data.transferDate ? data.transferDate : null}::date,
              ${proofPath}::text,
              ${proofFileName}::text,
              ${proofMimeType}::text,
              ${proofSizeBytes}::integer,
              ${session.userId}::uuid,
              ${data.notes ?? null}::text,
              ${data.idempotencyKey}::text
            )
          `;
          const row = rows[0];
          if (!row) throw AppError.internal("Failed to submit bank transfer.");

          if (!row.replayed) {
            await logAuditEvent(
              {
                organizationId: orgId,
                branchId: sub.branch_id,
                actorUserId: session.userId,
                action: "payment.bank_transfer_submitted",
                entityType: "payment",
                entityId: row.payment_id,
                ...meta,
              },
              tx,
            );
          }
          return row;
        });

        return {
          id: res.payment_id,
          paymentNumber: res.payment_number,
          status: res.payment_status,
          subscriptionStatus: sub.status,
          invoiceId: null,
          invoiceNumber: null,
          receiptId: null,
          receiptNumber: null,
          replayed: res.replayed,
        };
      } catch (err) {
        if (proofPath) await removePrivateMemberFile(PAYMENT_PROOF_BUCKET, proofPath);
        const msg = err instanceof Error ? err.message : "";
        if (msg.includes("Duplicate payment transfer reference")) {
          await logSecurityEvent({
            organizationId: orgId,
            branchId: sub.branch_id,
            actorUserId: session.userId,
            eventType: "duplicate_transfer_reference",
            severity: "medium",
            metadata: { subscriptionId: sub.id, reference: ref },
            ...meta,
          });
          throw AppError.validation("A payment with this bank transfer reference already exists.");
        }
        throw err;
      }
    }

    throw AppError.validation(`Payment method '${method.name}' is not enabled in V1.`);
  });

/**
 * Verify or reject a pending bank transfer with strict Separation of Duties.
 */
export const verifyPaymentFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => verifyPaymentSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();
    const meta = getRequestMeta();

    const payment = await prisma.payments.findFirst({
      where: { id: data.paymentId, organization_id: orgId },
    });
    if (!payment) throw AppError.notFound("Payment");

    const requiredPerm =
      data.decision === "confirm" ? "payments.verify_bank_transfer" : "payments.reject_bank_transfer";
    const hasGranular =
      session.isPlatformAdmin ||
      (await checkUserPermission(session.userId, orgId, requiredPerm, payment.branch_id)).allowed ||
      (await checkUserPermission(session.userId, orgId, "payments.verify", payment.branch_id)).allowed;
    if (!hasGranular) {
      throw AppError.forbidden("You do not have permission to verify or reject bank transfers.");
    }

    if (!["awaiting_verification", "pending"].includes(payment.status)) {
      throw AppError.validation(`Only pending/awaiting_verification payments can be reviewed (current: '${payment.status}').`);
    }

    try {
      return await prisma.$transaction(async (tx) => {
        if (data.decision === "confirm") {
          const res = await tx.$queryRaw<
            Array<{
              payment_status: string;
              subscription_status: string;
              invoice_id: string | null;
              invoice_number: string | null;
              receipt_id: string | null;
              receipt_number: string | null;
              replayed: boolean;
            }>
          >`
            SELECT * FROM app_security.verify_bank_transfer_payment(
              ${orgId}::uuid,
              ${payment.id}::uuid,
              ${session.userId}::uuid,
              ${data.reason ?? null}::text,
              ${meta.requestId ?? null}::text
            )
          `;
          if (!res[0]?.replayed) {
            await logAuditEvent(
              {
                organizationId: orgId,
                branchId: payment.branch_id,
                actorUserId: session.userId,
                action: "payment.bank_transfer_verified",
                entityType: "payment",
                entityId: payment.id,
                ...meta,
              },
              tx,
            );
          }
          return {
            paymentStatus: res[0]?.payment_status ?? "completed",
            subscriptionStatus: res[0]?.subscription_status ?? "active",
            invoiceId: res[0]?.invoice_id ?? null,
            invoiceNumber: res[0]?.invoice_number ?? null,
            receiptId: res[0]?.receipt_id ?? null,
            receiptNumber: res[0]?.receipt_number ?? null,
          };
        }

        const reason = data.reason?.trim() ?? "";
        if (reason.length < 3) {
          throw AppError.validation("A rejection reason (at least 3 characters) is required.");
        }
        const res = await tx.$queryRaw<Array<{ payment_status: string; subscription_status: string }>>`
          SELECT * FROM app_security.reject_bank_transfer_payment(
            ${orgId}::uuid,
            ${payment.id}::uuid,
            ${session.userId}::uuid,
            ${reason}::text
          )
        `;
        await logAuditEvent(
          {
            organizationId: orgId,
            branchId: payment.branch_id,
            actorUserId: session.userId,
            action: "payment.bank_transfer_rejected",
            entityType: "payment",
            entityId: payment.id,
            changes: [{ fieldName: "rejection_reason", newValue: reason }],
            ...meta,
          },
          tx,
        );
        return {
          paymentStatus: res[0]?.payment_status ?? "rejected",
          subscriptionStatus: res[0]?.subscription_status ?? "pending_payment",
          invoiceId: null,
          invoiceNumber: null,
          receiptId: null,
          receiptNumber: null,
        };
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      if (msg.includes("Separation of duties violation")) {
        await logSecurityEvent({
          organizationId: orgId,
          branchId: payment.branch_id,
          actorUserId: session.userId,
          eventType: "bank_transfer_sod_violation",
          severity: "high",
          metadata: { paymentId: payment.id, decision: data.decision },
          ...meta,
        });
        throw AppError.forbidden("Separation of duties: you cannot confirm or reject a bank transfer you recorded.");
      }
      throw err;
    }
  });

export const cancelPendingPaymentFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => cancelPaymentSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();
    const meta = getRequestMeta();

    const payment = await prisma.payments.findFirst({
      where: { id: data.paymentId, organization_id: orgId },
    });
    if (!payment) throw AppError.notFound("Payment");
    await requirePermission(session, orgId, "payments.cancel", payment.branch_id);

    if (!["pending", "awaiting_verification"].includes(payment.status)) {
      throw AppError.validation(`Only unconfirmed payments can be cancelled (current: '${payment.status}').`);
    }

    await prisma.$transaction(async (tx) => {
      await tx.payments.update({
        where: { id: payment.id },
        data: {
          status: "cancelled",
          cancelled_by: session.userId,
          cancelled_at: new Date(),
          cancellation_reason: data.reason,
        },
      });
      await logAuditEvent(
        {
          organizationId: orgId,
          branchId: payment.branch_id,
          actorUserId: session.userId,
          action: "payment.cancelled",
          entityType: "payment",
          entityId: payment.id,
          changes: [{ fieldName: "cancellation_reason", newValue: data.reason }],
          ...meta,
        },
        tx,
      );
    });

    return { paymentStatus: "cancelled" as const };
  });

/**
 * Legacy-compatible refund entry point — delegates strictly to tracked `refund_requests`
 * with ZERO platform_super_admin approval bypass.
 */
export const refundPaymentFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => refundPaymentSchema.parse(input))
  .handler(async ({ data }) => {
    const { createRefundRequestFn } = await import("./refunds");
    return createRefundRequestFn({ data });
  });

export const exportPaymentsCsvFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => listPaymentsSchema.omit({ page: true, pageSize: true }).parse(input ?? {}))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    enforceRateLimit(`financial_export:${session.userId}`, RATE_LIMITS.financialExport);
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "payments.export", data.branchId ?? null);
    const prisma = getPrisma();
    const meta = getRequestMeta();

    const rows = await prisma.payments.findMany({
      where: {
        organization_id: orgId,
        ...(data.branchId ? { branch_id: data.branchId } : {}),
        ...(data.status ? { status: data.status } : {}),
        ...(data.paymentMethodId ? { payment_method_id: data.paymentMethodId } : {}),
        ...(data.dateFrom || data.dateTo
          ? {
              payment_date: {
                ...(data.dateFrom ? { gte: new Date(`${data.dateFrom}T00:00:00.000Z`) } : {}),
                ...(data.dateTo ? { lte: new Date(`${data.dateTo}T23:59:59.999Z`) } : {}),
              },
            }
          : {}),
      },
      include: {
        members: { select: { member_number: true, first_name: true, last_name: true } },
        branches: { select: { name: true } },
        payment_methods: { select: { name: true } },
        membership_subscriptions: { select: { subscription_number: true } },
        app_users_payments_received_byToapp_users: { select: { full_name: true } },
        app_users_payments_verified_byToapp_users: { select: { full_name: true } },
      },
      orderBy: { payment_date: "desc" },
      take: 5000,
    });

    await logSecurityEvent({
      organizationId: orgId,
      branchId: data.branchId ?? null,
      actorUserId: session.userId,
      eventType: "financial_export",
      severity: "info",
      metadata: { dataset: "payments", rowCount: rows.length },
      ...meta,
    });

    const csv = buildCsvDocument(
      [
        "Payment #",
        "Date",
        "Member #",
        "Member Name",
        "Branch",
        "Subscription #",
        "Method",
        "Reference",
        "Amount",
        "Currency",
        "Status",
        "Recorded By",
        "Confirmed By",
      ],
      rows.map((p) => [
        p.payment_number,
        p.payment_date.toISOString(),
        p.members.member_number,
        `${p.members.first_name} ${p.members.last_name}`.trim(),
        p.branches.name,
        p.membership_subscriptions.subscription_number,
        p.payment_methods.name,
        p.transaction_reference ?? "",
        p.amount.toFixed(2),
        p.currency_code,
        p.status,
        p.app_users_payments_received_byToapp_users.full_name,
        p.app_users_payments_verified_byToapp_users?.full_name ?? "",
      ]),
    );

    return { fileName: `payments-export-${new Date().toISOString().slice(0, 10)}.csv`, csv };
  });
