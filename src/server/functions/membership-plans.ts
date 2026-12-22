import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { Prisma } from "@/server/db/generated/prisma/client";
import type { JsonObject } from "@/types/api";
import { AppError } from "@/lib/errors";
import { getPrisma } from "@/server/db/client";
import { requireActiveSession, requirePermission } from "@/server/auth/authorization";
import { resolveActiveOrgId } from "@/server/auth/context";
import { getRequestMeta } from "@/server/auth/cookies";
import { logAuditEvent } from "@/server/lib/audit";
import {
  createBenefitTypeSchema,
  createPlanSchema,
  listPlansSchema,
  setPlanStatusSchema,
  updatePlanSchema,
} from "@/features/membership-plans/schemas";
import type { PaginatedResult } from "@/types/api";

export interface PlanSummaryRow {
  id: string;
  planCode: string;
  name: string;
  basePrice: string;
  minAllowedPrice: string;
  currencyCode: string;
  taxRatePercent: string;
  durationValue: number;
  durationUnit: string;
  branchAvailabilityMode: string;
  status: string;
  benefitsCount: number;
  branchesCount: number;
}

export const listBenefitTypesFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid().optional() }).strict().parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "membership_plans.view");
    const prisma = getPrisma();

    const rows = await prisma.membership_benefit_types.findMany({
      where: {
        is_active: true,
        OR: [{ organization_id: null }, { organization_id: orgId }],
      },
      orderBy: [{ sort_order: "asc" }, { name: "asc" }],
    });

    return rows.map((b) => ({
      id: b.id,
      code: b.code,
      name: b.name,
      description: b.description,
      valueType: b.value_type as "boolean" | "integer" | "decimal" | "text" | "branch_list" | "json",
      unitLabel: b.unit_label,
      isSystem: b.is_system,
    }));
  });

export const createBenefitTypeFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => createBenefitTypeSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "membership_plans.create");
    const prisma = getPrisma();
    const meta = getRequestMeta();

    const dup = await prisma.membership_benefit_types.findFirst({
      where: {
        code: data.code,
        OR: [{ organization_id: null }, { organization_id: orgId }],
      },
      select: { id: true },
    });
    if (dup) throw AppError.conflict(`Benefit type code '${data.code}' already exists.`);

    return prisma.$transaction(async (tx) => {
      const created = await tx.membership_benefit_types.create({
        data: {
          organization_id: orgId,
          code: data.code,
          name: data.name,
          description: data.description ?? null,
          value_type: data.valueType,
          unit_label: data.unitLabel ?? null,
          is_system: false,
          is_active: true,
          sort_order: 100,
        },
      });
      await logAuditEvent(
        {
          organizationId: orgId,
          actorUserId: session.userId,
          action: "membership_benefit_type.created",
          entityType: "membership_benefit_type",
          entityId: created.id,
          ...meta,
        },
        tx,
      );
      return { id: created.id, code: created.code };
    });
  });

