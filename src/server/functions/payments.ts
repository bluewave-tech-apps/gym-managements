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
import { hashCanonicalJson } from "@/server/lib/security";
import { generateReferenceCode } from "@/server/memberships/codes";
import { moneyEquals } from "@/server/memberships/pricing";
import {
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
  paymentDate: string;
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
    const where: Prisma.paymentsWhereInput = {
      organization_id: orgId,
      ...(data.branchId ? { branch_id: data.branchId } : {}),
      ...(data.memberId ? { member_id: data.memberId } : {}),
      ...(data.subscriptionId ? { subscription_id: data.subscriptionId } : {}),
      ...(data.status ? { status: data.status } : {}),
      ...(data.paymentMethodId ? { payment_method_id: data.paymentMethodId } : {}),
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
        },
        orderBy: { payment_date: "desc" },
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
        paymentDate: p.payment_date.toISOString(),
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
        payment_methods: { select: { name: true, code: true, requires_verification: true } },
        app_users_payments_received_byToapp_users: { select: { full_name: true } },
        app_users_payments_verified_byToapp_users: { select: { full_name: true } },
        payment_refunds: {
          include: { app_users: { select: { full_name: true } } },
          orderBy: { processed_at: "desc" },
        },
      },
    });
    if (!p) throw AppError.notFound("Payment");

    await requirePermission(session, orgId, "payments.view", p.branch_id);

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
      failureReason: p.failure_reason,
      notes: p.notes,
      paymentDate: p.payment_date.toISOString(),
      verifiedAt: p.verified_at?.toISOString() ?? null,
      receivedByName: p.app_users_payments_received_byToapp_users.full_name,
      verifiedByName: p.app_users_payments_verified_byToapp_users?.full_name ?? null,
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
    };
  });

/**
 * Record a FULL subscription payment with idempotency.
 * Methods requiring verification (Bank Transfer, InstaPay) are FORCED to `pending`.
 */
export const recordPaymentFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => recordPaymentSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    enforceRateLimit(`payment_record:${session.userId}`, RATE_LIMITS.paymentRecord);
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();
    const meta = getRequestMeta();

    // Idempotent replay check
    const existing = await prisma.payments.findFirst({
      where: { organization_id: orgId, idempotency_key: data.idempotencyKey },
      include: { membership_subscriptions: { select: { status: true } } },
    });
    if (existing) {
      return {
        id: existing.id,
        paymentNumber: existing.payment_number,
        status: existing.status,
        subscriptionStatus: existing.membership_subscriptions.status,
        replayed: true,
      };
    }

    const [sub, method, settings] = await Promise.all([
      prisma.membership_subscriptions.findFirst({
        where: { id: data.subscriptionId, organization_id: orgId },
      }),
      prisma.payment_methods.findFirst({
        where: { id: data.paymentMethodId, organization_id: orgId, is_active: true },
      }),
      prisma.membership_settings.findUnique({ where: { organization_id: orgId } }),
    ]);

    if (!sub) throw AppError.notFound("Subscription");
    if (!method) throw AppError.notFound("Active payment method");

    await requirePermission(session, orgId, "payments.create", sub.branch_id);

    if (sub.status !== "pending_payment") {
      throw AppError.validation(`Subscription is not awaiting payment (current: '${sub.status}').`);
    }

    if (data.currencyCode !== sub.currency_code) {
      throw AppError.validation(
        `Payment currency (${data.currencyCode}) must match subscription currency (${sub.currency_code}).`,
      );
    }

    if (!moneyEquals(data.amount, sub.final_price.toFixed(2))) {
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

    if (method.requires_reference && (!data.transactionReference || data.transactionReference.trim().length < 3)) {
      throw AppError.validation(`Transaction reference is required for ${method.name}.`);
    }

    // Security invariant: bank_transfer / instapay ALWAYS stay pending until verified.
    const canCompleteImmediately = data.markCompleted && !method.requires_verification;
    if (canCompleteImmediately) {
      const canVerify =
        session.isPlatformAdmin ||
        (await checkUserPermission(session.userId, orgId, "payments.verify", sub.branch_id)).allowed;
      if (!canVerify && method.code !== "cash") {
        throw AppError.forbidden("You do not have permission to verify payments immediately.");
      }
    }

    const paymentNumber = generateReferenceCode(settings?.payment_code_prefix ?? "PAY");

    return prisma.$transaction(async (tx) => {
      const created = await tx.payments.create({
        data: {
          organization_id: orgId,
          payment_number: paymentNumber,
          member_id: sub.member_id,
          subscription_id: sub.id,
          branch_id: sub.branch_id,
          payment_method_id: method.id,
          amount: sub.final_price.toFixed(2),
          currency_code: sub.currency_code,
          status: "pending",
          transaction_reference: data.transactionReference?.trim() || null,
          received_by: session.userId,
          idempotency_key: data.idempotencyKey,
          notes: data.notes ?? null,
        },
      });

      let finalPaymentStatus = "pending";
      let finalSubStatus = sub.status;

      if (canCompleteImmediately) {
        const res = await tx.$queryRaw<
          Array<{
            payment_id: string;
            payment_status: string;
            subscription_id: string;
            subscription_status: string;
          }>
        >`
          SELECT * FROM app_security.complete_payment_and_activate(
            ${orgId}::uuid,
            ${created.id}::uuid,
            ${session.userId}::uuid
          )
        `;
        if (res[0]) {
          finalPaymentStatus = res[0].payment_status;
          finalSubStatus = res[0].subscription_status;
        }
      }

      await logAuditEvent(
        {
          organizationId: orgId,
          branchId: sub.branch_id,
          actorUserId: session.userId,
          action: canCompleteImmediately ? "payment.completed" : "payment.recorded_pending",
          entityType: "payment",
          entityId: created.id,
          ...meta,
        },
        tx,
      );

      return {
        id: created.id,
        paymentNumber: created.payment_number,
        status: finalPaymentStatus,
        subscriptionStatus: finalSubStatus,
        replayed: false,
      };
    });
  });

