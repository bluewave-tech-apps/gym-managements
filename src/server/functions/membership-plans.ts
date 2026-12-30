import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { Prisma } from "@/server/db/generated/prisma/client";
import type { JsonObject, PaginatedResult } from "@/types/api";
import { AppError } from "@/lib/errors";
import { getPrisma } from "@/server/db/client";
import { requireActiveSession, requirePermission } from "@/server/auth/authorization";
import { resolveActiveOrgId } from "@/server/auth/context";
import { getRequestMeta } from "@/server/auth/cookies";
import { logAuditEvent } from "@/server/lib/audit";
import {
  comparePlanVersionsSchema,
  createBenefitTypeSchema,
  createCustomerTypeSchema,
  createPlanSchema,
  createPlanVersionSchema,
  decidePlanApprovalSchema,
  duplicatePlanSchema,
  listPlansSchema,
  planActionSchema,
  publishPlanVersionSchema,
  submitPlanApprovalSchema,
  updatePlanApprovalSettingSchema,
  updatePlanDraftSchema,
} from "@/features/membership-plans/schemas";

export interface PlanSummaryRow {
  id: string;
  planCode: string;
  name: string;
  planType: string;
  status: string;
  currentPublishedVersionId: string | null;
  publishedVersionNumber: number | null;
  latestVersionNumber: number | null;
  latestVersionStatus: string | null;
  versionsCount: number;
  hasPendingApproval: boolean;
  priceLabel: string;
  durationLabel: string;
  branchAvailabilityMode: string;
  entitlementsCount: number;
}

