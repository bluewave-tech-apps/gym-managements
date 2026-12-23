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
import { isoDateToUtcDate, todayInTimezone, toIsoDateString } from "@/server/memberships/dates";
import { computeQueuedRenewalShift, evaluateFreezeRequest } from "@/server/memberships/freeze";
import {
  decideFreezeSchema,
  listFreezesSchema,
  requestFreezeSchema,
} from "@/features/subscriptions/schemas-extended";
import type { PaginatedResult } from "@/types/api";

function readIntBenefit(
  snapshots: Array<{ benefit_code: string; is_enabled: boolean; config_value: unknown }>,
  code: string,
): number {
  const row = snapshots.find((s) => s.benefit_code === code && s.is_enabled);
  if (!row || !row.config_value || typeof row.config_value !== "object") return 0;
  const val = (row.config_value as Record<string, unknown>).value;
  return typeof val === "number" && Number.isFinite(val) ? Math.max(0, Math.floor(val)) : 0;
}

export const listFreezeRequestsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => listFreezesSchema.parse(input ?? {}))
  .handler(async ({ data }): Promise<PaginatedResult<{
    id: string;
    subscriptionId: string;
    subscriptionNumber: string;
    memberName: string;
    branchName: string;
    startDate: string;
    endDate: string;
    plannedDays: number;
    actualDays: number | null;
    reason: string;
    status: string;
    createdAt: string;
  }>> => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const allowed =
      session.isPlatformAdmin ||
      (await checkUserPermission(session.userId, orgId, "freezes.view", data.branchId ?? null)).allowed ||
      (await checkUserPermission(session.userId, orgId, "subscriptions.view", data.branchId ?? null)).allowed;
    if (!allowed) throw AppError.forbidden("You do not have permission to view freeze requests.");

    const prisma = getPrisma();
    const where: Prisma.membership_freezesWhereInput = {
      organization_id: orgId,
      ...(data.branchId ? { branch_id: data.branchId } : {}),
      ...(data.subscriptionId ? { subscription_id: data.subscriptionId } : {}),
      ...(data.status ? { status: data.status } : {}),
    };

    const [totalItems, rows] = await Promise.all([
      prisma.membership_freezes.count({ where }),
      prisma.membership_freezes.findMany({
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
        orderBy: { created_at: "desc" },
        skip: (data.page - 1) * data.pageSize,
        take: data.pageSize,
      }),
    ]);

    const totalPages = Math.max(1, Math.ceil(totalItems / data.pageSize));
    return {
      items: rows.map((f) => ({
        id: f.id,
        subscriptionId: f.subscription_id,
        subscriptionNumber: f.membership_subscriptions.subscription_number,
        memberName:
          `${f.membership_subscriptions.members.first_name} ${f.membership_subscriptions.members.last_name}`.trim() ||
          f.membership_subscriptions.members.member_number,
        branchName: f.branches.name,
        startDate: toIsoDateString(f.start_date),
        endDate: toIsoDateString(f.end_date),
        plannedDays: f.planned_days,
        actualDays: f.actual_days,
        reason: f.reason,
        status: f.status,
        createdAt: f.created_at.toISOString(),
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

export const getFreezeDetailsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid().optional(), freezeId: z.string().uuid() }).strict().parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();

    const f = await prisma.membership_freezes.findFirst({
      where: { id: data.freezeId, organization_id: orgId },
      include: {
        membership_subscriptions: {
          include: {
            members: { select: { id: true, first_name: true, last_name: true, member_number: true } },
            membership_plans: { select: { name: true } },
          },
        },
        branches: { select: { id: true, name: true } },
        app_users_membership_freezes_requested_byToapp_users: { select: { full_name: true } },
        app_users_membership_freezes_approved_byToapp_users: { select: { full_name: true } },
      },
    });
    if (!f) throw AppError.notFound("Freeze request");

    const allowed =
      session.isPlatformAdmin ||
      (await checkUserPermission(session.userId, orgId, "freezes.view", f.branch_id)).allowed ||
      (await checkUserPermission(session.userId, orgId, "subscriptions.view", f.branch_id)).allowed;
    if (!allowed) throw AppError.forbidden("You do not have permission to view this freeze request.");

    return {
      id: f.id,
      status: f.status,
      startDate: toIsoDateString(f.start_date),
      endDate: toIsoDateString(f.end_date),
      plannedDays: f.planned_days,
      actualDays: f.actual_days,
      reason: f.reason,
      rejectedReason: f.rejected_reason,
      requestedById: f.requested_by,
      requestedByName: f.app_users_membership_freezes_requested_byToapp_users.full_name,
      approvedByName: f.app_users_membership_freezes_approved_byToapp_users?.full_name ?? null,
      approvedAt: f.approved_at?.toISOString() ?? null,
      approvalRequestId: f.approval_request_id,
      subscription: {
        id: f.membership_subscriptions.id,
        subscriptionNumber: f.membership_subscriptions.subscription_number,
        planName: f.membership_subscriptions.membership_plans.name,
        status: f.membership_subscriptions.status,
        memberName:
          `${f.membership_subscriptions.members.first_name} ${f.membership_subscriptions.members.last_name}`.trim() ||
          f.membership_subscriptions.members.member_number,
      },
      branch: { id: f.branches.id, name: f.branches.name },
      createdAt: f.created_at.toISOString(),
    };
  });

export const requestFreezeFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => requestFreezeSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();
    const meta = getRequestMeta();

    const sub = await prisma.membership_subscriptions.findFirst({
      where: { id: data.subscriptionId, organization_id: orgId },
      include: {
        subscription_benefit_snapshots: true,
        membership_freezes: true,
        branches: { select: { timezone: true } },
      },
    });
    if (!sub) throw AppError.notFound("Subscription");

    await requirePermission(session, orgId, "freezes.request", sub.branch_id);

    const evaluation = evaluateFreezeRequest({
      subscriptionStatus: sub.status,
      subscriptionEndDate: toIsoDateString(sub.end_date),
      freezeStartDate: data.startDate,
      freezeEndDate: data.endDate,
      entitlement: {
        maxFreezeDays: readIntBenefit(sub.subscription_benefit_snapshots, "freeze_days"),
        maxFreezeCount: readIntBenefit(sub.subscription_benefit_snapshots, "freeze_count"),
      },
      existingFreezes: sub.membership_freezes.map((f) => ({
        startDate: toIsoDateString(f.start_date),
        endDate: toIsoDateString(f.end_date),
        plannedDays: f.planned_days,
        actualDays: f.actual_days,
        status: f.status,
      })),
    });
    if (!evaluation.allowed) {
      throw AppError.validation(evaluation.reason ?? "Freeze request denied.");
    }

    const settings = await prisma.membership_settings.findUnique({ where: { organization_id: orgId } });
    const needsApproval = settings?.require_freeze_approval ?? true;
    const today = todayInTimezone(sub.branches.timezone);

    return prisma.$transaction(async (tx) => {
      const shouldActivateNow = !needsApproval && data.startDate <= today;
      const freeze = await tx.membership_freezes.create({
        data: {
          organization_id: orgId,
          subscription_id: sub.id,
          member_id: sub.member_id,
          branch_id: sub.branch_id,
          start_date: isoDateToUtcDate(data.startDate),
          end_date: isoDateToUtcDate(data.endDate),
          planned_days: evaluation.requestedDays,
          reason: data.reason,
          status: needsApproval ? "pending" : shouldActivateNow ? "active" : "approved",
          requested_by: session.userId,
          approved_by: needsApproval ? null : session.userId,
          approved_at: needsApproval ? null : new Date(),
          idempotency_key: data.idempotencyKey ?? null,
        },
      });

      if (needsApproval) {
        const policy = await tx.approval_policies.findFirst({
          where: { organization_id: orgId, action_code: "freezes.approve", is_active: true },
        });
        const payload = { freezeId: freeze.id, subscriptionId: sub.id, days: evaluation.requestedDays };
        const req = await tx.approval_requests.create({
          data: {
            organization_id: orgId,
            branch_id: sub.branch_id,
            policy_id: policy?.id ?? null,
            request_type: "freezes.approve",
            entity_type: "membership_freeze",
            entity_id: freeze.id,
            requested_by: session.userId,
            status: "pending",
            required_levels: policy?.approval_levels ?? 1,
            request_payload: payload,
            original_data_snapshot: payload,
            original_snapshot_hash: hashCanonicalJson(payload),
            reason: data.reason,
          },
        });
        await tx.membership_freezes.update({
          where: { id: freeze.id },
          data: { approval_request_id: req.id },
        });
        await tx.notifications.createMany({
          data: [
            {
              organization_id: orgId,
              branch_id: sub.branch_id,
              definition_code: "freeze.requested",
              member_id: sub.member_id,
              entity_type: "subscription_freeze",
              entity_id: freeze.id,
              channel: "in_app",
              payload: {
                subscription_number: sub.subscription_number,
                start_date: data.startDate,
                end_date: data.endDate,
              },
              dedupe_key: `freeze.requested:${freeze.id}`,
            },
          ],
          skipDuplicates: true,
        });
      } else if (shouldActivateNow) {
        const queuedRenewals = await tx.membership_subscriptions.findMany({
          where: { organization_id: orgId, renewed_from_subscription_id: sub.id, status: "scheduled" },
        });
        for (const q of queuedRenewals) {
          const shift = computeQueuedRenewalShift(
            evaluation.newSubscriptionEndDate,
            toIsoDateString(q.start_date),
            toIsoDateString(q.end_date),
          );
          if (shift) {
            await tx.membership_subscriptions.update({
              where: { id: q.id },
              data: {
                start_date: isoDateToUtcDate(shift.newStartDate),
                end_date: isoDateToUtcDate(shift.newEndDate),
                updated_by: session.userId,
              },
            });
          }
        }
        await tx.membership_subscriptions.update({
          where: { id: sub.id },
          data: { status: "frozen", end_date: isoDateToUtcDate(evaluation.newSubscriptionEndDate), updated_by: session.userId },
        });
        await tx.$queryRaw`
          SELECT app_security.apply_freeze_to_entitlements(
            ${orgId}::uuid, ${sub.id}::uuid, ${evaluation.requestedDays}::integer, 'freeze'::text
          )
        `;
      }

      await logAuditEvent(
        {
          organizationId: orgId,
          branchId: sub.branch_id,
          actorUserId: session.userId,
          action: needsApproval ? "freeze.requested" : "freeze.created",
          entityType: "membership_freeze",
          entityId: freeze.id,
          ...meta,
        },
        tx,
      );

      return { id: freeze.id, status: freeze.status, plannedDays: freeze.planned_days };
    });
  });

