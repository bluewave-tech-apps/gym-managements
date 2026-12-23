import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { Prisma } from "@/server/db/generated/prisma/client";
import { AppError } from "@/lib/errors";
import { getPrisma } from "@/server/db/client";
import { requireActiveSession, requirePermission } from "@/server/auth/authorization";
import { resolveActiveOrgId } from "@/server/auth/context";
import { getRequestMeta } from "@/server/auth/cookies";
import { logAuditEvent, logSecurityEvent } from "@/server/lib/audit";
import { hashCanonicalJson } from "@/server/lib/security";
import {
  suggestRefundAmount,
  validateRefundAmountWithinCap,
  type RefundPolicyMode,
} from "@/server/memberships/cancellation";
import { todayInTimezone, toIsoDateString } from "@/server/memberships/dates";
import {
  completeCancellationSchema,
  decideCancellationSchema,
  listCancellationsSchema,
  requestCancellationSchema,
} from "@/features/subscriptions/schemas-extended";
import type { PaginatedResult } from "@/types/api";

export const listCancellationRequestsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => listCancellationsSchema.parse(input ?? {}))
  .handler(async ({ data }): Promise<PaginatedResult<{
    id: string;
    subscriptionId: string;
    subscriptionNumber: string;
    memberName: string;
    branchName: string;
    cancellationType: string;
    status: string;
    refundRequired: boolean;
    refundAmount: string | null;
    currencyCode: string;
    requestedAt: string;
  }>> => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "subscription_cancellations.view", data.branchId ?? null);

    const prisma = getPrisma();
    const where: Prisma.subscription_cancellation_requestsWhereInput = {
      organization_id: orgId,
      ...(data.branchId ? { branch_id: data.branchId } : {}),
      ...(data.subscriptionId ? { subscription_id: data.subscriptionId } : {}),
      ...(data.status ? { status: data.status } : {}),
    };

    const [totalItems, rows] = await Promise.all([
      prisma.subscription_cancellation_requests.count({ where }),
      prisma.subscription_cancellation_requests.findMany({
        where,
        include: {
          membership_subscriptions: {
            select: {
              subscription_number: true,
              members: { select: { first_name: true, last_name: true, member_number: true } },
            },
          },
          branches: { select: { name: true } },
        },
        orderBy: { requested_at: "desc" },
        skip: (data.page - 1) * data.pageSize,
        take: data.pageSize,
      }),
    ]);

    const totalPages = Math.max(1, Math.ceil(totalItems / data.pageSize));
    return {
      items: rows.map((r) => ({
        id: r.id,
        subscriptionId: r.subscription_id,
        subscriptionNumber: r.membership_subscriptions.subscription_number,
        memberName:
          `${r.membership_subscriptions.members.first_name} ${r.membership_subscriptions.members.last_name}`.trim() ||
          r.membership_subscriptions.members.member_number,
        branchName: r.branches.name,
        cancellationType: r.cancellation_type,
        status: r.status,
        refundRequired: r.refund_required,
        refundAmount: r.refund_amount ? r.refund_amount.toFixed(2) : null,
        currencyCode: r.currency_code,
        requestedAt: r.requested_at.toISOString(),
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

export const getCancellationRequestFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid().optional(), cancellationId: z.string().uuid() }).strict().parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();

    const req = await prisma.subscription_cancellation_requests.findFirst({
      where: { id: data.cancellationId, organization_id: orgId },
      include: {
        membership_subscriptions: {
          include: {
            members: { select: { id: true, first_name: true, last_name: true, member_number: true } },
            membership_plans: { select: { name: true } },
            payments: { include: { payment_refunds: true }, where: { status: { in: ["completed", "refunded"] } } },
          },
        },
        branches: { select: { id: true, name: true } },
        app_users_subscription_cancellation_requests_requested_byToapp_users: { select: { full_name: true } },
        app_users_subscription_cancellation_requests_approved_byToapp_users: { select: { full_name: true } },
        payment_refunds: { select: { id: true, refund_number: true, amount: true, processed_at: true } },
      },
    });
    if (!req) throw AppError.notFound("Cancellation request");

    await requirePermission(session, orgId, "subscription_cancellations.view", req.branch_id);

    const completedPayment = req.membership_subscriptions.payments[0] ?? null;
    const refundedTotal = completedPayment
      ? completedPayment.payment_refunds.reduce((sum, r) => sum + Number(r.amount), 0)
      : 0;
    const refundableRemaining = completedPayment
      ? Math.max(0, Number(completedPayment.amount) - refundedTotal)
      : 0;

    return {
      id: req.id,
      status: req.status,
      cancellationType: req.cancellation_type,
      cancellationReason: req.cancellation_reason,
      rejectedReason: req.rejected_reason,
      refundRequired: req.refund_required,
      refundPolicyUsed: req.refund_policy_used,
      suggestedRefundAmount: req.suggested_refund_amount ? req.suggested_refund_amount.toFixed(2) : null,
      refundAmount: req.refund_amount ? req.refund_amount.toFixed(2) : null,
      currencyCode: req.currency_code,
      refundableRemaining: refundableRemaining.toFixed(2),
      completedPaymentId: completedPayment?.id ?? null,
      completedPaymentNumber: completedPayment?.payment_number ?? null,
      refund: req.payment_refunds
        ? {
            id: req.payment_refunds.id,
            refundNumber: req.payment_refunds.refund_number,
            amount: req.payment_refunds.amount.toFixed(2),
            processedAt: req.payment_refunds.processed_at.toISOString(),
          }
        : null,
      requestedById: req.requested_by,
      requestedByName: req.app_users_subscription_cancellation_requests_requested_byToapp_users.full_name,
      approvedByName: req.app_users_subscription_cancellation_requests_approved_byToapp_users?.full_name ?? null,
      requestedAt: req.requested_at.toISOString(),
      approvedAt: req.approved_at?.toISOString() ?? null,
      completedAt: req.completed_at?.toISOString() ?? null,
      subscription: {
        id: req.membership_subscriptions.id,
        subscriptionNumber: req.membership_subscriptions.subscription_number,
        planName: req.membership_subscriptions.membership_plans.name,
        status: req.membership_subscriptions.status,
        startDate: toIsoDateString(req.membership_subscriptions.start_date),
        endDate: toIsoDateString(req.membership_subscriptions.end_date),
        memberName:
          `${req.membership_subscriptions.members.first_name} ${req.membership_subscriptions.members.last_name}`.trim() ||
          req.membership_subscriptions.members.member_number,
      },
      branch: { id: req.branches.id, name: req.branches.name },
    };
  });