export interface PlanVersionSummary {
  id: string;
  versionNumber: number;
  status: string;
  nameSnapshot: string;
  durationValue: number;
  durationUnit: string;
  changeSummary: string | null;
  publishedAt: string | null;
  approvedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

type TxClient = Prisma.TransactionClient;

async function writeVersionChildren(
  tx: TxClient,
  orgId: string,
  versionId: string,
  data: {
    prices: Array<{
      currencyId: string;
      amount: number;
      originalAmount?: number | null;
      minAllowedPrice: number;
      defaultDiscountAmount: number;
      taxRatePercent: number;
      taxInclusive: boolean;
      isActive: boolean;
      validFrom?: string;
      validUntil?: string | null;
    }>;
    entitlements: Array<{
      benefitTypeId: string;
      isEnabled: boolean;
      isOptional: boolean;
      isUnlimited: boolean;
      quantity?: number | null;
      limitType: "unlimited" | "limited" | "boolean";
      resetPolicy: "never" | "daily" | "weekly" | "monthly" | "subscription_period";
      resetAnchor: "subscription" | "calendar";
      carryForwardPolicy: "none" | "allowed";
      carryForwardLimit?: number | null;
      freezeBehavior: "pause_validity" | "preserve_balance" | "continue_validity";
      usageRules: Record<string, unknown>;
      configValue: Record<string, unknown>;
    }>;
    freezePolicy: {
      isEnabled: boolean;
      maxFreezeCount: number;
      maxFreezeDays: number;
      minFreezeDays: number;
      maxSingleFreezeDays: number;
      requiresApproval: boolean;
      freezeFeeAmount: number;
    };
    guestPassPolicy: {
      isEnabled: boolean;
      isUnlimited: boolean;
      quantity?: number | null;
      resetPolicy: "never" | "daily" | "weekly" | "monthly" | "subscription_period";
      maxPerGuestPerMonth?: number | null;
      sameBranchOnly: boolean;
      requiresApproval: boolean;
      guestRestrictions: Record<string, unknown>;
    };
    classPolicy: {
      isEnabled: boolean;
      consumptionMode: "booking_based" | "attendance_based" | "both";
      noShowConsumes: boolean;
      lateCancelConsumes: boolean;
      maxBookingsPerDay?: number | null;
      maxBookingsPerWeek?: number | null;
      advanceBookingDays?: number | null;
      cancellationDeadlineMinutes?: number | null;
      allowWaitlist: boolean;
      notes?: string | null;
    };
    branches: Array<{
      branchId: string;
      accessRule: "allow" | "exclude";
      canSell: boolean;
      canAccess: boolean;
    }>;
    customerTypeIds: string[];
    restrictions: {
      minAge?: number | null;
      maxAge?: number | null;
      genderRestriction: "any" | "male" | "female";
      maxActiveSubscriptionsPerMember?: number | null;
      maxTotalSales?: number | null;
      newMembersOnly: boolean;
      allowRenewal: boolean;
      allowUpgrade: boolean;
      allowDowngrade: boolean;
      purchaseWindowStart?: string | null;
      purchaseWindowEnd?: string | null;
    };
    salesChannels: Array<{
      channelCode: "front_desk" | "online" | "mobile_app" | "corporate_portal" | "partner_api";
      isEnabled: boolean;
      availableFrom?: string | null;
      availableUntil?: string | null;
    }>;
  },
) {
  await tx.membership_plan_prices.deleteMany({ where: { plan_version_id: versionId } });
  await tx.membership_plan_prices.createMany({
    data: data.prices.map((p) => ({
      organization_id: orgId,
      plan_version_id: versionId,
      currency_id: p.currencyId,
      amount: p.amount,
      original_amount: p.originalAmount ?? null,
      min_allowed_price: p.minAllowedPrice,
      default_discount_amount: p.defaultDiscountAmount,
      tax_rate_percent: p.taxRatePercent,
      tax_inclusive: p.taxInclusive,
      is_active: p.isActive,
      valid_from: p.validFrom ? new Date(p.validFrom) : new Date(),
      valid_until: p.validUntil ? new Date(p.validUntil) : null,
    })),
  });

  await tx.membership_plan_entitlements.deleteMany({ where: { plan_version_id: versionId } });
  if (data.entitlements.length > 0) {
    await tx.membership_plan_entitlements.createMany({
      data: data.entitlements.map((e) => ({
        organization_id: orgId,
        plan_version_id: versionId,
        benefit_type_id: e.benefitTypeId,
        is_enabled: e.isEnabled,
        is_optional: e.isOptional,
        is_unlimited: e.limitType === "unlimited" ? true : e.isUnlimited,
        quantity: e.limitType === "limited" ? (e.quantity ?? 0) : null,
        limit_type: e.limitType,
        reset_policy: e.resetPolicy,
        reset_anchor: e.resetAnchor,
        carry_forward_policy: e.carryForwardPolicy,
        carry_forward_limit: e.carryForwardLimit ?? null,
        freeze_behavior: e.freezeBehavior,
        usage_rules: e.usageRules as Prisma.InputJsonValue,
        config_value: (
          Object.keys(e.configValue).length > 0
            ? e.configValue
            : e.limitType === "limited"
              ? { value: e.quantity ?? 0 }
              : e.limitType === "boolean"
                ? { value: e.isEnabled }
                : { unlimited: true }
        ) as Prisma.InputJsonValue,
      })),
    });
  }

  await tx.membership_plan_freeze_policies.deleteMany({ where: { plan_version_id: versionId } });
  await tx.membership_plan_freeze_policies.create({
    data: {
      organization_id: orgId,
      plan_version_id: versionId,
      is_enabled: data.freezePolicy.isEnabled,
      max_freeze_count: data.freezePolicy.isEnabled ? data.freezePolicy.maxFreezeCount : 0,
      max_freeze_days: data.freezePolicy.isEnabled ? data.freezePolicy.maxFreezeDays : 0,
      min_freeze_days: data.freezePolicy.isEnabled ? data.freezePolicy.minFreezeDays : 0,
      max_single_freeze_days: data.freezePolicy.isEnabled ? data.freezePolicy.maxSingleFreezeDays : 0,
      requires_approval: data.freezePolicy.requiresApproval,
      freeze_fee_amount: data.freezePolicy.freezeFeeAmount,
    },
  });

  await tx.membership_plan_guest_pass_policies.deleteMany({ where: { plan_version_id: versionId } });
  await tx.membership_plan_guest_pass_policies.create({
    data: {
      organization_id: orgId,
      plan_version_id: versionId,
      is_enabled: data.guestPassPolicy.isEnabled,
      is_unlimited: data.guestPassPolicy.isUnlimited,
      quantity:
        data.guestPassPolicy.isEnabled && !data.guestPassPolicy.isUnlimited
          ? (data.guestPassPolicy.quantity ?? 1)
          : null,
      reset_policy: data.guestPassPolicy.resetPolicy,
      max_per_guest_per_month: data.guestPassPolicy.maxPerGuestPerMonth ?? null,
      same_branch_only: data.guestPassPolicy.sameBranchOnly,
      requires_approval: data.guestPassPolicy.requiresApproval,
      guest_restrictions: data.guestPassPolicy.guestRestrictions as Prisma.InputJsonValue,
    },
  });

  await tx.membership_plan_class_policies.deleteMany({ where: { plan_version_id: versionId } });
  await tx.membership_plan_class_policies.create({
    data: {
      organization_id: orgId,
      plan_version_id: versionId,
      is_enabled: data.classPolicy.isEnabled,
      consumption_mode: data.classPolicy.consumptionMode,
      no_show_consumes: data.classPolicy.noShowConsumes,
      late_cancel_consumes: data.classPolicy.lateCancelConsumes,
      max_bookings_per_day: data.classPolicy.maxBookingsPerDay ?? null,
      max_bookings_per_week: data.classPolicy.maxBookingsPerWeek ?? null,
      advance_booking_days: data.classPolicy.advanceBookingDays ?? null,
      cancellation_deadline_minutes: data.classPolicy.cancellationDeadlineMinutes ?? null,
      allow_waitlist: data.classPolicy.allowWaitlist,
      notes: data.classPolicy.notes ?? null,
    },
  });

  await tx.membership_plan_branch_access.deleteMany({ where: { plan_version_id: versionId } });
  if (data.branches.length > 0) {
    await tx.membership_plan_branch_access.createMany({
      data: data.branches.map((br) => ({
        organization_id: orgId,
        plan_version_id: versionId,
        branch_id: br.branchId,
        access_rule: br.accessRule,
        can_sell: br.accessRule === "exclude" ? false : br.canSell,
        can_access: br.accessRule === "exclude" ? false : br.canAccess,
      })),
    });
  }

  await tx.membership_plan_customer_types.deleteMany({ where: { plan_version_id: versionId } });
  const uniqueCtIds = [...new Set(data.customerTypeIds)];
  if (uniqueCtIds.length > 0) {
    await tx.membership_plan_customer_types.createMany({
      data: uniqueCtIds.map((ctId) => ({
        organization_id: orgId,
        plan_version_id: versionId,
        customer_type_id: ctId,
      })),
    });
  }

  await tx.membership_plan_restrictions.deleteMany({ where: { plan_version_id: versionId } });
  await tx.membership_plan_restrictions.create({
    data: {
      organization_id: orgId,
      plan_version_id: versionId,
      min_age: data.restrictions.minAge ?? null,
      max_age: data.restrictions.maxAge ?? null,
      gender_restriction: data.restrictions.genderRestriction,
      max_active_subscriptions_per_member: data.restrictions.maxActiveSubscriptionsPerMember ?? null,
      max_total_sales: data.restrictions.maxTotalSales ?? null,
      new_members_only: data.restrictions.newMembersOnly,
      allow_renewal: data.restrictions.allowRenewal,
      allow_upgrade: data.restrictions.allowUpgrade,
      allow_downgrade: data.restrictions.allowDowngrade,
      purchase_window_start: data.restrictions.purchaseWindowStart
        ? new Date(data.restrictions.purchaseWindowStart)
        : null,
      purchase_window_end: data.restrictions.purchaseWindowEnd
        ? new Date(data.restrictions.purchaseWindowEnd)
        : null,
    },
  });

  await tx.membership_plan_sales_channels.deleteMany({ where: { plan_version_id: versionId } });
  if (data.salesChannels.length > 0) {
    await tx.membership_plan_sales_channels.createMany({
      data: data.salesChannels.map((ch) => ({
        organization_id: orgId,
        plan_version_id: versionId,
        channel_code: ch.channelCode,
        is_enabled: ch.isEnabled,
        available_from: ch.availableFrom ? new Date(ch.availableFrom) : null,
        available_until: ch.availableUntil ? new Date(ch.availableUntil) : null,
      })),
    });
  }
}

export const listCurrenciesFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => z.object({}).strict().parse(input ?? {}))
  .handler(async () => {
    await requireActiveSession();
    const prisma = getPrisma();
    const rows = await prisma.currencies.findMany({
      where: { is_active: true, decimal_places: { lte: 2 } },
      orderBy: [{ code: "asc" }],
    });
    return rows.map((c) => ({
      id: c.id,
      code: c.code,
      name: c.name,
      symbol: c.symbol,
      decimalPlaces: c.decimal_places,
    }));
  });

export const listCustomerTypesFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid().optional() }).strict().parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();
    const rows = await prisma.customer_types.findMany({
      where: {
        is_active: true,
        OR: [{ organization_id: null }, { organization_id: orgId }],
      },
      orderBy: [{ sort_order: "asc" }, { name: "asc" }],
    });
    return rows.map((ct) => ({
      id: ct.id,
      code: ct.code,
      name: ct.name,
      description: ct.description,
      isSystem: ct.is_system,
    }));
  });