export const decideFreezeFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => decideFreezeSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();
    const meta = getRequestMeta();

    const freeze = await prisma.membership_freezes.findFirst({
      where: { id: data.freezeId, organization_id: orgId },
      include: { membership_subscriptions: { include: { branches: { select: { timezone: true } } } } },
    });
    if (!freeze) throw AppError.notFound("Freeze request");
    if (freeze.status !== "pending") {
      throw AppError.validation(`Freeze request is already '${freeze.status}'.`);
    }

    await requirePermission(
      session,
      orgId,
      data.decision === "approve" ? "freezes.approve" : "freezes.reject",
      freeze.branch_id,
    );

    if (freeze.requested_by === session.userId) {
      await logSecurityEvent({
        organizationId: orgId,
        branchId: freeze.branch_id,
        actorUserId: session.userId,
        eventType: "self_approval_attempt",
        severity: "high",
        metadata: { freezeId: freeze.id },
        ...meta,
      });
      throw AppError.forbidden("You cannot approve or reject your own freeze request.");
    }

    const sub = freeze.membership_subscriptions;
    const today = todayInTimezone(sub.branches.timezone);

    return prisma.$transaction(async (tx) => {
      if (data.decision === "reject") {
        const reason = data.reason?.trim() || "Rejected";
        await tx.membership_freezes.update({
          where: { id: freeze.id },
          data: { status: "rejected", rejected_reason: reason, decided_by: session.userId },
        });
        await tx.notifications.createMany({
          data: [
            {
              organization_id: orgId,
              branch_id: freeze.branch_id,
              definition_code: "freeze.rejected",
              member_id: sub.member_id,
              entity_type: "subscription_freeze",
              entity_id: freeze.id,
              channel: "in_app",
              payload: { subscription_number: sub.subscription_number, reason },
              dedupe_key: `freeze.rejected:${freeze.id}`,
            },
          ],
          skipDuplicates: true,
        });
        return { id: freeze.id, status: "rejected" };
      }

      const shouldActivateNow = toIsoDateString(freeze.start_date) <= today && sub.status === "active";
      await tx.membership_freezes.update({
        where: { id: freeze.id },
        data: {
          status: shouldActivateNow ? "active" : "approved",
          approved_by: session.userId,
          decided_by: session.userId,
          approved_at: new Date(),
        },
      });

      if (shouldActivateNow) {
        const newEnd = new Date(sub.end_date.getTime() + freeze.planned_days * 86_400_000);
        await tx.membership_subscriptions.update({
          where: { id: sub.id },
          data: { status: "frozen", end_date: newEnd, status_reason: freeze.reason, updated_by: session.userId },
        });
        await tx.$queryRaw`
          SELECT app_security.apply_freeze_to_entitlements(
            ${orgId}::uuid, ${sub.id}::uuid, ${freeze.planned_days}::integer, 'freeze'::text
          )
        `;
        await tx.subscription_status_history.create({
          data: {
            organization_id: orgId,
            subscription_id: sub.id,
            from_status: "active",
            to_status: "frozen",
            reason: freeze.reason,
            source: "freeze",
            actor_user_id: session.userId,
            metadata: { freezeId: freeze.id },
          },
        });
      }

      await logSecurityEvent(
        {
          organizationId: orgId,
          branchId: freeze.branch_id,
          actorUserId: session.userId,
          eventType: "freeze_approved",
          severity: "info",
          metadata: { freezeId: freeze.id, subscriptionId: sub.id },
          ...meta,
        },
        { db: tx },
      );

      await logAuditEvent(
        {
          organizationId: orgId,
          branchId: freeze.branch_id,
          actorUserId: session.userId,
          action: "freeze.approved",
          entityType: "membership_freeze",
          entityId: freeze.id,
          ...meta,
        },
        tx,
      );

      return { id: freeze.id, status: shouldActivateNow ? "active" : "approved" };
    });
  });

export const cancelFreezeFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid().optional(), freezeId: z.string().uuid(), reason: z.string().trim().min(3).max(500) }).strict().parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();
    const meta = getRequestMeta();

    const freeze = await prisma.membership_freezes.findFirst({
      where: { id: data.freezeId, organization_id: orgId },
    });
    if (!freeze) throw AppError.notFound("Freeze request");
    if (!["pending", "approved"].includes(freeze.status)) {
      throw AppError.validation(`Only pending or approved freezes can be cancelled (current: '${freeze.status}').`);
    }

    await requirePermission(session, orgId, "freezes.cancel", freeze.branch_id);

    await prisma.membership_freezes.update({
      where: { id: freeze.id },
      data: { status: "cancelled", rejected_reason: data.reason, decided_by: session.userId },
    });
    await logAuditEvent({
      organizationId: orgId,
      branchId: freeze.branch_id,
      actorUserId: session.userId,
      action: "freeze.cancelled",
      entityType: "membership_freeze",
      entityId: freeze.id,
      ...meta,
    });
    return { id: freeze.id, status: "cancelled" };
  });