export const requestCancellationFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => requestCancellationSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();
    const meta = getRequestMeta();

    const sub = await prisma.membership_subscriptions.findFirst({
      where: { id: data.subscriptionId, organization_id: orgId },
      include: {
        branches: { select: { timezone: true } },
        payments: { where: { status: "completed" }, include: { payment_refunds: true } },
      },
    });
    if (!sub) throw AppError.notFound("Subscription");
    if (["expired", "cancelled"].includes(sub.status)) {
      throw AppError.validation(`Subscription is already '${sub.status}'.`);
    }

    await requirePermission(session, orgId, "subscription_cancellations.request", sub.branch_id);

    const settings = await prisma.membership_settings.findUnique({ where: { organization_id: orgId } });
    const policyMode = (settings?.refund_policy_mode ?? "manual_override") as RefundPolicyMode;
    const completedPay = sub.payments[0] ?? null;
    const refunded = completedPay ? completedPay.payment_refunds.reduce((s, r) => s + Number(r.amount), 0) : 0;
    const refundable = completedPay ? Math.max(0, Number(completedPay.amount) - refunded) : 0;

    const suggestion = suggestRefundAmount({
      policyMode,
      refundableRemaining: refundable.toFixed(2),
      startDate: toIsoDateString(sub.start_date),
      endDate: toIsoDateString(sub.end_date),
      effectiveDate: todayInTimezone(sub.branches.timezone),
    });

    if (data.refundAmount !== undefined) {
      const cap = validateRefundAmountWithinCap(data.refundAmount, refundable.toFixed(2));
      if (!cap.valid) throw AppError.validation(cap.reason ?? "Invalid refund amount.");
    }

    return prisma.$transaction(async (tx) => {
      const created = await tx.subscription_cancellation_requests.create({
        data: {
          organization_id: orgId,
          subscription_id: sub.id,
          branch_id: sub.branch_id,
          requested_by: session.userId,
          cancellation_type: data.cancellationType,
          cancellation_reason: data.reason,
          status: "requested",
          refund_required: data.refundRequired || suggestion.refundRequired,
          refund_policy_used: policyMode,
          suggested_refund_amount: suggestion.suggestedAmount,
          refund_amount: data.refundAmount !== undefined ? data.refundAmount.toFixed(2) : suggestion.suggestedAmount,
          currency_code: sub.currency_code,
          idempotency_key: data.idempotencyKey ?? null,
        },
      });

      const policy = await tx.approval_policies.findFirst({
        where: { organization_id: orgId, action_code: "subscription_cancellations.approve", is_active: true },
      });
      const payload = { cancellationId: created.id, subscriptionId: sub.id };
      const appr = await tx.approval_requests.create({
        data: {
          organization_id: orgId,
          branch_id: sub.branch_id,
          policy_id: policy?.id ?? null,
          request_type: "subscription_cancellations.approve",
          entity_type: "subscription_cancellation",
          entity_id: created.id,
          requested_by: session.userId,
          status: "pending",
          required_levels: policy?.approval_levels ?? 1,
          request_payload: payload,
          original_data_snapshot: payload,
          original_snapshot_hash: hashCanonicalJson(payload),
          reason: data.reason,
        },
      });

      await tx.subscription_cancellation_requests.update({
        where: { id: created.id },
        data: { approval_request_id: appr.id },
      });

      await tx.notifications.createMany({
        data: [
          {
            organization_id: orgId,
            branch_id: sub.branch_id,
            definition_code: "cancellation.requested",
            member_id: sub.member_id,
            entity_type: "subscription_cancellation",
            entity_id: created.id,
            channel: "in_app",
            payload: { subscription_number: sub.subscription_number },
            dedupe_key: `cancellation.requested:${created.id}`,
          },
        ],
        skipDuplicates: true,
      });

      await logAuditEvent(
        {
          organizationId: orgId,
          branchId: sub.branch_id,
          actorUserId: session.userId,
          action: "subscription_cancellation.requested",
          entityType: "subscription_cancellation",
          entityId: created.id,
          ...meta,
        },
        tx,
      );

      return { id: created.id, status: created.status, suggestedRefundAmount: suggestion.suggestedAmount };
    });
  });