export const createCustomerTypeFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => createCustomerTypeSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "membership_plans.manage_customer_eligibility");
    const prisma = getPrisma();

    const dup = await prisma.customer_types.findFirst({
      where: { code: data.code, OR: [{ organization_id: null }, { organization_id: orgId }] },
      select: { id: true },
    });
    if (dup) throw AppError.conflict(`Customer type '${data.code}' already exists.`);

    const created = await prisma.customer_types.create({
      data: {
        organization_id: orgId,
        code: data.code,
        name: data.name,
        description: data.description ?? null,
        is_system: false,
        is_active: true,
        sort_order: 100,
      },
    });
    return { id: created.id, code: created.code, name: created.name };
  });

export const listEntitlementCategoriesFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid().optional() }).strict().parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();
    const rows = await prisma.membership_entitlement_categories.findMany({
      where: {
        is_active: true,
        OR: [{ organization_id: null }, { organization_id: orgId }],
      },
      orderBy: [{ sort_order: "asc" }, { name: "asc" }],
    });
    return rows.map((c) => ({ id: c.id, code: c.code, name: c.name, description: c.description }));
  });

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
      include: { membership_entitlement_categories: { select: { code: true, name: true } } },
      orderBy: [{ sort_order: "asc" }, { name: "asc" }],
    });

    return rows.map((b) => ({
      id: b.id,
      code: b.code,
      name: b.name,
      description: b.description,
      valueType: b.value_type as "boolean" | "integer" | "decimal" | "text" | "branch_list" | "json",
      unitLabel: b.unit_label,
      category: b.membership_entitlement_categories?.name ?? b.category,
      defaultLimitType: b.default_limit_type as "unlimited" | "limited" | "boolean",
      defaultResetPolicy: b.default_reset_policy as "never" | "daily" | "weekly" | "monthly",
      defaultFreezeBehavior: b.default_freeze_behavior as
        | "pause_validity"
        | "preserve_balance"
        | "continue_validity",
      isSystem: b.is_system,
    }));
  });

export const createBenefitTypeFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => createBenefitTypeSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "membership_plans.manage_entitlements");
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
          category_id: data.categoryId ?? null,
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

export const getMembershipPlanSettingsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid().optional() }).strict().parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "membership_plans.view");
    const prisma = getPrisma();
    const settings = await prisma.membership_settings.findUnique({
      where: { organization_id: orgId },
      select: {
        require_membership_plan_approval: true,
        multi_branch_access_mode: true,
        default_tax_rate_percent: true,
      },
    });
    return {
      requireMembershipPlanApproval: settings?.require_membership_plan_approval ?? false,
      multiBranchAccessMode: settings?.multi_branch_access_mode ?? "all_branches",
      defaultTaxRatePercent: Number(settings?.default_tax_rate_percent ?? 0),
    };
  });

export const updatePlanApprovalSettingFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => updatePlanApprovalSettingSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "settings.update");
    const prisma = getPrisma();
    const meta = getRequestMeta();

    const updated = await prisma.membership_settings.upsert({
      where: { organization_id: orgId },
      update: { require_membership_plan_approval: data.requireMembershipPlanApproval },
      create: {
        organization_id: orgId,
        require_membership_plan_approval: data.requireMembershipPlanApproval,
      },
    });
    await logAuditEvent({
      organizationId: orgId,
      actorUserId: session.userId,
      action: "membership_settings.plan_approval_toggled",
      entityType: "membership_settings",
      entityId: orgId,
      changes: [
        {
          fieldName: "require_membership_plan_approval",
          oldValue: String(!data.requireMembershipPlanApproval),
          newValue: String(data.requireMembershipPlanApproval),
        },
      ],
      ...meta,
    });
    return { requireMembershipPlanApproval: updated.require_membership_plan_approval };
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
      ...(data.planType ? { plan_type: data.planType } : {}),
      ...(q
        ? {
            OR: [
              { plan_code: { contains: q, mode: "insensitive" } },
              { name: { contains: q, mode: "insensitive" } },
            ],
          }
        : {}),
    };

    const [totalItems, rows] = await Promise.all([
      prisma.membership_plans.count({ where }),
      prisma.membership_plans.findMany({
        where,
        include: {
          membership_plan_versions_membership_plan_versions_organization_id_membership_plan_idTomembership_plans:
            {
              orderBy: { version_number: "desc" },
              include: {
                membership_plan_prices: {
                  where: { is_active: true },
                  include: { currencies: { select: { code: true } } },
                  orderBy: { valid_from: "desc" },
                  take: 1,
                },
                _count: { select: { membership_plan_entitlements: true } },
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
      items: rows.map((p) => {
        const versions =
          p.membership_plan_versions_membership_plan_versions_organization_id_membership_plan_idTomembership_plans;
        const published =
          versions.find((v) => v.id === p.current_published_version_id) ??
          versions.find((v) => v.status === "published") ??
          null;
        const latest = versions[0] ?? null;
        const displayVer = published ?? latest;
        const price = displayVer?.membership_plan_prices[0] ?? null;
        return {
          id: p.id,
          planCode: p.plan_code,
          name: displayVer?.name_snapshot ?? p.name,
          planType: p.plan_type,
          status: p.status,
          currentPublishedVersionId: p.current_published_version_id,
          publishedVersionNumber: published?.version_number ?? null,
          latestVersionNumber: latest?.version_number ?? null,
          latestVersionStatus: latest?.status ?? null,
          versionsCount: versions.length,
          hasPendingApproval: versions.some((v) => v.status === "pending_approval"),
          priceLabel: price ? `${price.amount.toFixed(2)} ${price.currencies.code}` : "—",
          durationLabel: displayVer ? `${displayVer.duration_value} ${displayVer.duration_unit}` : "—",
          branchAvailabilityMode: displayVer?.branch_availability_mode ?? "all_branches",
          entitlementsCount: displayVer?._count.membership_plan_entitlements ?? 0,
        };
      }),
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
    z
      .object({
        organizationId: z.string().uuid().optional(),
        planId: z.string().uuid(),
        versionId: z.string().uuid().optional(),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "membership_plans.view");
    const prisma = getPrisma();

    const plan = await prisma.membership_plans.findFirst({
      where: { id: data.planId, organization_id: orgId },
      include: {
        membership_plan_versions_membership_plan_versions_organization_id_membership_plan_idTomembership_plans:
          { orderBy: { version_number: "desc" } },
      },
    });
    if (!plan) throw AppError.notFound("Membership plan");

    const versions =
      plan.membership_plan_versions_membership_plan_versions_organization_id_membership_plan_idTomembership_plans;
    const selectedVersionId =
      data.versionId ??
      versions[0]?.id ??
      plan.current_published_version_id ??
      null;

    if (!selectedVersionId) {
      throw AppError.notFound("Plan version");
    }

    const [
      version,
      prices,
      entitlements,
      freezePolicy,
      guestPassPolicy,
      classPolicy,
      branches,
      customerTypes,
      restrictions,
      salesChannels,
      approvalRequests,
      settings,
    ] = await Promise.all([
      prisma.membership_plan_versions.findFirst({
        where: { id: selectedVersionId, organization_id: orgId, membership_plan_id: plan.id },
      }),
      prisma.membership_plan_prices.findMany({
        where: { plan_version_id: selectedVersionId, organization_id: orgId },
        include: { currencies: true },
        orderBy: [{ is_active: "desc" }, { valid_from: "desc" }],
      }),
      prisma.membership_plan_entitlements.findMany({
        where: { plan_version_id: selectedVersionId, organization_id: orgId },
        include: { membership_benefit_types: true },
      }),
      prisma.membership_plan_freeze_policies.findFirst({
        where: { plan_version_id: selectedVersionId, organization_id: orgId },
      }),
      prisma.membership_plan_guest_pass_policies.findFirst({
        where: { plan_version_id: selectedVersionId, organization_id: orgId },
      }),
      prisma.membership_plan_class_policies.findFirst({
        where: { plan_version_id: selectedVersionId, organization_id: orgId },
      }),
      prisma.membership_plan_branch_access.findMany({
        where: { plan_version_id: selectedVersionId, organization_id: orgId },
        include: { branches: { select: { id: true, name: true, branch_code: true } } },
      }),
      prisma.membership_plan_customer_types.findMany({
        where: { plan_version_id: selectedVersionId, organization_id: orgId },
        include: { customer_types: { select: { id: true, code: true, name: true } } },
      }),
      prisma.membership_plan_restrictions.findFirst({
        where: { plan_version_id: selectedVersionId, organization_id: orgId },
      }),
      prisma.membership_plan_sales_channels.findMany({
        where: { plan_version_id: selectedVersionId, organization_id: orgId },
      }),
      prisma.membership_plan_approval_requests.findMany({
        where: { plan_version_id: selectedVersionId, organization_id: orgId },
        include: {
          app_users_membership_plan_approval_requests_requested_byToapp_users: {
            select: { full_name: true },
          },
          app_users_membership_plan_approval_requests_decided_byToapp_users: {
            select: { full_name: true },
          },
        },
        orderBy: { requested_at: "desc" },
      }),
      prisma.membership_settings.findUnique({
        where: { organization_id: orgId },
        select: { require_membership_plan_approval: true },
      }),
    ]);

    if (!version) throw AppError.notFound("Plan version");

    return {
      id: plan.id,
      planCode: plan.plan_code,
      name: plan.name,
      description: plan.description,
      planType: plan.plan_type as
        | "standard"
        | "trial"
        | "student"
        | "corporate"
        | "family"
        | "pt_package"
        | "class_pack"
        | "day_pass",
      status: plan.status,
      currentPublishedVersionId: plan.current_published_version_id,
      archivedAt: plan.archived_at?.toISOString() ?? null,
      requireMembershipPlanApproval: settings?.require_membership_plan_approval ?? false,
      versions: versions.map(
        (v): PlanVersionSummary => ({
          id: v.id,
          versionNumber: v.version_number,
          status: v.status,
          nameSnapshot: v.name_snapshot,
          durationValue: v.duration_value,
          durationUnit: v.duration_unit,
          changeSummary: v.change_summary,
          publishedAt: v.published_at?.toISOString() ?? null,
          approvedAt: v.approved_at?.toISOString() ?? null,
          createdAt: v.created_at.toISOString(),
          updatedAt: v.updated_at.toISOString(),
        }),
      ),
      selectedVersion: {
        id: version.id,
        versionNumber: version.version_number,
        status: version.status,
        isEditable: version.status === "draft" || version.status === "rejected",
        nameSnapshot: version.name_snapshot,
        descriptionSnapshot: version.description_snapshot ?? "",
        durationValue: version.duration_value,
        durationUnit: version.duration_unit as "days" | "weeks" | "months" | "years",
        startDatePolicy: version.start_date_policy as
          | "purchase_date"
          | "selected_date"
          | "next_billing_cycle"
          | "after_previous",
        allowCustomDuration: version.allow_custom_duration,
        branchAvailabilityMode: version.branch_availability_mode as
          | "all_branches"
          | "selected_branches"
          | "home_branch_only",
        customerEligibilityMode: version.customer_eligibility_mode as "all" | "selected",
        classConsumptionMode: version.class_consumption_mode as
          | "booking_based"
          | "attendance_based"
          | "both",
        effectiveFrom: version.effective_from?.toISOString() ?? null,
        effectiveUntil: version.effective_until?.toISOString() ?? null,
        changeSummary: version.change_summary ?? "",
        publishedAt: version.published_at?.toISOString() ?? null,
        approvedAt: version.approved_at?.toISOString() ?? null,
        prices: prices.map((p) => ({
          id: p.id,
          currencyId: p.currency_id,
          currencyCode: p.currencies.code,
          amount: Number(p.amount),
          originalAmount: p.original_amount ? Number(p.original_amount) : null,
          minAllowedPrice: Number(p.min_allowed_price),
          defaultDiscountAmount: Number(p.default_discount_amount),
          taxRatePercent: Number(p.tax_rate_percent),
          taxInclusive: p.tax_inclusive,
          isActive: p.is_active,
          validFrom: p.valid_from.toISOString(),
          validUntil: p.valid_until?.toISOString() ?? null,
        })),
        entitlements: entitlements.map((e) => ({
          id: e.id,
          benefitTypeId: e.benefit_type_id,
          code: e.membership_benefit_types.code,
          name: e.membership_benefit_types.name,
          valueType: e.membership_benefit_types.value_type,
          unitLabel: e.membership_benefit_types.unit_label,
          isEnabled: e.is_enabled,
          isOptional: e.is_optional,
          isUnlimited: e.is_unlimited,
          quantity: e.quantity,
          limitType: e.limit_type as "unlimited" | "limited" | "boolean",
          resetPolicy: e.reset_policy as
            | "never"
            | "daily"
            | "weekly"
            | "monthly"
            | "subscription_period",
          resetAnchor: e.reset_anchor as "subscription" | "calendar",
          carryForwardPolicy: e.carry_forward_policy as "none" | "allowed",
          carryForwardLimit: e.carry_forward_limit,
          freezeBehavior: e.freeze_behavior as
            | "pause_validity"
            | "preserve_balance"
            | "continue_validity",
          usageRules: (e.usage_rules as JsonObject | null) ?? {},
          configValue: (e.config_value as JsonObject | null) ?? {},
        })),
        freezePolicy: {
          isEnabled: freezePolicy?.is_enabled ?? false,
          maxFreezeCount: freezePolicy?.max_freeze_count ?? 0,
          maxFreezeDays: freezePolicy?.max_freeze_days ?? 0,
          minFreezeDays: freezePolicy?.min_freeze_days ?? 0,
          maxSingleFreezeDays: freezePolicy?.max_single_freeze_days ?? 0,
          requiresApproval: freezePolicy?.requires_approval ?? true,
          freezeFeeAmount: Number(freezePolicy?.freeze_fee_amount ?? 0),
        },
        guestPassPolicy: {
          isEnabled: guestPassPolicy?.is_enabled ?? false,
          isUnlimited: guestPassPolicy?.is_unlimited ?? false,
          quantity: guestPassPolicy?.quantity ?? null,
          resetPolicy: (guestPassPolicy?.reset_policy ?? "subscription_period") as
            | "never"
            | "daily"
            | "weekly"
            | "monthly"
            | "subscription_period",
          maxPerGuestPerMonth: guestPassPolicy?.max_per_guest_per_month ?? null,
          sameBranchOnly: guestPassPolicy?.same_branch_only ?? false,
          requiresApproval: guestPassPolicy?.requires_approval ?? false,
          guestRestrictions: (guestPassPolicy?.guest_restrictions as JsonObject | null) ?? {},
        },
        classPolicy: {
          isEnabled: classPolicy?.is_enabled ?? false,
          consumptionMode: (classPolicy?.consumption_mode ?? version.class_consumption_mode) as
            | "booking_based"
            | "attendance_based"
            | "both",
          noShowConsumes: classPolicy?.no_show_consumes ?? false,
          lateCancelConsumes: classPolicy?.late_cancel_consumes ?? false,
          maxBookingsPerDay: classPolicy?.max_bookings_per_day ?? null,
          maxBookingsPerWeek: classPolicy?.max_bookings_per_week ?? null,
          advanceBookingDays: classPolicy?.advance_booking_days ?? null,
          cancellationDeadlineMinutes: classPolicy?.cancellation_deadline_minutes ?? null,
          allowWaitlist: classPolicy?.allow_waitlist ?? true,
          notes: classPolicy?.notes ?? null,
        },
        branches: branches.map((b) => ({
          branchId: b.branch_id,
          branchName: b.branches.name,
          branchCode: b.branches.branch_code,
          accessRule: b.access_rule as "allow" | "exclude",
          canSell: b.can_sell,
          canAccess: b.can_access,
        })),
        customerTypeIds: customerTypes.map((ct) => ct.customer_type_id),
        customerTypes: customerTypes.map((ct) => ({
          id: ct.customer_types.id,
          code: ct.customer_types.code,
          name: ct.customer_types.name,
        })),
        restrictions: {
          minAge: restrictions?.min_age ?? null,
          maxAge: restrictions?.max_age ?? null,
          genderRestriction: (restrictions?.gender_restriction ?? "any") as
            | "any"
            | "male"
            | "female",
          maxActiveSubscriptionsPerMember: restrictions?.max_active_subscriptions_per_member ?? null,
          maxTotalSales: restrictions?.max_total_sales ?? null,
          newMembersOnly: restrictions?.new_members_only ?? false,
          allowRenewal: restrictions?.allow_renewal ?? true,
          allowUpgrade: restrictions?.allow_upgrade ?? true,
          allowDowngrade: restrictions?.allow_downgrade ?? true,
          purchaseWindowStart: restrictions?.purchase_window_start?.toISOString() ?? null,
          purchaseWindowEnd: restrictions?.purchase_window_end?.toISOString() ?? null,
        },
        salesChannels: salesChannels.map((ch) => ({
          channelCode: ch.channel_code as
            | "front_desk"
            | "online"
            | "mobile_app"
            | "corporate_portal"
            | "partner_api",
          isEnabled: ch.is_enabled,
          availableFrom: ch.available_from?.toISOString() ?? null,
          availableUntil: ch.available_until?.toISOString() ?? null,
        })),
        approvalRequests: approvalRequests.map((r) => ({
          id: r.id,
          status: r.status,
          requestedBy: r.requested_by,
          requestedByName:
            r.app_users_membership_plan_approval_requests_requested_byToapp_users.full_name,
          requestedAt: r.requested_at.toISOString(),
          requestComments: r.request_comments,
          decidedByName:
            r.app_users_membership_plan_approval_requests_decided_byToapp_users?.full_name ?? null,
          decidedAt: r.decided_at?.toISOString() ?? null,
          decisionComments: r.decision_comments,
          requireApprovalSnapshot: r.require_approval_snapshot,
        })),
      },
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
          plan_type: data.planType,
          status: "draft",
          created_by: session.userId,
          updated_by: session.userId,
        },
      });

      const version = await tx.membership_plan_versions.create({
        data: {
          organization_id: orgId,
          membership_plan_id: plan.id,
          version_number: 1,
          status: "draft",
          name_snapshot: data.name,
          description_snapshot: data.description ?? null,
          duration_value: data.durationValue,
          duration_unit: data.durationUnit,
          start_date_policy: data.startDatePolicy,
          allow_custom_duration: data.allowCustomDuration,
          branch_availability_mode: data.branchAvailabilityMode,
          customer_eligibility_mode: data.customerEligibilityMode,
          class_consumption_mode: data.classPolicy.consumptionMode,
          effective_from: data.effectiveFrom ? new Date(data.effectiveFrom) : null,
          effective_until: data.effectiveUntil ? new Date(data.effectiveUntil) : null,
          change_summary: data.changeSummary ?? "Initial draft",
          created_by: session.userId,
        },
      });

      await writeVersionChildren(tx, orgId, version.id, data);

      await tx.$executeRaw`
        SELECT app_security.log_plan_audit(
          ${orgId}::uuid, ${plan.id}::uuid, ${version.id}::uuid, ${session.userId}::uuid,
          'membership_plan.created', 'membership_plan', ${plan.id}::uuid,
          NULL, jsonb_build_object('plan_code', ${data.planCode}::text, 'name', ${data.name}::text),
          'Initial plan and draft v1 created', true, 'backend'
        )
      `;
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

      return { id: plan.id, versionId: version.id };
    });
  });

export const updatePlanDraftFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => updatePlanDraftSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "membership_plans.update");
    const prisma = getPrisma();

    const version = await prisma.membership_plan_versions.findFirst({
      where: {
        id: data.versionId,
        membership_plan_id: data.planId,
        organization_id: orgId,
      },
    });
    if (!version) throw AppError.notFound("Plan version");
    if (version.status !== "draft" && version.status !== "rejected") {
      throw AppError.validation(
        `Version v${version.version_number} is '${version.status}' and cannot be edited directly. Create a new draft version instead.`,
      );
    }

    return prisma.$transaction(async (tx) => {
      if (data.planType) {
        await tx.membership_plans.update({
          where: { id: data.planId },
          data: { plan_type: data.planType, name: data.name, description: data.description ?? null, updated_by: session.userId },
        });
      }

      await tx.membership_plan_versions.update({
        where: { id: version.id },
        data: {
          name_snapshot: data.name,
          description_snapshot: data.description ?? null,
          duration_value: data.durationValue,
          duration_unit: data.durationUnit,
          start_date_policy: data.startDatePolicy,
          allow_custom_duration: data.allowCustomDuration,
          branch_availability_mode: data.branchAvailabilityMode,
          customer_eligibility_mode: data.customerEligibilityMode,
          class_consumption_mode: data.classPolicy.consumptionMode,
          effective_from: data.effectiveFrom ? new Date(data.effectiveFrom) : null,
          effective_until: data.effectiveUntil ? new Date(data.effectiveUntil) : null,
          change_summary: data.changeSummary ?? version.change_summary,
        },
      });

      await writeVersionChildren(tx, orgId, version.id, data);

      await tx.$executeRaw`
        SELECT app_security.log_plan_audit(
          ${orgId}::uuid, ${data.planId}::uuid, ${version.id}::uuid, ${session.userId}::uuid,
          'membership_plan.draft_updated', 'membership_plan_version', ${version.id}::uuid,
          NULL, jsonb_build_object('version_number', ${version.version_number}::int, 'name', ${data.name}::text),
          ${data.changeSummary ?? null}::text, false, 'backend'
        )
      `;

      return { id: data.planId, versionId: version.id };
    });
  });

