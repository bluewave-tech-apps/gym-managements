import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { Prisma } from "@/server/db/generated/prisma/client";
import { AppError } from "@/lib/errors";
import { getPrisma } from "@/server/db/client";
import { checkUserPermission, requireActiveSession, requirePermission } from "@/server/auth/authorization";
import { resolveActiveOrgId } from "@/server/auth/context";
import { getRequestMeta } from "@/server/auth/cookies";
import { logAuditEvent, logSecurityEvent } from "@/server/lib/audit";
import { hashCanonicalJson } from "@/server/lib/security";
import { toIsoDateString } from "@/server/memberships/dates";
import { calculateAvailableBalance, type LimitType } from "@/server/memberships/entitlements";
import {
  adjustEntitlementSchema,
  entitlementOperationSchema,
  listEntitlementUsageSchema,
  reverseEntitlementUsageSchema,
} from "@/features/subscriptions/schemas-extended";
import type { PaginatedResult } from "@/types/api";

export const listSubscriptionEntitlementsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid().optional(), subscriptionId: z.string().uuid() }).strict().parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();

    const sub = await prisma.membership_subscriptions.findFirst({
      where: { id: data.subscriptionId, organization_id: orgId },
      select: { id: true, branch_id: true },
    });
    if (!sub) throw AppError.notFound("Subscription");

    const canView =
      session.isPlatformAdmin ||
      (await checkUserPermission(session.userId, orgId, "entitlements.view", sub.branch_id)).allowed ||
      (await checkUserPermission(session.userId, orgId, "subscriptions.view", sub.branch_id)).allowed;
    if (!canView) throw AppError.forbidden("You do not have permission to view subscription entitlements.");

    const rows = await prisma.subscription_entitlements.findMany({
      where: { organization_id: orgId, subscription_id: sub.id },
      include: {
        membership_benefit_types: { select: { category: true, unit_label: true } },
        subscription_entitlement_balances: { orderBy: { period_start: "desc" } },
      },
      orderBy: { entitlement_code_snapshot: "asc" },
    });

    return rows.map((e) => {
      const latest = e.subscription_entitlement_balances[0] ?? null;
      const available = calculateAvailableBalance(
        e.limit_type as LimitType,
        latest
          ? {
              grantedQuantity: latest.granted_quantity,
              reservedQuantity: latest.reserved_quantity,
              consumedQuantity: latest.consumed_quantity,
              adjustedQuantity: latest.adjusted_quantity,
            }
          : null,
      );
      return {
        id: e.id,
        code: e.entitlement_code_snapshot,
        name: e.entitlement_name_snapshot,
        category: e.membership_benefit_types.category,
        unitLabel: e.membership_benefit_types.unit_label,
        limitType: e.limit_type,
        totalQuantity: e.total_quantity,
        validFrom: toIsoDateString(e.valid_from),
        validUntilExclusive: toIsoDateString(e.valid_until_exclusive),
        resetPolicy: e.reset_policy,
        resetAnchor: e.reset_anchor,
        carryForwardPolicy: e.carry_forward_policy,
        carryForwardLimit: e.carry_forward_limit,
        freezeBehavior: e.freeze_behavior,
        status: e.status,
        currentBalance: latest
          ? {
              id: latest.id,
              periodStart: toIsoDateString(latest.period_start),
              periodEndExclusive: toIsoDateString(latest.period_end_exclusive),
              granted: latest.granted_quantity,
              reserved: latest.reserved_quantity,
              consumed: latest.consumed_quantity,
              adjusted: latest.adjusted_quantity,
              available,
            }
          : null,
        periodsCount: e.subscription_entitlement_balances.length,
      };
    });
  });

export const getEntitlementUsageLedgerFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => listEntitlementUsageSchema.parse(input))
  .handler(async ({ data }): Promise<PaginatedResult<{
    id: string;
    entitlementId: string | null;
    benefitCode: string;
    operationType: string | null;
    quantity: number | null;
    delta: number;
    sourceType: string;
    referenceType: string | null;
    periodStart: string | null;
    periodEndExclusive: string | null;
    branchName: string;
    actorName: string;
    reason: string | null;
    adjustmentReference: string | null;
    reversedEntryId: string | null;
    createdAt: string;
  }>> => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();

    const sub = await prisma.membership_subscriptions.findFirst({
      where: { id: data.subscriptionId, organization_id: orgId },
      select: { id: true, branch_id: true },
    });
    if (!sub) throw AppError.notFound("Subscription");

    await requirePermission(session, orgId, "entitlements.view_usage", sub.branch_id);

    const where: Prisma.entitlement_usage_ledgerWhereInput = {
      organization_id: orgId,
      subscription_id: sub.id,
      ...(data.entitlementId ? { entitlement_id: data.entitlementId } : {}),
      ...(data.operationType ? { operation_type: data.operationType } : {}),
    };

    const [totalItems, rows] = await Promise.all([
      prisma.entitlement_usage_ledger.count({ where }),
      prisma.entitlement_usage_ledger.findMany({
        where,
        include: {
          branches: { select: { name: true } },
          app_users: { select: { full_name: true } },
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
        entitlementId: r.entitlement_id,
        benefitCode: r.benefit_code,
        operationType: r.operation_type,
        quantity: r.quantity,
        delta: r.delta,
        sourceType: r.source_type,
        referenceType: r.reference_type,
        periodStart: r.period_start ? toIsoDateString(r.period_start) : null,
        periodEndExclusive: r.period_end_exclusive ? toIsoDateString(r.period_end_exclusive) : null,
        branchName: r.branches.name,
        actorName: r.app_users?.full_name ?? "System",
        reason: r.adjustment_reason ?? r.reason,
        adjustmentReference: r.adjustment_reference,
        reversedEntryId: r.reversed_entry_id,
        createdAt: r.created_at.toISOString(),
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

async function runOperation(
  operationType: "reserve" | "consume" | "release",
  permission: string,
  data: z.infer<typeof entitlementOperationSchema>,
) {
  const session = await requireActiveSession();
  const orgId = resolveActiveOrgId(session, data.organizationId);
  await requirePermission(session, orgId, permission, data.branchId);
  const prisma = getPrisma();
  const meta = getRequestMeta();

  const ent = await prisma.subscription_entitlements.findFirst({
    where: { id: data.entitlementId, organization_id: orgId },
    select: { id: true, subscription_id: true, entitlement_code_snapshot: true },
  });
  if (!ent) throw AppError.notFound("Subscription entitlement");

  const res = await prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<
      Array<{ ledger_id: string; balance_id: string | null; available_after: number | null; replayed: boolean }>
    >`
      SELECT * FROM app_security.apply_entitlement_operation(
        ${orgId}::uuid,
        ${ent.id}::uuid,
        ${data.branchId}::uuid,
        ${operationType}::text,
        ${data.quantity}::integer,
        ${operationType === "consume" ? "attendance" : "manual_adjustment"}::text,
        ${data.referenceType}::text,
        ${data.referenceId}::uuid,
        ${data.idempotencyKey}::text,
        ${data.periodDate ?? null}::date,
        ${session.userId}::uuid,
        ${data.reason ?? null}::text,
        NULL::text,
        NULL::uuid,
        NULL::timestamptz,
        NULL::uuid,
        NULL::integer
      )
    `;

    if (!rows[0]?.replayed) {
      await logAuditEvent(
        {
          organizationId: orgId,
          branchId: data.branchId,
          actorUserId: session.userId,
          action: `entitlement.${operationType}`,
          entityType: "subscription_entitlement",
          entityId: ent.id,
          ...meta,
        },
        tx,
      );
    }
    return rows[0];
  });

  return {
    ledgerId: res?.ledger_id ?? null,
    availableAfter: res?.available_after ?? null,
    replayed: res?.replayed ?? false,
  };
}

export const reserveEntitlementFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => entitlementOperationSchema.parse(input))
  .handler(async ({ data }) => runOperation("reserve", "entitlements.reserve", data));

export const consumeEntitlementFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => entitlementOperationSchema.parse(input))
  .handler(async ({ data }) => runOperation("consume", "entitlements.consume", data));

export const releaseEntitlementFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => entitlementOperationSchema.parse(input))
  .handler(async ({ data }) => runOperation("release", "entitlements.release", data));

export const adjustEntitlementBalanceFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => adjustEntitlementSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "entitlements.adjust", data.branchId);
    const prisma = getPrisma();
    const meta = getRequestMeta();

    const [ent, settings] = await Promise.all([
      prisma.subscription_entitlements.findFirst({
        where: { id: data.entitlementId, organization_id: orgId },
        include: { membership_subscriptions: { select: { subscription_number: true } } },
      }),
      prisma.membership_settings.findUnique({ where: { organization_id: orgId } }),
    ]);
    if (!ent) throw AppError.notFound("Subscription entitlement");

    const deltaSign = data.direction === "credit" ? 1 : -1;
    const requireApproval = settings?.require_entitlement_adjustment_approval ?? true;

    if (requireApproval) {
      const policy = await prisma.approval_policies.findFirst({
        where: { organization_id: orgId, action_code: "entitlements.adjust", is_active: true },
      });
      const payload = {
        entitlementId: ent.id,
        branchId: data.branchId,
        quantity: data.quantity,
        deltaSign,
        reason: data.reason,
        adjustmentReference: data.adjustmentReference ?? null,
        idempotencyKey: data.idempotencyKey,
      };
      const req = await prisma.approval_requests.create({
        data: {
          organization_id: orgId,
          branch_id: data.branchId,
          policy_id: policy?.id ?? null,
          request_type: "entitlements.adjust",
          entity_type: "subscription_entitlement",
          entity_id: ent.id,
          requested_by: session.userId,
          status: "pending",
          required_levels: policy?.approval_levels ?? 1,
          request_payload: payload,
          original_data_snapshot: payload,
          original_snapshot_hash: hashCanonicalJson(payload),
          reason: data.reason,
          idempotency_key: `ent_adj:${data.idempotencyKey}`,
        },
      });
      await logAuditEvent({
        organizationId: orgId,
        branchId: data.branchId,
        actorUserId: session.userId,
        action: "entitlement.adjustment_requested",
        entityType: "subscription_entitlement",
        entityId: ent.id,
        approvalRequestId: req.id,
        ...meta,
      });
      return { status: "approval_requested" as const, approvalRequestId: req.id, availableAfter: null };
    }

    const res = await prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<
        Array<{ ledger_id: string; balance_id: string | null; available_after: number | null; replayed: boolean }>
      >`
        SELECT * FROM app_security.apply_entitlement_operation(
          ${orgId}::uuid,
          ${ent.id}::uuid,
          ${data.branchId}::uuid,
          'adjustment'::text,
          ${data.quantity}::integer,
          'manual_adjustment'::text,
          'manual'::text,
          ${ent.id}::uuid,
          ${data.idempotencyKey}::text,
          NULL::date,
          ${session.userId}::uuid,
          ${data.reason}::text,
          ${data.adjustmentReference ?? null}::text,
          ${session.userId}::uuid,
          ${new Date().toISOString()}::timestamptz,
          NULL::uuid,
          ${deltaSign}::integer
        )
      `;
      await logSecurityEvent(
        {
          organizationId: orgId,
          branchId: data.branchId,
          actorUserId: session.userId,
          eventType: "entitlement_adjusted",
          severity: "medium",
          metadata: { entitlementId: ent.id, direction: data.direction, quantity: data.quantity, reason: data.reason },
          ...meta,
        },
        { db: tx },
      );
      await logAuditEvent(
        {
          organizationId: orgId,
          branchId: data.branchId,
          actorUserId: session.userId,
          action: "entitlement.adjusted",
          entityType: "subscription_entitlement",
          entityId: ent.id,
          ...meta,
        },
        tx,
      );
      return rows[0];
    });

    return {
      status: "executed" as const,
      approvalRequestId: null,
      availableAfter: res?.available_after ?? null,
    };
  });