export const decideCancellationFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => decideCancellationSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();
    const meta = getRequestMeta();

    const req = await prisma.subscription_cancellation_requests.findFirst({
      where: { id: data.cancellationId, organization_id: orgId },
      include: {
        membership_subscriptions: {
          include: { payments: { where: { status: "completed" }, include: { payment_refunds: true } } },
        },
      },
    });
    if (!req) throw AppError.notFound("Cancellation request");
    if (!["requested", "under_review"].includes(req.status)) {
      throw AppError.validation(`Cancellation request cannot be decided in status '${req.status}'.`);
    }

    await requirePermission(
      session,
      orgId,
      data.decision === "approve" ? "subscription_cancellations.approve" : "subscription_cancellations.reject",
      req.branch_id,
    );

    if (req.requested_by === session.userId) {
      await logSecurityEvent({
        organizationId: orgId,
        branchId: req.branch_id,
        actorUserId: session.userId,
        eventType: "self_approval_attempt",
        severity: "high",
        metadata: { cancellationId: req.id },
        ...meta,
      });
      throw AppError.forbidden("You cannot approve or reject your own cancellation request.");
    }

    if (data.decision === "reject") {
      const reason = data.reason?.trim() || "Rejected";
      await prisma.subscription_cancellation_requests.update({
        where: { id: req.id },
        data: { status: "rejected", rejected_reason: reason, approved_by: session.userId, approved_at: new Date() },
      });
      return { id: req.id, status: "rejected" };
    }

    const completedPay = req.membership_subscriptions.payments[0] ?? null;
    const refunded = completedPay ? completedPay.payment_refunds.reduce((s, r) => s + Number(r.amount), 0) : 0;
    const refundable = completedPay ? Math.max(0, Number(completedPay.amount) - refunded) : 0;

    const refundRequired = data.refundRequired ?? req.refund_required;
    const refundAmount = data.refundAmount ?? Number(req.refund_amount ?? 0);

    if (refundRequired) {
      const cap = validateRefundAmountWithinCap(refundAmount, refundable.toFixed(2));
      if (!cap.valid) throw AppError.validation(cap.reason ?? "Invalid refund amount.");
    }

    const nextStatus = refundRequired && refundAmount > 0 ? "refund_pending" : "cancellation_pending";

    return prisma.$transaction(async (tx) => {
      await tx.subscription_cancellation_requests.update({
        where: { id: req.id },
        data: {
          status: nextStatus,
          refund_required: refundRequired,
          refund_amount: refundRequired ? refundAmount.toFixed(2) : null,
          approved_by: session.userId,
          approved_at: new Date(),
        },
      });
      await logSecurityEvent(
        {
          organizationId: orgId,
          branchId: req.branch_id,
          actorUserId: session.userId,
          eventType: "cancellation_approved",
          severity: "high",
          metadata: { cancellationId: req.id, refundRequired, refundAmount },
          ...meta,
        },
        { db: tx },
      );
      return { id: req.id, status: nextStatus };
    });
  });