export const createPlanVersionFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => createPlanVersionSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "membership_plans.create_version");
    const prisma = getPrisma();

    const rows = await prisma.$queryRaw<Array<{ id: string }>>`
      SELECT app_security.create_plan_draft_version(
        ${orgId}::uuid,
        ${data.planId}::uuid,
        ${data.sourceVersionId}::uuid,
        ${session.userId}::uuid,
        ${data.changeSummary ?? null}::text
      ) AS id
    `;
    const newVersionId = rows[0]?.id;
    if (!newVersionId) throw AppError.internal("Failed to create draft version");
    return { planId: data.planId, versionId: newVersionId };
  });

export const duplicatePlanFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => duplicatePlanSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "membership_plans.duplicate");
    const prisma = getPrisma();

    const dup = await prisma.membership_plans.findUnique({
      where: { organization_id_plan_code: { organization_id: orgId, plan_code: data.newPlanCode } },
      select: { id: true },
    });
    if (dup) throw AppError.conflict(`Plan code '${data.newPlanCode}' already exists.`);

    const sourcePlan = await prisma.membership_plans.findFirst({
      where: { id: data.sourcePlanId, organization_id: orgId },
      include: {
        membership_plan_versions_membership_plan_versions_organization_id_membership_plan_idTomembership_plans:
          { orderBy: { version_number: "desc" }, take: 1 },
      },
    });
    if (!sourcePlan) throw AppError.notFound("Source membership plan");

    const sourceVersionId =
      data.sourceVersionId ??
      sourcePlan.current_published_version_id ??
      sourcePlan.membership_plan_versions_membership_plan_versions_organization_id_membership_plan_idTomembership_plans[0]?.id;
    if (!sourceVersionId) throw AppError.notFound("Source plan version");

    const [srcVer, prices, ents, freeze, guest, cls, branches, cts, rest, channels] =
      await Promise.all([
        prisma.membership_plan_versions.findFirstOrThrow({ where: { id: sourceVersionId, organization_id: orgId } }),
        prisma.membership_plan_prices.findMany({ where: { plan_version_id: sourceVersionId, organization_id: orgId } }),
        prisma.membership_plan_entitlements.findMany({ where: { plan_version_id: sourceVersionId, organization_id: orgId } }),
        prisma.membership_plan_freeze_policies.findFirst({ where: { plan_version_id: sourceVersionId, organization_id: orgId } }),
        prisma.membership_plan_guest_pass_policies.findFirst({ where: { plan_version_id: sourceVersionId, organization_id: orgId } }),
        prisma.membership_plan_class_policies.findFirst({ where: { plan_version_id: sourceVersionId, organization_id: orgId } }),
        prisma.membership_plan_branch_access.findMany({ where: { plan_version_id: sourceVersionId, organization_id: orgId } }),
        prisma.membership_plan_customer_types.findMany({ where: { plan_version_id: sourceVersionId, organization_id: orgId } }),
        prisma.membership_plan_restrictions.findFirst({ where: { plan_version_id: sourceVersionId, organization_id: orgId } }),
        prisma.membership_plan_sales_channels.findMany({ where: { plan_version_id: sourceVersionId, organization_id: orgId } }),
      ]);

    return prisma.$transaction(async (tx) => {
      const plan = await tx.membership_plans.create({
        data: {
          organization_id: orgId,
          plan_code: data.newPlanCode,
          name: data.newName,
          description: srcVer.description_snapshot,
          plan_type: sourcePlan.plan_type,
          status: "draft",
          created_by: session.userId,
          updated_by: session.userId,
        },
      });
      const version = await tx.membership_plan_versions.create({
        data: {
          organization_id: orgId,
          membership_plan_id: plan.id,
          version_number: 1,
          status: "draft",
          name_snapshot: data.newName,
          description_snapshot: srcVer.description_snapshot,
          duration_value: srcVer.duration_value,
          duration_unit: srcVer.duration_unit,
          start_date_policy: srcVer.start_date_policy,
          allow_custom_duration: srcVer.allow_custom_duration,
          branch_availability_mode: srcVer.branch_availability_mode,
          customer_eligibility_mode: srcVer.customer_eligibility_mode,
          class_consumption_mode: srcVer.class_consumption_mode,
          change_summary: `Duplicated from ${sourcePlan.plan_code} v${srcVer.version_number}`,
          created_by: session.userId,
        },
      });

      await writeVersionChildren(tx, orgId, version.id, {
        prices: prices.map((p) => ({
          currencyId: p.currency_id,
          amount: Number(p.amount),
          originalAmount: p.original_amount ? Number(p.original_amount) : null,
          minAllowedPrice: Number(p.min_allowed_price),
          defaultDiscountAmount: Number(p.default_discount_amount),
          taxRatePercent: Number(p.tax_rate_percent),
          taxInclusive: p.tax_inclusive,
          isActive: p.is_active,
          validFrom: p.valid_from.toISOString(),
          validUntil: p.valid_until?.toISOString() ?? null,
        })),
        entitlements: ents.map((e) => ({
          benefitTypeId: e.benefit_type_id,
          isEnabled: e.is_enabled,
          isOptional: e.is_optional,
          isUnlimited: e.is_unlimited,
          quantity: e.quantity,
          limitType: e.limit_type as "unlimited" | "limited" | "boolean",
          resetPolicy: e.reset_policy as "never" | "daily" | "weekly" | "monthly" | "subscription_period",
          resetAnchor: e.reset_anchor as "subscription" | "calendar",
          carryForwardPolicy: e.carry_forward_policy as "none" | "allowed",
          carryForwardLimit: e.carry_forward_limit,
          freezeBehavior: e.freeze_behavior as "pause_validity" | "preserve_balance" | "continue_validity",
          usageRules: (e.usage_rules as JsonObject) ?? {},
          configValue: (e.config_value as JsonObject) ?? {},
        })),
        freezePolicy: {
          isEnabled: freeze?.is_enabled ?? false,
          maxFreezeCount: freeze?.max_freeze_count ?? 0,
          maxFreezeDays: freeze?.max_freeze_days ?? 0,
          minFreezeDays: freeze?.min_freeze_days ?? 0,
          maxSingleFreezeDays: freeze?.max_single_freeze_days ?? 0,
          requiresApproval: freeze?.requires_approval ?? true,
          freezeFeeAmount: Number(freeze?.freeze_fee_amount ?? 0),
        },
        guestPassPolicy: {
          isEnabled: guest?.is_enabled ?? false,
          isUnlimited: guest?.is_unlimited ?? false,
          quantity: guest?.quantity ?? null,
          resetPolicy: (guest?.reset_policy ?? "subscription_period") as
            | "never"
            | "daily"
            | "weekly"
            | "monthly"
            | "subscription_period",
          maxPerGuestPerMonth: guest?.max_per_guest_per_month ?? null,
          sameBranchOnly: guest?.same_branch_only ?? false,
          requiresApproval: guest?.requires_approval ?? false,
          guestRestrictions: (guest?.guest_restrictions as JsonObject) ?? {},
        },
        classPolicy: {
          isEnabled: cls?.is_enabled ?? false,
          consumptionMode: (cls?.consumption_mode ?? "attendance_based") as
            | "booking_based"
            | "attendance_based"
            | "both",
          noShowConsumes: cls?.no_show_consumes ?? false,
          lateCancelConsumes: cls?.late_cancel_consumes ?? false,
          maxBookingsPerDay: cls?.max_bookings_per_day ?? null,
          maxBookingsPerWeek: cls?.max_bookings_per_week ?? null,
          advanceBookingDays: cls?.advance_booking_days ?? null,
          cancellationDeadlineMinutes: cls?.cancellation_deadline_minutes ?? null,
          allowWaitlist: cls?.allow_waitlist ?? true,
          notes: cls?.notes ?? null,
        },
        branches: branches.map((b) => ({
          branchId: b.branch_id,
          accessRule: b.access_rule as "allow" | "exclude",
          canSell: b.can_sell,
          canAccess: b.can_access,
        })),
        customerTypeIds: cts.map((ct) => ct.customer_type_id),
        restrictions: {
          minAge: rest?.min_age ?? null,
          maxAge: rest?.max_age ?? null,
          genderRestriction: (rest?.gender_restriction ?? "any") as "any" | "male" | "female",
          maxActiveSubscriptionsPerMember: rest?.max_active_subscriptions_per_member ?? null,
          maxTotalSales: rest?.max_total_sales ?? null,
          newMembersOnly: rest?.new_members_only ?? false,
          allowRenewal: rest?.allow_renewal ?? true,
          allowUpgrade: rest?.allow_upgrade ?? true,
          allowDowngrade: rest?.allow_downgrade ?? true,
          purchaseWindowStart: rest?.purchase_window_start?.toISOString() ?? null,
          purchaseWindowEnd: rest?.purchase_window_end?.toISOString() ?? null,
        },
        salesChannels: channels.map((c) => ({
          channelCode: c.channel_code as
            | "front_desk"
            | "online"
            | "mobile_app"
            | "corporate_portal"
            | "partner_api",
          isEnabled: c.is_enabled,
          availableFrom: c.available_from?.toISOString() ?? null,
          availableUntil: c.available_until?.toISOString() ?? null,
        })),
      });

      await tx.$executeRaw`
        SELECT app_security.log_plan_audit(
          ${orgId}::uuid, ${plan.id}::uuid, ${version.id}::uuid, ${session.userId}::uuid,
          'membership_plan.duplicated', 'membership_plan', ${plan.id}::uuid,
          jsonb_build_object('source_plan_id', ${sourcePlan.id}::uuid, 'source_version_id', ${sourceVersionId}::uuid),
          jsonb_build_object('plan_code', ${data.newPlanCode}::text, 'name', ${data.newName}::text),
          NULL, true, 'backend'
        )
      `;
      return { id: plan.id, versionId: version.id };
    });
  });

export const submitPlanVersionForApprovalFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => submitPlanApprovalSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "membership_plans.submit_for_approval");
    const prisma = getPrisma();

    const rows = await prisma.$queryRaw<Array<{ id: string }>>`
      SELECT app_security.submit_plan_version_for_approval(
        ${orgId}::uuid, ${data.versionId}::uuid, ${session.userId}::uuid, ${data.comments ?? null}::text
      ) AS id
    `;
    return { requestId: rows[0]?.id ?? null };
  });

export const decidePlanApprovalFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => decidePlanApprovalSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(
      session,
      orgId,
      data.decision === "approved" ? "membership_plans.approve" : "membership_plans.reject",
    );
    const prisma = getPrisma();

    const rows = await prisma.$queryRaw<Array<{ status: string }>>`
      SELECT app_security.decide_plan_approval_request(
        ${orgId}::uuid,
        ${data.requestId}::uuid,
        ${data.decision}::text,
        ${session.userId}::uuid,
        ${data.comments ?? null}::text
      ) AS status
    `;
    return { status: rows[0]?.status ?? data.decision };
  });

export const publishPlanVersionFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => publishPlanVersionSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "membership_plans.publish");
    const prisma = getPrisma();

    const rows = await prisma.$queryRaw<Array<{ id: string }>>`
      SELECT app_security.publish_plan_version(
        ${orgId}::uuid, ${data.versionId}::uuid, ${session.userId}::uuid, ${data.notes ?? null}::text
      ) AS id
    `;
    return { publicationId: rows[0]?.id ?? null };
  });

