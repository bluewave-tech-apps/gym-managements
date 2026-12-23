import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { AppError } from "@/lib/errors";
import { getPrisma } from "@/server/db/client";
import { requireActiveSession, requirePermission } from "@/server/auth/authorization";
import { resolveActiveOrgId } from "@/server/auth/context";
import { getRequestMeta } from "@/server/auth/cookies";
import { logAuditEvent } from "@/server/lib/audit";
import { evaluateDiscount } from "@/server/finance/discounts";
import { createDiscountSchema, previewDiscountSchema, updateDiscountSchema } from "@/features/finance/schemas";

export const listDiscountsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid().optional(), includeInactive: z.boolean().default(true) }).strict().parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "discounts.view");
    const prisma = getPrisma();

    const rows = await prisma.discounts.findMany({
      where: { organization_id: orgId, ...(data.includeInactive ? {} : { is_active: true }) },
      include: {
        discount_plans: { include: { membership_plans: { select: { id: true, name: true, plan_code: true } } } },
        discount_branches: { include: { branches: { select: { id: true, name: true } } } },
      },
      orderBy: { created_at: "desc" },
    });

    return rows.map((d) => ({
      id: d.id,
      code: d.code,
      name: d.name,
      description: d.description,
      discountType: d.discount_type,
      value: d.value.toFixed(2),
      currencyCode: d.currency_code,
      minPurchaseAmount: d.min_purchase_amount.toFixed(2),
      maxDiscountAmount: d.max_discount_amount?.toFixed(2) ?? null,
      validFrom: d.valid_from?.toISOString() ?? null,
      validUntil: d.valid_until?.toISOString() ?? null,
      maxTotalUses: d.max_total_uses,
      maxUsesPerMember: d.max_uses_per_member,
      usedCount: d.used_count,
      appliesToAllPlans: d.applies_to_all_plans,
      plans: d.discount_plans.map((p) => p.membership_plans),
      appliesToAllBranches: d.applies_to_all_branches,
      branches: d.discount_branches.map((b) => b.branches),
      requiresOverridePermission: d.requires_override_permission,
      isActive: d.is_active,
      createdAt: d.created_at.toISOString(),
    }));
  });

export const createDiscountFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => createDiscountSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "discounts.create");
    const prisma = getPrisma();
    const meta = getRequestMeta();

    if (data.discountType === "percentage" && data.value > 100) {
      throw AppError.validation("Percentage discount cannot exceed 100%.");
    }
    if (data.discountType === "fixed" && !data.currencyCode) {
      throw AppError.validation("Currency code is required for fixed discounts.");
    }

    const created = await prisma.$transaction(async (tx) => {
      const d = await tx.discounts.create({
        data: {
          organization_id: orgId,
          code: data.code ?? null,
          name: data.name,
          description: data.description ?? null,
          discount_type: data.discountType,
          value: data.value.toFixed(2),
          currency_code: data.currencyCode ?? null,
          min_purchase_amount: data.minPurchaseAmount.toFixed(2),
          max_discount_amount: data.maxDiscountAmount ? data.maxDiscountAmount.toFixed(2) : null,
          valid_from: data.validFrom ? new Date(data.validFrom) : null,
          valid_until: data.validUntil ? new Date(data.validUntil) : null,
          max_total_uses: data.maxTotalUses ?? null,
          max_uses_per_member: data.maxUsesPerMember ?? null,
          applies_to_all_plans: data.appliesToAllPlans,
          applies_to_all_branches: data.appliesToAllBranches,
          requires_override_permission: data.requiresOverridePermission,
          created_by: session.userId,
          updated_by: session.userId,
        },
      });

      if (!data.appliesToAllPlans && data.planIds.length > 0) {
        await tx.discount_plans.createMany({
          data: data.planIds.map((planId) => ({ organization_id: orgId, discount_id: d.id, plan_id: planId })),
          skipDuplicates: true,
        });
      }
      if (!data.appliesToAllBranches && data.branchIds.length > 0) {
        await tx.discount_branches.createMany({
          data: data.branchIds.map((branchId) => ({ organization_id: orgId, discount_id: d.id, branch_id: branchId })),
          skipDuplicates: true,
        });
      }

      await logAuditEvent(
        {
          organizationId: orgId,
          actorUserId: session.userId,
          action: "discount.created",
          entityType: "discount",
          entityId: d.id,
          ...meta,
        },
        tx,
      );
      return d;
    });

    return { id: created.id, code: created.code };
  });