export const listPlansFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => listPlansSchema.parse(input ?? {}))
  .handler(async ({ data }): Promise<PaginatedResult<PlanSummaryRow>> => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "membership_plans.view");
    const prisma = getPrisma();
    const q = data.query?.trim();

    const where: Prisma.membership_plansWhereInput = {
      organization_id: orgId,
      ...(data.status ? { status: data.status } : {}),
      ...(q
        ? {
            OR: [
              { plan_code: { contains: q, mode: "insensitive" } },
              { name: { contains: q, mode: "insensitive" } },
            ],
          }
        : {}),
      ...(data.branchId
        ? {
            OR: [
              { branch_availability_mode: "all_branches" },
              { branch_availability_mode: "home_branch_only" },
              {
                membership_plan_branches: {
                  some: { branch_id: data.branchId, can_sell: true },
                },
              },
            ],
          }
        : {}),
    };

    const [totalItems, rows] = await Promise.all([
      prisma.membership_plans.count({ where }),
      prisma.membership_plans.findMany({
        where,
        include: {
          _count: {
            select: {
              membership_plan_benefits: true,
              membership_plan_branches: true,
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
      items: rows.map((p) => ({
        id: p.id,
        planCode: p.plan_code,
        name: p.name,
        basePrice: p.base_price.toFixed(2),
        minAllowedPrice: p.min_allowed_price.toFixed(2),
        currencyCode: p.currency_code,
        taxRatePercent: p.tax_rate_percent.toFixed(2),
        durationValue: p.duration_value,
        durationUnit: p.duration_unit,
        branchAvailabilityMode: p.branch_availability_mode,
        status: p.status,
        benefitsCount: p._count.membership_plan_benefits,
        branchesCount: p._count.membership_plan_branches,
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

export const getPlanDetailsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid().optional(), planId: z.string().uuid() }).strict().parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "membership_plans.view");
    const prisma = getPrisma();

    const plan = await prisma.membership_plans.findFirst({
      where: { id: data.planId, organization_id: orgId },
      include: {
        membership_plan_benefits: {
          include: { membership_benefit_types: true },
        },
        membership_plan_branches: {
          include: { branches: { select: { id: true, name: true, branch_code: true } } },
        },
      },
    });
    if (!plan) throw AppError.notFound("Membership plan");

    return {
      id: plan.id,
      planCode: plan.plan_code,
      name: plan.name,
      description: plan.description,
      basePrice: Number(plan.base_price),
      minAllowedPrice: Number(plan.min_allowed_price),
      defaultDiscountAmount: Number(plan.default_discount_amount),
      currencyCode: plan.currency_code,
      taxRatePercent: Number(plan.tax_rate_percent),
      durationValue: plan.duration_value,
      durationUnit: plan.duration_unit as "days" | "weeks" | "months" | "years",
      startDatePolicy: plan.start_date_policy as
        | "purchase_date"
        | "selected_date"
        | "next_billing_cycle"
        | "after_previous",
      allowCustomDuration: plan.allow_custom_duration,
      branchAvailabilityMode: plan.branch_availability_mode as
        | "all_branches"
        | "selected_branches"
        | "home_branch_only",
      status: plan.status,
      benefits: plan.membership_plan_benefits.map((b) => ({
        benefitTypeId: b.benefit_type_id,
        code: b.membership_benefit_types.code,
        name: b.membership_benefit_types.name,
        valueType: b.membership_benefit_types.value_type,
        unitLabel: b.membership_benefit_types.unit_label,
        isEnabled: b.is_enabled,
        configValue: (b.config_value as JsonObject | null) ?? {},
      })),
      branches: plan.membership_plan_branches.map((br) => ({
        branchId: br.branch_id,
        branchName: br.branches.name,
        branchCode: br.branches.branch_code,
        canSell: br.can_sell,
        canAccess: br.can_access,
      })),
    };
  });

export const createPlanFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => createPlanSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "membership_plans.create");
    const prisma = getPrisma();
    const meta = getRequestMeta();

    const dup = await prisma.membership_plans.findUnique({
      where: { organization_id_plan_code: { organization_id: orgId, plan_code: data.planCode } },
      select: { id: true },
    });
    if (dup) throw AppError.conflict(`Plan code '${data.planCode}' already exists.`);

    return prisma.$transaction(async (tx) => {
      const plan = await tx.membership_plans.create({
        data: {
          organization_id: orgId,
          plan_code: data.planCode,
          name: data.name,
          description: data.description ?? null,
          base_price: data.basePrice,
          min_allowed_price: data.minAllowedPrice,
          default_discount_amount: data.defaultDiscountAmount,
          currency_code: data.currencyCode,
          tax_rate_percent: data.taxRatePercent,
          duration_value: data.durationValue,
          duration_unit: data.durationUnit,
          start_date_policy: data.startDatePolicy,
          allow_custom_duration: data.allowCustomDuration,
          branch_availability_mode: data.branchAvailabilityMode,
          status: "active",
          created_by: session.userId,
          updated_by: session.userId,
        },
      });

      if (data.benefits.length > 0) {
        await tx.membership_plan_benefits.createMany({
          data: data.benefits.map((b) => ({
            organization_id: orgId,
            plan_id: plan.id,
            benefit_type_id: b.benefitTypeId,
            is_enabled: b.isEnabled,
            config_value: b.configValue as Prisma.InputJsonValue,
          })),
        });
      }

      if (data.branches.length > 0) {
        await tx.membership_plan_branches.createMany({
          data: data.branches.map((br) => ({
            organization_id: orgId,
            plan_id: plan.id,
            branch_id: br.branchId,
            can_sell: br.canSell,
            can_access: br.canAccess,
          })),
        });
      }

      await logAuditEvent(
        {
          organizationId: orgId,
          actorUserId: session.userId,
          action: "membership_plan.created",
          entityType: "membership_plan",
          entityId: plan.id,
          ...meta,
        },
        tx,
      );
      return { id: plan.id };
    });
  });

export const updatePlanFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => updatePlanSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "membership_plans.update");
    const prisma = getPrisma();
    const meta = getRequestMeta();

    const existing = await prisma.membership_plans.findFirst({
      where: { id: data.planId, organization_id: orgId },
    });
    if (!existing) throw AppError.notFound("Membership plan");

    return prisma.$transaction(async (tx) => {
      const updated = await tx.membership_plans.update({
        where: { id: existing.id },
        data: {
          plan_code: data.planCode,
          name: data.name,
          description: data.description ?? null,
          base_price: data.basePrice,
          min_allowed_price: data.minAllowedPrice,
          default_discount_amount: data.defaultDiscountAmount,
          currency_code: data.currencyCode,
          tax_rate_percent: data.taxRatePercent,
          duration_value: data.durationValue,
          duration_unit: data.durationUnit,
          start_date_policy: data.startDatePolicy,
          allow_custom_duration: data.allowCustomDuration,
          branch_availability_mode: data.branchAvailabilityMode,
          updated_by: session.userId,
        },
      });

      await tx.membership_plan_benefits.deleteMany({ where: { plan_id: existing.id } });
      if (data.benefits.length > 0) {
        await tx.membership_plan_benefits.createMany({
          data: data.benefits.map((b) => ({
            organization_id: orgId,
            plan_id: existing.id,
            benefit_type_id: b.benefitTypeId,
            is_enabled: b.isEnabled,
            config_value: b.configValue as Prisma.InputJsonValue,
          })),
        });
      }

      await tx.membership_plan_branches.deleteMany({ where: { plan_id: existing.id } });
      if (data.branches.length > 0) {
        await tx.membership_plan_branches.createMany({
          data: data.branches.map((br) => ({
            organization_id: orgId,
            plan_id: existing.id,
            branch_id: br.branchId,
            can_sell: br.canSell,
            can_access: br.canAccess,
          })),
        });
      }

      await logAuditEvent(
        {
          organizationId: orgId,
          actorUserId: session.userId,
          action: "membership_plan.updated",
          entityType: "membership_plan",
          entityId: updated.id,
          changes: [
            { fieldName: "base_price", oldValue: existing.base_price.toFixed(2), newValue: updated.base_price.toFixed(2) },
            { fieldName: "name", oldValue: existing.name, newValue: updated.name },
          ],
          ...meta,
        },
        tx,
      );
      return { id: updated.id };
    });
  });

export const setPlanStatusFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => setPlanStatusSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const perm =
      data.status === "inactive" || data.status === "archived"
        ? "membership_plans.delete"
        : "membership_plans.update";
    await requirePermission(session, orgId, perm);
    const prisma = getPrisma();
    const meta = getRequestMeta();

    const existing = await prisma.membership_plans.findFirst({
      where: { id: data.planId, organization_id: orgId },
    });
    if (!existing) throw AppError.notFound("Membership plan");

    return prisma.$transaction(async (tx) => {
      const updated = await tx.membership_plans.update({
        where: { id: existing.id },
        data: { status: data.status, updated_by: session.userId },
      });
      await logAuditEvent(
        {
          organizationId: orgId,
          actorUserId: session.userId,
          action: `membership_plan.status_${data.status}`,
          entityType: "membership_plan",
          entityId: updated.id,
          changes: [{ fieldName: "status", oldValue: existing.status, newValue: data.status }],
          ...meta,
        },
        tx,
      );
      return { id: updated.id, status: updated.status };
    });
  });