export const unpublishPlanVersionFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => planActionSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "membership_plans.unpublish");
    const prisma = getPrisma();

    const rows = await prisma.$queryRaw<Array<{ id: string }>>`
      SELECT app_security.unpublish_plan_version(
        ${orgId}::uuid, ${data.planId}::uuid, ${session.userId}::uuid, ${data.notes ?? null}::text
      ) AS id
    `;
    return { publicationId: rows[0]?.id ?? null };
  });

export const archivePlanFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => planActionSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "membership_plans.archive");
    const prisma = getPrisma();

    await prisma.$executeRaw`
      SELECT app_security.archive_membership_plan(
        ${orgId}::uuid, ${data.planId}::uuid, ${session.userId}::uuid, ${data.notes ?? null}::text
      )
    `;
    return { planId: data.planId, status: "archived" };
  });

export const comparePlanVersionsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => comparePlanVersionsSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "membership_plans.compare");
    const prisma = getPrisma();

    const [left, right] = await Promise.all([
      prisma.membership_plan_versions.findFirst({
        where: { id: data.leftVersionId, membership_plan_id: data.planId, organization_id: orgId },
        include: {
          membership_plan_prices: { include: { currencies: true } },
          membership_plan_entitlements: { include: { membership_benefit_types: true } },
          membership_plan_freeze_policies: true,
          membership_plan_guest_pass_policies: true,
          membership_plan_class_policies: true,
          membership_plan_restrictions: true,
          membership_plan_sales_channels: true,
        },
      }),
      prisma.membership_plan_versions.findFirst({
        where: { id: data.rightVersionId, membership_plan_id: data.planId, organization_id: orgId },
        include: {
          membership_plan_prices: { include: { currencies: true } },
          membership_plan_entitlements: { include: { membership_benefit_types: true } },
          membership_plan_freeze_policies: true,
          membership_plan_guest_pass_policies: true,
          membership_plan_class_policies: true,
          membership_plan_restrictions: true,
          membership_plan_sales_channels: true,
        },
      }),
    ]);

    if (!left || !right) throw AppError.notFound("Plan version for comparison");

    const serialize = (v: typeof left) => {
      const freeze = v.membership_plan_freeze_policies[0];
      const guest = v.membership_plan_guest_pass_policies[0];
      const cls = v.membership_plan_class_policies[0];
      const rest = v.membership_plan_restrictions[0];
      return {
        versionNumber: v.version_number,
        status: v.status,
        name: v.name_snapshot,
        duration: `${v.duration_value} ${v.duration_unit}`,
        startDatePolicy: v.start_date_policy,
        branchMode: v.branch_availability_mode,
        eligibilityMode: v.customer_eligibility_mode,
        classMode: cls?.consumption_mode ?? v.class_consumption_mode,
        prices: v.membership_plan_prices
          .map((p) => `${p.amount.toFixed(2)} ${p.currencies.code}${p.tax_inclusive ? " (incl. tax)" : ""}`)
          .join(", ") || "—",
        entitlementsCount: String(v.membership_plan_entitlements.length),
        freeze: freeze?.is_enabled
          ? `Max ${freeze.max_freeze_count}x / ${freeze.max_freeze_days} days`
          : "Disabled",
        guestPasses: guest?.is_enabled
          ? guest.is_unlimited
            ? "Unlimited"
            : `${guest.quantity ?? 0} (${guest.reset_policy})`
          : "Disabled",
        newMembersOnly: rest?.new_members_only ? "Yes" : "No",
        channels:
          v.membership_plan_sales_channels
            .filter((c) => c.is_enabled)
            .map((c) => c.channel_code)
            .join(", ") || "—",
      };
    };

    const l = serialize(left);
    const r = serialize(right);
    const fields: Array<{ key: keyof typeof l; label: string }> = [
      { key: "name", label: "Plan Name" },
      { key: "status", label: "Status" },
      { key: "duration", label: "Duration" },
      { key: "startDatePolicy", label: "Start Date Policy" },
      { key: "prices", label: "Pricing" },
      { key: "entitlementsCount", label: "Entitlements Count" },
      { key: "freeze", label: "Freeze Policy" },
      { key: "guestPasses", label: "Guest Pass Policy" },
      { key: "classMode", label: "Class Consumption Mode" },
      { key: "branchMode", label: "Branch Availability" },
      { key: "eligibilityMode", label: "Customer Eligibility" },
      { key: "newMembersOnly", label: "New Members Only" },
      { key: "channels", label: "Sales Channels" },
    ];

    return {
      leftVersionNumber: left.version_number,
      rightVersionNumber: right.version_number,
      diffs: fields.map((f) => ({
        field: f.label,
        leftValue: String(l[f.key]),
        rightValue: String(r[f.key]),
        changed: String(l[f.key]) !== String(r[f.key]),
      })),
    };
  });

