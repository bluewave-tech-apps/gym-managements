import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { AppError } from "@/lib/errors";
import { getPrisma } from "@/server/db/client";
import { checkUserPermission, requireActiveSession, requirePermission } from "@/server/auth/authorization";
import { resolveActiveOrgId } from "@/server/auth/context";
import { getRequestMeta } from "@/server/auth/cookies";
import { logAuditEvent, logSecurityEvent } from "@/server/lib/audit";
import { toIsoDateString } from "@/server/memberships/dates";
import {
  overrideBranchAccessSchema,
  recalculateBranchAccessSchema,
} from "@/features/subscriptions/schemas-extended";

export const getSubscriptionBranchAccessFn = createServerFn({ method: "GET" })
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

    const allowed =
      session.isPlatformAdmin ||
      (await checkUserPermission(session.userId, orgId, "subscription_branch_access.view", sub.branch_id)).allowed ||
      (await checkUserPermission(session.userId, orgId, "subscriptions.view", sub.branch_id)).allowed;
    if (!allowed) throw AppError.forbidden("You do not have permission to view subscription branch access.");

    const rows = await prisma.subscription_branch_access.findMany({
      where: { organization_id: orgId, subscription_id: sub.id },
      include: { branches: { select: { id: true, branch_code: true, name: true, status: true } } },
      orderBy: { branches: { name: "asc" } },
    });

    return rows.map((r) => ({
      id: r.id,
      branchId: r.branch_id,
      branchCode: r.branches.branch_code,
      branchName: r.branches.name,
      branchStatus: r.branches.status,
      accessType: r.access_type as "allowed" | "denied",
      sourceType: r.source_type as "plan" | "gym_policy" | "override",
      validFrom: toIsoDateString(r.valid_from),
      validUntilExclusive: toIsoDateString(r.valid_until_exclusive),
      reason: r.reason,
      updatedAt: r.updated_at.toISOString(),
    }));
  });

export const overrideSubscriptionBranchAccessFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => overrideBranchAccessSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "subscription_branch_access.override", data.branchId);
    const prisma = getPrisma();
    const meta = getRequestMeta();

    const [sub, branch] = await Promise.all([
      prisma.membership_subscriptions.findFirst({ where: { id: data.subscriptionId, organization_id: orgId } }),
      prisma.branches.findFirst({ where: { id: data.branchId, organization_id: orgId } }),
    ]);
    if (!sub) throw AppError.notFound("Subscription");
    if (!branch) throw AppError.notFound("Branch");

    const validUntil = new Date(sub.end_date.getTime() + 86_400_000);

    return prisma.$transaction(async (tx) => {
      const updated = await tx.subscription_branch_access.upsert({
        where: {
          subscription_id_branch_id: {
            subscription_id: sub.id,
            branch_id: branch.id,
          },
        },
        create: {
          organization_id: orgId,
          subscription_id: sub.id,
          branch_id: branch.id,
          access_type: data.accessType,
          source_type: "override",
          valid_from: sub.start_date,
          valid_until_exclusive: validUntil,
          reason: data.reason,
          override_by: session.userId,
          updated_by: session.userId,
        },
        update: {
          access_type: data.accessType,
          source_type: "override",
          reason: data.reason,
          override_by: session.userId,
          updated_by: session.userId,
        },
      });

      await logSecurityEvent(
        {
          organizationId: orgId,
          branchId: branch.id,
          actorUserId: session.userId,
          eventType: "branch_access_overridden",
          severity: "medium",
          metadata: { subscriptionId: sub.id, branchId: branch.id, accessType: data.accessType, reason: data.reason },
          ...meta,
        },
        { db: tx },
      );

      await logAuditEvent(
        {
          organizationId: orgId,
          branchId: branch.id,
          actorUserId: session.userId,
          action: "subscription_branch_access.overridden",
          entityType: "subscription_branch_access",
          entityId: updated.id,
          ...meta,
        },
        tx,
      );

      return { id: updated.id, accessType: updated.access_type, sourceType: updated.source_type };
    });
  });

export const recalculateSubscriptionBranchAccessFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => recalculateBranchAccessSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();
    const meta = getRequestMeta();

    const sub = await prisma.membership_subscriptions.findFirst({
      where: { id: data.subscriptionId, organization_id: orgId },
      select: { id: true, branch_id: true, status: true },
    });
    if (!sub) throw AppError.notFound("Subscription");

    await requirePermission(session, orgId, "subscription_branch_access.recalculate", sub.branch_id);

    const updatedCount = await prisma.$transaction(async (tx) => {
      const res = await tx.$queryRaw<Array<{ count: number }>>`
        SELECT app_security.materialize_subscription_branch_access(
          ${orgId}::uuid,
          ${sub.id}::uuid,
          ${session.userId}::uuid,
          ${data.resetOverrides}::boolean,
          ${data.reason}::text
        ) AS count
      `;

      await tx.subscription_status_history.create({
        data: {
          organization_id: orgId,
          subscription_id: sub.id,
          from_status: sub.status,
          to_status: sub.status,
          reason: `Branch access recalculated: ${data.reason}`,
          source: "branch_access",
          actor_user_id: session.userId,
          metadata: { resetOverrides: data.resetOverrides },
        },
      });

      await logSecurityEvent(
        {
          organizationId: orgId,
          branchId: sub.branch_id,
          actorUserId: session.userId,
          eventType: "branch_access_recalculated",
          severity: "info",
          metadata: { subscriptionId: sub.id, resetOverrides: data.resetOverrides, reason: data.reason },
          ...meta,
        },
        { db: tx },
      );

      return res[0]?.count ?? 0;
    });

    return { updatedBranches: updatedCount };
  });