/**
 * Verify or reject a pending payment (e.g. Bank Transfer / InstaPay).
 * Confirmation atomically activates or schedules the subscription via DB helper.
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

    await requirePermission(session, orgId, "payments.verify", payment.branch_id);

    if (payment.status !== "pending") {
      throw AppError.validation(`Only pending payments can be verified (current: '${payment.status}').`);
    }

    return prisma.$transaction(async (tx) => {
      if (data.decision === "confirm") {
        const res = await tx.$queryRaw<
          Array<{
            payment_id: string;
            payment_status: string;
            subscription_id: string;
            subscription_status: string;
          }>
        >`
          SELECT * FROM app_security.complete_payment_and_activate(
            ${orgId}::uuid,
            ${payment.id}::uuid,
            ${session.userId}::uuid
          )
        `;
        await logAuditEvent(
          {
            organizationId: orgId,
            branchId: payment.branch_id,
            actorUserId: session.userId,
            action: "payment.verified_completed",
            entityType: "payment",
            entityId: payment.id,
            ...meta,
          },
          tx,
        );
        return {
          paymentStatus: res[0]?.payment_status ?? "completed",
          subscriptionStatus: res[0]?.subscription_status ?? "active",
        };
      }

      const reason = data.reason?.trim() || "Payment verification rejected";
      await tx.payments.update({
        where: { id: payment.id },
        data: {
          status: "failed",
          failure_reason: reason,
          verified_by: session.userId,
          verified_at: new Date(),
        },
      });

      await tx.notifications.createMany({
        data: [
          {
            organization_id: orgId,
            branch_id: payment.branch_id,
            definition_code: "payment.failed",
            member_id: payment.member_id,
            entity_type: "payment",
            entity_id: payment.id,
            channel: "in_app",
            payload: { payment_number: payment.payment_number, reason },
            dedupe_key: `payment.failed:${payment.id}`,
          },
        ],
        skipDuplicates: true,
      });

      await logAuditEvent(
        {
          organizationId: orgId,
          branchId: payment.branch_id,
          actorUserId: session.userId,
          action: "payment.verified_rejected",
          entityType: "payment",
          entityId: payment.id,
          ...meta,
        },
        tx,
      );

      return { paymentStatus: "failed", subscriptionStatus: "pending_payment" };
    });
  });

/**
 * Refund a completed payment through maker-checker `approval_policies` when enabled (Q2: A).
 * Direct execution inserts immutable `payment_refunds` via `app_security.process_payment_refund`.
 */