export const completeCancellationFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => completeCancellationSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();
    const meta = getRequestMeta();

    const req = await prisma.subscription_cancellation_requests.findFirst({
      where: { id: data.cancellationId, organization_id: orgId },
      include: { membership_subscriptions: true },
    });
    if (!req) throw AppError.notFound("Cancellation request");
    if (req.status === "completed") {
      return { id: req.id, status: "completed", subscriptionStatus: req.membership_subscriptions.status };
    }
    if (req.status !== "cancellation_pending") {
      throw AppError.validation(
        `Cancellation cannot be completed while status is '${req.status}'. Complete approval and required refund first.`,
      );
    }

    await requirePermission(session, orgId, "subscription_cancellations.complete", req.branch_id);

    return prisma.$transaction(async (tx) => {
      const sub = req.membership_subscriptions;

      // Cancel unredeemed guest passes and release their reserved credits
      const openPasses = await tx.subscription_guest_passes.findMany({
        where: { organization_id: orgId, subscription_id: sub.id, status: "issued" },
      });
      for (const pass of openPasses) {
        await tx.subscription_guest_passes.update({
          where: { id: pass.id },
          data: {
            status: "revoked",
            revoked_by: session.userId,
            revoked_at: new Date(),
            revoke_reason: "Subscription cancelled",
          },
        });
        await tx.$queryRaw`
          SELECT * FROM app_security.apply_entitlement_operation(
            ${orgId}::uuid, ${pass.entitlement_id}::uuid, ${sub.branch_id}::uuid,
            'release'::text, 1::integer, 'guest_pass'::text, 'subscription_guest_pass'::text,
            ${pass.id}::uuid, ${'cancel_release:' + pass.id}::text, NULL::date,
            ${session.userId}::uuid, 'Released on subscription cancellation'::text,
            NULL::text, NULL::uuid, NULL::timestamptz, NULL::uuid, NULL::integer
          )
        `;
      }

      // Only transition subscription if not already cancelled by full refund
      if (sub.status !== "cancelled") {
        await tx.membership_subscriptions.update({
          where: { id: sub.id },
          data: {
            status: "cancelled",
            status_reason: data.reason ?? req.cancellation_reason,
            cancelled_at: new Date(),
            updated_by: session.userId,
          },
        });
        await tx.subscription_entitlements.updateMany({
          where: {
            organization_id: orgId,
            subscription_id: sub.id,
            status: { in: ["pending", "active", "frozen"] },
          },
          data: { status: "cancelled" },
        });
        await tx.subscription_status_history.create({
          data: {
            organization_id: orgId,
            subscription_id: sub.id,
            from_status: sub.status,
            to_status: "cancelled",
            reason: data.reason ?? req.cancellation_reason,
            source: "cancellation",
            actor_user_id: session.userId,
            metadata: { cancellationRequestId: req.id, refundId: req.refund_id },
          },
        });
      }

      await tx.subscription_cancellation_requests.update({
        where: { id: req.id },
        data: { status: "completed", completed_by: session.userId, completed_at: new Date() },
      });

      await tx.notifications.createMany({
        data: [
          {
            organization_id: orgId,
            branch_id: req.branch_id,
            definition_code: "cancellation.completed",
            member_id: sub.member_id,
            entity_type: "subscription",
            entity_id: sub.id,
            channel: "in_app",
            payload: { subscription_number: sub.subscription_number },
            dedupe_key: `cancellation.completed:${req.id}`,
          },
        ],
        skipDuplicates: true,
      });

      await logAuditEvent(
        {
          organizationId: orgId,
          branchId: req.branch_id,
          actorUserId: session.userId,
          action: "subscription_cancellation.completed",
          entityType: "subscription_cancellation",
          entityId: req.id,
          ...meta,
        },
        tx,
      );

      return { id: req.id, status: "completed", subscriptionStatus: "cancelled" };
    });
  });