export const updateDiscountFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => updateDiscountSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "discounts.update");
    const prisma = getPrisma();
    const meta = getRequestMeta();

    const existing = await prisma.discounts.findFirst({ where: { id: data.discountId, organization_id: orgId } });
    if (!existing) throw AppError.notFound("Discount");

    await prisma.$transaction(async (tx) => {
      await tx.discounts.update({
        where: { id: existing.id },
        data: {
          ...(data.name !== undefined ? { name: data.name } : {}),
          ...(data.description !== undefined ? { description: data.description } : {}),
          ...(data.minPurchaseAmount !== undefined ? { min_purchase_amount: data.minPurchaseAmount.toFixed(2) } : {}),
          ...(data.maxDiscountAmount !== undefined
            ? { max_discount_amount: data.maxDiscountAmount ? data.maxDiscountAmount.toFixed(2) : null }
            : {}),
          ...(data.validFrom !== undefined ? { valid_from: data.validFrom ? new Date(data.validFrom) : null } : {}),
          ...(data.validUntil !== undefined ? { valid_until: data.validUntil ? new Date(data.validUntil) : null } : {}),
          ...(data.maxTotalUses !== undefined ? { max_total_uses: data.maxTotalUses } : {}),
          ...(data.maxUsesPerMember !== undefined ? { max_uses_per_member: data.maxUsesPerMember } : {}),
          ...(data.requiresOverridePermission !== undefined
            ? { requires_override_permission: data.requiresOverridePermission }
            : {}),
          ...(data.appliesToAllPlans !== undefined ? { applies_to_all_plans: data.appliesToAllPlans } : {}),
          ...(data.appliesToAllBranches !== undefined ? { applies_to_all_branches: data.appliesToAllBranches } : {}),
          updated_by: session.userId,
        },
      });

      if (data.planIds) {
        await tx.discount_plans.deleteMany({ where: { organization_id: orgId, discount_id: existing.id } });
        if (data.planIds.length > 0) {
          await tx.discount_plans.createMany({
            data: data.planIds.map((planId) => ({ organization_id: orgId, discount_id: existing.id, plan_id: planId })),
            skipDuplicates: true,
          });
        }
      }
      if (data.branchIds) {
        await tx.discount_branches.deleteMany({ where: { organization_id: orgId, discount_id: existing.id } });
        if (data.branchIds.length > 0) {
          await tx.discount_branches.createMany({
            data: data.branchIds.map((branchId) => ({ organization_id: orgId, discount_id: existing.id, branch_id: branchId })),
            skipDuplicates: true,
          });
        }
      }

      await logAuditEvent(
        {
          organizationId: orgId,
          actorUserId: session.userId,
          action: "discount.updated",
          entityType: "discount",
          entityId: existing.id,
          ...meta,
        },
        tx,
      );
    });

    return { id: existing.id };
  });

export const toggleDiscountStatusFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid().optional(), discountId: z.string().uuid(), active: z.boolean() }).strict().parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "discounts.deactivate");
    const prisma = getPrisma();
    const meta = getRequestMeta();

    const existing = await prisma.discounts.findFirst({ where: { id: data.discountId, organization_id: orgId } });
    if (!existing) throw AppError.notFound("Discount");

    await prisma.discounts.update({
      where: { id: existing.id },
      data: {
        is_active: data.active,
        deactivated_at: data.active ? null : new Date(),
        updated_by: session.userId,
      },
    });
    await logAuditEvent({
      organizationId: orgId,
      actorUserId: session.userId,
      action: data.active ? "discount.reactivated" : "discount.deactivated",
      entityType: "discount",
      entityId: existing.id,
      ...meta,
    });
    return { id: existing.id, isActive: data.active };
  });

export const previewDiscountFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => previewDiscountSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "discounts.apply", data.branchId);
    const prisma = getPrisma();

    const rule = await prisma.discounts.findFirst({
      where: { organization_id: orgId, code: data.code },
      include: {
        discount_plans: { select: { plan_id: true } },
        discount_branches: { select: { branch_id: true } },
      },
    });
    if (!rule) throw AppError.notFound("Discount code");

    const memberUses = await prisma.applied_discounts.count({
      where: { organization_id: orgId, discount_id: rule.id, member_id: data.memberId },
    });

    const evalRes = evaluateDiscount({
      rule: {
        id: rule.id,
        code: rule.code,
        name: rule.name,
        discountType: rule.discount_type as "fixed" | "percentage",
        value: rule.value.toFixed(2),
        currencyCode: rule.currency_code,
        minPurchaseAmount: rule.min_purchase_amount.toFixed(2),
        maxDiscountAmount: rule.max_discount_amount?.toFixed(2) ?? null,
        validFrom: rule.valid_from,
        validUntil: rule.valid_until,
        maxTotalUses: rule.max_total_uses,
        maxUsesPerMember: rule.max_uses_per_member,
        usedCount: rule.used_count,
        appliesToAllPlans: rule.applies_to_all_plans,
        allowedPlanIds: rule.discount_plans.map((p) => p.plan_id),
        appliesToAllBranches: rule.applies_to_all_branches,
        allowedBranchIds: rule.discount_branches.map((b) => b.branch_id),
        requiresOverridePermission: rule.requires_override_permission,
        isActive: rule.is_active,
      },
      baseAmount: data.baseAmount,
      currencyCode: data.currencyCode,
      planId: data.planId,
      branchId: data.branchId,
      memberUsageCount: memberUses,
    });

    return { discountId: rule.id, name: rule.name, code: rule.code, ...evalRes };
  });

export const listDiscountUsageFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid().optional(), discountId: z.string().uuid() }).strict().parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "discounts.view");
    const prisma = getPrisma();

    const rows = await prisma.applied_discounts.findMany({
      where: { organization_id: orgId, discount_id: data.discountId },
      include: {
        members: { select: { first_name: true, last_name: true, member_number: true } },
        branches: { select: { name: true } },
        membership_subscriptions: { select: { subscription_number: true } },
        app_users_applied_discounts_applied_byToapp_users: { select: { full_name: true } },
      },
      orderBy: { created_at: "desc" },
      take: 100,
    });

    return rows.map((r) => ({
      id: r.id,
      memberName: `${r.members.first_name} ${r.members.last_name}`.trim() || r.members.member_number,
      branchName: r.branches.name,
      subscriptionNumber: r.membership_subscriptions.subscription_number,
      computedAmount: r.computed_amount.toFixed(2),
      currencyCode: r.currency_code,
      appliedByName: r.app_users_applied_discounts_applied_byToapp_users.full_name,
      createdAt: r.created_at.toISOString(),
    }));
  });