export const refundPaymentFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => refundPaymentSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();
    const meta = getRequestMeta();

    const payment = await prisma.payments.findFirst({
      where: { id: data.paymentId, organization_id: orgId },
      include: { payment_refunds: true },
    });
    if (!payment) throw AppError.notFound("Payment");

    await requirePermission(session, orgId, "payments.refund", payment.branch_id);

    if (payment.status !== "completed") {
      throw AppError.validation(`Only completed payments can be refunded (current: '${payment.status}').`);
    }

    const refundedSoFar = payment.payment_refunds.reduce((s, r) => s + Number(r.amount), 0);
    if (refundedSoFar + data.amount > Number(payment.amount)) {
      throw AppError.validation("Refund amount exceeds remaining refundable payment amount.");
    }

    const policy = await prisma.approval_policies.findFirst({
      where: { organization_id: orgId, action_code: "payments.refund", is_active: true },
    });

    const isOwnerBypass = session.isPlatformSuperAdmin;
    if (policy && !isOwnerBypass) {
      const payload = {
        paymentId: payment.id,
        paymentNumber: payment.payment_number,
        amount: data.amount.toFixed(2),
        currencyCode: payment.currency_code,
        reason: data.reason,
        referenceNumber: data.referenceNumber ?? null,
        idempotencyKey: data.idempotencyKey,
      };
      const req = await prisma.approval_requests.create({
        data: {
          organization_id: orgId,
          branch_id: payment.branch_id,
          policy_id: policy.id,
          request_type: "payments.refund",
          entity_type: "payment",
          entity_id: payment.id,
          requested_by: session.userId,
          status: "pending",
          required_levels: policy.approval_levels,
          request_payload: payload,
          original_data_snapshot: payload,
          original_snapshot_hash: hashCanonicalJson(payload),
          reason: data.reason,
          idempotency_key: `refund:${data.idempotencyKey}`,
        },
      });
      await logAuditEvent({
        organizationId: orgId,
        branchId: payment.branch_id,
        actorUserId: session.userId,
        action: "payment.refund_requested",
        entityType: "payment",
        entityId: payment.id,
        approvalRequestId: req.id,
        ...meta,
      });
      return {
        status: "approval_requested" as const,
        approvalRequestId: req.id,
        refundId: null,
        paymentStatus: payment.status,
      };
    }

    const settings = await prisma.membership_settings.findUnique({ where: { organization_id: orgId } });
    const refundNumber = generateReferenceCode(settings?.refund_code_prefix ?? "REF");

    return prisma.$transaction(async (tx) => {
      const res = await tx.$queryRaw<
        Array<{ refund_id: string; payment_status: string; subscription_status: string }>
      >`
        SELECT * FROM app_security.process_payment_refund(
          ${orgId}::uuid,
          ${payment.id}::uuid,
          ${refundNumber}::text,
          ${data.amount.toFixed(2)}::numeric,
          ${payment.currency_code}::char(3),
          ${data.reason}::text,
          ${data.referenceNumber ?? null}::text,
          NULL::uuid,
          ${session.userId}::uuid,
          ${data.idempotencyKey}::text
        )
      `;

      await logAuditEvent(
        {
          organizationId: orgId,
          branchId: payment.branch_id,
          actorUserId: session.userId,
          action: "payment.refunded",
          entityType: "payment",
          entityId: payment.id,
          ...meta,
        },
        tx,
      );

      return {
        status: "refunded" as const,
        approvalRequestId: null,
        refundId: res[0]?.refund_id ?? null,
        paymentStatus: res[0]?.payment_status ?? payment.status,
      };
    });
  });