export const reverseEntitlementUsageFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => reverseEntitlementUsageSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();
    const meta = getRequestMeta();

    const entry = await prisma.entitlement_usage_ledger.findFirst({
      where: { id: data.ledgerEntryId, organization_id: orgId },
    });
    if (!entry) throw AppError.notFound("Usage ledger entry");
    if (!entry.entitlement_id) {
      throw AppError.validation("Legacy ledger entry is not linked to an operational entitlement.");
    }
    if (entry.operation_type !== "consume") {
      throw AppError.validation("Only 'consume' entries can be reversed.");
    }

    await requirePermission(session, orgId, "entitlements.reverse_usage", entry.branch_id);

    const qty = entry.quantity ?? Math.abs(entry.delta);
    const res = await prisma.$transaction(async (tx) => {
      const existingRev = await tx.entitlement_usage_ledger.findFirst({
        where: { organization_id: orgId, reversed_entry_id: entry.id },
        select: { id: true },
      });
      if (existingRev) throw AppError.conflict("This ledger entry has already been reversed.");

      const rows = await tx.$queryRaw<
        Array<{ ledger_id: string; balance_id: string | null; available_after: number | null; replayed: boolean }>
      >`
        SELECT * FROM app_security.apply_entitlement_operation(
          ${orgId}::uuid,
          ${entry.entitlement_id}::uuid,
          ${entry.branch_id}::uuid,
          'reversal'::text,
          ${qty}::integer,
          'reversal'::text,
          'entitlement_usage_ledger'::text,
          ${entry.id}::uuid,
          ${data.idempotencyKey}::text,
          ${entry.period_start ? toIsoDateString(entry.period_start) : null}::date,
          ${session.userId}::uuid,
          ${data.reason}::text,
          NULL::text,
          NULL::uuid,
          NULL::timestamptz,
          ${entry.id}::uuid,
          1::integer
        )
      `;
      await logSecurityEvent(
        {
          organizationId: orgId,
          branchId: entry.branch_id,
          actorUserId: session.userId,
          eventType: "entitlement_reversed",
          severity: "medium",
          metadata: { reversedEntryId: entry.id, quantity: qty, reason: data.reason },
          ...meta,
        },
        { db: tx },
      );
      return rows[0];
    });

    return { ledgerId: res?.ledger_id ?? null, availableAfter: res?.available_after ?? null };
  });