export const listPlanAuditTrailFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z
      .object({ organizationId: z.string().uuid().optional(), planId: z.string().uuid() })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "membership_plans.view_audit");
    const prisma = getPrisma();

    const [audits, publications, approvalLogs] = await Promise.all([
      prisma.membership_plan_audit_logs.findMany({
        where: { organization_id: orgId, membership_plan_id: data.planId },
        include: { app_users: { select: { full_name: true } } },
        orderBy: { created_at: "desc" },
        take: 100,
      }),
      prisma.membership_plan_publications.findMany({
        where: { organization_id: orgId, membership_plan_id: data.planId },
        include: { app_users: { select: { full_name: true } } },
        orderBy: { created_at: "desc" },
        take: 50,
      }),
      prisma.membership_plan_approval_logs.findMany({
        where: { organization_id: orgId, membership_plan_id: data.planId },
        include: { app_users: { select: { full_name: true } } },
        orderBy: { created_at: "desc" },
        take: 50,
      }),
    ]);

    return {
      audits: audits.map((a) => ({
        id: a.id,
        action: a.action,
        entityType: a.entity_type,
        actorName: a.app_users?.full_name ?? "System",
        reason: a.reason,
        createdAt: a.created_at.toISOString(),
      })),
      publications: publications.map((p) => ({
        id: p.id,
        action: p.action,
        actorName: p.app_users?.full_name ?? "System",
        notes: p.notes,
        createdAt: p.created_at.toISOString(),
      })),
      approvalLogs: approvalLogs.map((l) => ({
        id: l.id,
        action: l.action,
        beforeStatus: l.before_status,
        afterStatus: l.after_status,
        actorName: l.app_users?.full_name ?? "System",
        comments: l.comments,
        createdAt: l.created_at.toISOString(),
      })),
    };
  });
