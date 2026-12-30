import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { Prisma } from "@/server/db/generated/prisma/client";
import type { JsonObject } from "@/types/api";
import { AppError } from "@/lib/errors";
import { getPrisma } from "@/server/db/client";
import { checkUserPermission, requireActiveSession, requirePermission } from "@/server/auth/authorization";
import { resolveActiveOrgId } from "@/server/auth/context";
import { getRequestMeta } from "@/server/auth/cookies";
import { logAuditEvent, logSecurityEvent } from "@/server/lib/audit";
import { hashCanonicalJson } from "@/server/lib/security";
import { generateReferenceCode } from "@/server/memberships/codes";
import {
  addDays,
  calculateEndDate,
  isoDateToUtcDate,
  todayInTimezone,
  toIsoDateString,
  type DurationUnit,
} from "@/server/memberships/dates";
import {
  calculateEarlyResume,
  computeQueuedRenewalShift,
  evaluateFreezeRequest,
} from "@/server/memberships/freeze";
import { assertValidTransition, type SubscriptionStatus, type PaymentStatus } from "@/server/memberships/lifecycle";
import { calculateSubscriptionPricing, computeNetExclTax } from "@/server/memberships/pricing";
import {
  cancelOrSuspendSubscriptionSchema,
  createSubscriptionSchema,
  freezeSubscriptionSchema,
  listSubscriptionsSchema,
  previewSubscriptionSchema,
  renewSubscriptionSchema,
  resumeFreezeSchema,
} from "@/features/subscriptions/schemas";
import type { PaginatedResult } from "@/types/api";

export interface SubscriptionSummaryRow {
  id: string;
  subscriptionNumber: string;
  subscriptionType: string;
  memberId: string;
  memberNumber: string;
  memberName: string;
  planId: string;
  planName: string;
  branchId: string;
  branchName: string;
  startDate: string;
  endDate: string;
  endDateExclusive: string;
  finalPrice: string | null;
  currencyCode: string | null;
  paymentStatus: string;
  status: string;
  createdAt: string;
}

function readIntBenefit(
  snapshots: Array<{ benefit_code: string; is_enabled: boolean; config_value: unknown }>,
  code: string,
): number {
  const row = snapshots.find((s) => s.benefit_code === code && s.is_enabled);
  if (!row || !row.config_value || typeof row.config_value !== "object") return 0;
  const val = (row.config_value as Record<string, unknown>).value;
  return typeof val === "number" && Number.isFinite(val) ? Math.max(0, Math.floor(val)) : 0;
}

async function computePreviewInternal(
  orgId: string,
  input: {
    memberId: string;
    planId: string;
    branchId: string;
    startDate: string;
    discountAmount: number;
    customDurationValue?: number;
    customDurationUnit?: DurationUnit;
  },
) {
  const prisma = getPrisma();
  const [member, plan, branch, settings] = await Promise.all([
    prisma.members.findFirst({
      where: { id: input.memberId, organization_id: orgId },
      select: { id: true, member_number: true, first_name: true, last_name: true, status: true },
    }),
    prisma.membership_plans.findFirst({
      where: { id: input.planId, organization_id: orgId },
      include: {
        membership_plan_versions_membership_plans_organization_id_current_published_version_idTomembership_plan_versions: {
          include: {
            membership_plan_prices: {
              where: { is_active: true },
              include: { currencies: true },
              orderBy: { valid_from: "desc" },
            },
            membership_plan_entitlements: {
              include: { membership_benefit_types: true },
            },
            membership_plan_branch_access: true,
            membership_plan_freeze_policies: true,
            membership_plan_guest_pass_policies: true,
            membership_plan_class_policies: true,
            membership_plan_restrictions: true,
            membership_plan_sales_channels: true,
          },
        },
      },
    }),
    prisma.branches.findFirst({
      where: { id: input.branchId, organization_id: orgId, status: "active" },
      select: { id: true, name: true, timezone: true },
    }),
    prisma.membership_settings.findUnique({ where: { organization_id: orgId } }),
  ]);

  if (!member) throw AppError.notFound("Member");
  if (member.status === "archived" || member.status === "blocked") {
    throw AppError.validation(`Cannot create subscription for a ${member.status} member.`);
  }
  if (!plan) throw AppError.notFound("Membership plan");
  if (plan.status !== "active") {
    throw AppError.validation("Selected membership plan is not active for new sales.");
  }
  const version =
    plan.membership_plan_versions_membership_plans_organization_id_current_published_version_idTomembership_plan_versions;
  if (!version || version.status !== "published") {
    throw AppError.validation("Selected membership plan has no published version available for sale.");
  }
  if (!branch) throw AppError.notFound("Active branch");

  const activePrice = version.membership_plan_prices.find((p) => p.is_active) ?? version.membership_plan_prices[0];
  if (!activePrice) {
    throw AppError.validation(`Plan '${plan.name}' has no active price configured.`);
  }

  const frontDeskChannel = version.membership_plan_sales_channels.find((c) => c.channel_code === "front_desk");
  if (version.membership_plan_sales_channels.length > 0 && (!frontDeskChannel || !frontDeskChannel.is_enabled)) {
    throw AppError.validation(`Plan '${plan.name}' is not available for front-desk sales.`);
  }

  const excludedHere = version.membership_plan_branch_access.some(
    (br) => br.branch_id === branch.id && br.access_rule === "exclude",
  );
  if (excludedHere) {
    throw AppError.validation(`Plan '${plan.name}' is excluded at ${branch.name}.`);
  }

  if (version.branch_availability_mode === "selected_branches") {
    const canSell = version.membership_plan_branch_access.some(
      (br) => br.branch_id === branch.id && br.access_rule === "allow" && br.can_sell,
    );
    if (!canSell) {
      throw AppError.validation(`Plan '${plan.name}' is not available for sale at ${branch.name}.`);
    }
  }

  const useCustom = Boolean(version.allow_custom_duration && input.customDurationValue && input.customDurationUnit);
  const durationValue = useCustom ? input.customDurationValue! : version.duration_value;
  const durationUnit = (useCustom ? input.customDurationUnit! : version.duration_unit) as DurationUnit;
  const endDate = calculateEndDate(input.startDate, durationValue, durationUnit);

  const taxRatePercent =
    Number(activePrice.tax_rate_percent) > 0
      ? Number(activePrice.tax_rate_percent)
      : Number(settings?.default_tax_rate_percent ?? 0);

  const pricing = calculateSubscriptionPricing({
    basePrice: activePrice.amount.toFixed(2),
    minAllowedPrice: activePrice.min_allowed_price.toFixed(2),
    discountAmount: input.discountAmount || Number(activePrice.default_discount_amount),
    taxRatePercent,
    taxInclusive: activePrice.tax_inclusive,
    maxAutoDiscountPercent: Number(settings?.max_auto_discount_percent ?? 10),
  });

  if (pricing.belowMinAllowed) {
    throw AppError.validation(
      `Net price (${pricing.taxableSubtotal}) cannot be below plan minimum (${activePrice.min_allowed_price.toFixed(2)}).`,
    );
  }

  return {
    member,
    plan,
    version,
    activePrice,
    branch,
    settings,
    durationValue,
    durationUnit,
    isCustomDuration: useCustom,
    startDate: input.startDate,
    endDate,
    pricing,
    currencyCode: activePrice.currencies.code,
    benefitsSnapshot: version.membership_plan_entitlements.map((b) => ({
      benefitTypeId: b.benefit_type_id,
      benefitCode: b.membership_benefit_types.code,
      benefitName: b.membership_benefit_types.name,
      valueType: b.membership_benefit_types.value_type,
      unitLabel: b.membership_benefit_types.unit_label,
      isEnabled: b.is_enabled,
      configValue: (b.config_value as JsonObject | null) ?? {},
    })),
    allowedBranchIds: version.membership_plan_branch_access
      .filter((br) => br.access_rule === "allow" && br.can_access)
      .map((br) => br.branch_id),
  };
}

export const previewSubscriptionFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => previewSubscriptionSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "subscriptions.create", data.branchId);

    const preview = await computePreviewInternal(orgId, data);
    return {
      memberName: `${preview.member.first_name} ${preview.member.last_name}`.trim() || preview.member.member_number,
      planName: preview.plan.name,
      branchName: preview.branch.name,
      startDate: preview.startDate,
      endDate: preview.endDate,
      durationValue: preview.durationValue,
      durationUnit: preview.durationUnit,
      currencyCode: preview.currencyCode,
      ...preview.pricing,
      benefits: preview.benefitsSnapshot,
    };
  });

export const listSubscriptionsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => listSubscriptionsSchema.parse(input ?? {}))
  .handler(async ({ data }): Promise<PaginatedResult<SubscriptionSummaryRow>> => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "subscriptions.view", data.branchId ?? null);

    const canViewPayments =
      session.isPlatformAdmin ||
      (await checkUserPermission(session.userId, orgId, "payments.view", data.branchId ?? null)).allowed;

    const prisma = getPrisma();
    const org = await prisma.organizations.findUnique({ where: { id: orgId }, select: { timezone: true } });
    const orgToday = todayInTimezone(org?.timezone ?? "UTC");
    const where: Prisma.membership_subscriptionsWhereInput = {
      organization_id: orgId,
      ...(data.branchId ? { branch_id: data.branchId } : {}),
      ...(data.memberId ? { member_id: data.memberId } : {}),
      ...(data.planId ? { plan_id: data.planId } : {}),
      ...(data.status ? { status: data.status } : {}),
      ...(data.expiringWithinDays
        ? {
            status: "active",
            end_date: {
              lte: isoDateToUtcDate(addDays(orgToday, data.expiringWithinDays)),
            },
          }
        : {}),
    };

    const [totalItems, rows] = await Promise.all([
      prisma.membership_subscriptions.count({ where }),
      prisma.membership_subscriptions.findMany({
        where,
        include: {
          members: { select: { id: true, member_number: true, first_name: true, last_name: true } },
          membership_plans: { select: { id: true, name: true } },
          branches: { select: { id: true, name: true } },
        },
        orderBy: { created_at: "desc" },
        skip: (data.page - 1) * data.pageSize,
        take: data.pageSize,
      }),
    ]);

    const totalPages = Math.max(1, Math.ceil(totalItems / data.pageSize));
    return {
      items: rows.map((s) => ({
        id: s.id,
        subscriptionNumber: s.subscription_number,
        subscriptionType: s.subscription_type,
        memberId: s.member_id,
        memberNumber: s.members.member_number,
        memberName: `${s.members.first_name} ${s.members.last_name}`.trim() || s.members.member_number,
        planId: s.plan_id,
        planName: s.membership_plans.name,
        branchId: s.branch_id,
        branchName: s.branches.name,
        startDate: toIsoDateString(s.start_date),
        endDate: toIsoDateString(s.end_date),
        endDateExclusive: toIsoDateString(s.end_date_exclusive ?? addDays(toIsoDateString(s.end_date), 1)),
        finalPrice: canViewPayments ? s.final_price.toFixed(2) : null,
        currencyCode: canViewPayments ? s.currency_code : null,
        paymentStatus: s.payment_status,
        status: s.status,
        createdAt: s.created_at.toISOString(),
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

export const getSubscriptionDetailsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid().optional(), subscriptionId: z.string().uuid() }).strict().parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();

    const sub = await prisma.membership_subscriptions.findFirst({
      where: { id: data.subscriptionId, organization_id: orgId },
      include: {
        members: { select: { id: true, member_number: true, first_name: true, last_name: true, status: true } },
        membership_plans: { select: { id: true, plan_code: true, name: true } },
        branches: { select: { id: true, name: true, timezone: true } },
        subscription_benefit_snapshots: { orderBy: { benefit_code: "asc" } },
        subscription_plan_snapshots: {
          select: { tax_rate_percent: true, tax_inclusive: true },
          take: 1,
        },
        membership_freezes: { orderBy: { created_at: "desc" } },
        subscription_status_history: {
          include: { app_users: { select: { full_name: true } } },
          orderBy: { created_at: "desc" },
        },
      },
    });
    if (!sub) throw AppError.notFound("Subscription");

    await requirePermission(session, orgId, "subscriptions.view", sub.branch_id);

    const canViewPayments =
      session.isPlatformAdmin ||
      (await checkUserPermission(session.userId, orgId, "payments.view", sub.branch_id)).allowed;

    const payments = canViewPayments
      ? await prisma.payments.findMany({
          where: { organization_id: orgId, subscription_id: sub.id },
          include: { payment_methods: { select: { name: true, code: true } } },
          orderBy: { created_at: "desc" },
        })
      : [];

    const maxFreezeDays = readIntBenefit(sub.subscription_benefit_snapshots, "freeze_days");
    const maxFreezeCount = readIntBenefit(sub.subscription_benefit_snapshots, "freeze_count");
    const countedFreezes = sub.membership_freezes.filter((f) => f.status !== "cancelled");
    const usedFreezeDays = countedFreezes.reduce((sum, f) => sum + (f.actual_days ?? f.planned_days), 0);

    return {
      id: sub.id,
      subscriptionNumber: sub.subscription_number,
      renewedFromSubscriptionId: sub.renewed_from_subscription_id,
      member: {
        id: sub.members.id,
        memberNumber: sub.members.member_number,
        fullName: `${sub.members.first_name} ${sub.members.last_name}`.trim() || sub.members.member_number,
        status: sub.members.status,
      },
      plan: {
        id: sub.membership_plans.id,
        planCode: sub.membership_plans.plan_code,
        name: sub.membership_plans.name,
      },
      branch: {
        id: sub.branches.id,
        name: sub.branches.name,
        timezone: sub.branches.timezone,
      },
      startDate: toIsoDateString(sub.start_date),
      originalEndDate: toIsoDateString(sub.original_end_date),
      endDate: toIsoDateString(sub.end_date),
      paymentStatus: sub.payment_status,
      status: sub.status,
      statusReason: sub.status_reason,
      pricing: canViewPayments
        ? {
            originalPrice: sub.original_price.toFixed(2),
            discountAmount: sub.discount_amount.toFixed(2),
            taxAmount: sub.tax_amount.toFixed(2),
            finalPrice: sub.final_price.toFixed(2),
            currencyCode: sub.currency_code,
            taxInclusive: sub.tax_inclusive,
            taxRatePercent: Number(sub.subscription_plan_snapshots[0]?.tax_rate_percent ?? 0),
            netExclTax: computeNetExclTax(
              sub.original_price.toFixed(2),
              sub.discount_amount.toFixed(2),
              sub.tax_amount.toFixed(2),
              sub.tax_inclusive,
            ),
          }
        : null,
      canViewPayments,
      benefitSnapshots: sub.subscription_benefit_snapshots.map((b) => ({
        id: b.id,
        benefitCode: b.benefit_code,
        benefitName: b.benefit_name,
        valueType: b.value_type,
        isEnabled: b.is_enabled,
        configValue: (b.config_value as JsonObject | null) ?? {},
      })),
      freezeAllowance: {
        maxDays: maxFreezeDays,
        usedDays: usedFreezeDays,
        remainingDays: Math.max(0, maxFreezeDays - usedFreezeDays),
        maxCount: maxFreezeCount,
        usedCount: countedFreezes.length,
        remainingCount: Math.max(0, maxFreezeCount - countedFreezes.length),
      },
      freezes: sub.membership_freezes.map((f) => ({
        id: f.id,
        startDate: toIsoDateString(f.start_date),
        endDate: toIsoDateString(f.end_date),
        plannedDays: f.planned_days,
        actualDays: f.actual_days,
        reason: f.reason,
        status: f.status,
      })),
      statusHistory: sub.subscription_status_history.map((h) => ({
        id: h.id,
        fromStatus: h.from_status,
        toStatus: h.to_status,
        reason: h.reason,
        source: h.source,
        actorName: h.app_users?.full_name ?? "System",
        createdAt: h.created_at.toISOString(),
      })),
      payments: payments.map((p) => ({
        id: p.id,
        paymentNumber: p.payment_number,
        methodName: p.payment_methods.name,
        amount: p.amount.toFixed(2),
        currencyCode: p.currency_code,
        status: p.status,
        paymentDate: p.payment_date.toISOString(),
      })),
    };
  });

export const createSubscriptionFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => createSubscriptionSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "subscriptions.create", data.branchId);
    if (data.discountAmount > 0) {
      await requirePermission(session, orgId, "subscriptions.discount", data.branchId);
    }

    const prisma = getPrisma();
    const meta = getRequestMeta();

    // Idempotent return
    const existingByKey = await prisma.membership_subscriptions.findFirst({
      where: { organization_id: orgId, idempotency_key: data.idempotencyKey },
      select: { id: true, subscription_number: true, status: true, final_price: true, currency_code: true },
    });
    if (existingByKey) {
      return {
        id: existingByKey.id,
        subscriptionNumber: existingByKey.subscription_number,
        status: existingByKey.status,
        finalPrice: existingByKey.final_price.toFixed(2),
        currencyCode: existingByKey.currency_code,
        discountApprovalRequired: false,
      };
    }

    const preview = await computePreviewInternal(orgId, data);

    if (preview.pricing.requiresDiscountApproval) {
      await logSecurityEvent({
        organizationId: orgId,
        branchId: data.branchId,
        actorUserId: session.userId,
        eventType: "discount_threshold_exceeded",
        severity: "medium",
        metadata: {
          memberId: data.memberId,
          planId: data.planId,
          discountPercent: preview.pricing.discountPercent,
          maxAllowed: Number(preview.settings?.max_auto_discount_percent ?? 10),
        },
        ...meta,
      });
    }

    const subNumber = generateReferenceCode(preview.settings?.subscription_code_prefix ?? "SUB");

    const initialStatus = data.saveAsDraft
      ? "draft"
      : preview.pricing.requiresDiscountApproval
        ? "pending_approval"
        : "pending_payment";

    if (data.subscriptionType !== "new" && !data.previousSubscriptionId) {
      throw AppError.validation(`Subscription type '${data.subscriptionType}' requires a predecessor subscription.`);
    }

    return prisma.$transaction(async (tx) => {
      const created = await tx.membership_subscriptions.create({
        data: {
          organization_id: orgId,
          subscription_number: subNumber,
          subscription_type: data.subscriptionType,
          member_id: preview.member.id,
          plan_id: preview.plan.id,
          plan_version_id: preview.version.id,
          branch_id: preview.branch.id,
          renewed_from_subscription_id: data.previousSubscriptionId ?? null,
          start_date: isoDateToUtcDate(preview.startDate),
          scheduled_start_date: isoDateToUtcDate(preview.startDate),
          original_end_date: isoDateToUtcDate(preview.endDate),
          end_date: isoDateToUtcDate(preview.endDate),
          duration_snapshot: {
            value: preview.durationValue,
            unit: preview.durationUnit,
            isCustom: preview.isCustomDuration,
            startDatePolicy: preview.version.start_date_policy,
            timezone: preview.branch.timezone,
          },
          plan_snapshot: {
            planCode: preview.plan.plan_code,
            name: preview.version.name_snapshot,
            planVersionId: preview.version.id,
            planVersionNumber: preview.version.version_number,
            branchAvailabilityMode: preview.version.branch_availability_mode,
            allowedBranchIds: preview.allowedBranchIds,
          },
          original_price: preview.pricing.originalPrice,
          discount_amount: preview.pricing.discountAmount,
          tax_amount: preview.pricing.taxAmount,
          tax_inclusive: preview.pricing.taxInclusive,
          final_price: preview.pricing.finalPrice,
          currency_code: preview.currencyCode,
          payment_status: "pending",
          status: initialStatus,
          idempotency_key: data.idempotencyKey,
          created_by: session.userId,
          updated_by: session.userId,
        },
      });

      const freezePolicy = preview.version.membership_plan_freeze_policies[0] ?? null;
      const restrictions = preview.version.membership_plan_restrictions[0] ?? null;

      await tx.subscription_plan_snapshots.create({
        data: {
          organization_id: orgId,
          subscription_id: created.id,
          plan_id: preview.plan.id,
          plan_version_id: preview.version.id,
          plan_name: preview.version.name_snapshot,
          plan_code: preview.plan.plan_code,
          plan_version_number: preview.version.version_number,
          duration_value: preview.durationValue,
          duration_unit: preview.durationUnit,
          currency_code: preview.currencyCode,
          base_price: preview.pricing.originalPrice,
          discount_amount: preview.pricing.discountAmount,
          tax_amount: preview.pricing.taxAmount,
          tax_rate_percent: Number(preview.activePrice.tax_rate_percent) > 0
            ? Number(preview.activePrice.tax_rate_percent)
            : Number(preview.settings?.default_tax_rate_percent ?? 0),
          tax_inclusive: preview.pricing.taxInclusive,
          final_amount: preview.pricing.finalPrice,
          entitlements_snapshot: preview.benefitsSnapshot as unknown as Prisma.InputJsonValue,
          restrictions_snapshot: (restrictions ?? {}) as unknown as Prisma.InputJsonValue,
          freeze_policy_snapshot: (freezePolicy ?? {}) as unknown as Prisma.InputJsonValue,
          branch_policy_snapshot: {
            branchAvailabilityMode: preview.version.branch_availability_mode,
            allowedBranchIds: preview.allowedBranchIds,
          },
        },
      });

      if (preview.benefitsSnapshot.length > 0) {
        await tx.subscription_benefit_snapshots.createMany({
          data: preview.benefitsSnapshot.map((b) => ({
            organization_id: orgId,
            subscription_id: created.id,
            benefit_type_id: b.benefitTypeId,
            benefit_code: b.benefitCode,
            benefit_name: b.benefitName,
            value_type: b.valueType,
            is_enabled: b.isEnabled,
            config_value: b.configValue as Prisma.InputJsonValue,
          })),
        });
      }

      await tx.subscription_status_history.create({
        data: {
          organization_id: orgId,
          subscription_id: created.id,
          from_status: null,
          to_status: initialStatus,
          reason:
            data.reason ??
            (initialStatus === "draft"
              ? "Subscription saved as draft"
              : initialStatus === "pending_approval"
                ? "Awaiting discount approval"
                : "Subscription created; awaiting full payment"),
          source: "user",
          actor_user_id: session.userId,
        },
      });

      if (preview.pricing.requiresDiscountApproval) {
        const policy = await tx.approval_policies.findFirst({
          where: { organization_id: orgId, action_code: "subscriptions.discount", is_active: true },
        });
        const payload = {
          subscriptionId: created.id,
          discountAmount: preview.pricing.discountAmount,
          discountPercent: preview.pricing.discountPercent,
        };
        await tx.approval_requests.create({
          data: {
            organization_id: orgId,
            branch_id: data.branchId,
            policy_id: policy?.id ?? null,
            request_type: "subscriptions.discount",
            entity_type: "membership_subscription",
            entity_id: created.id,
            requested_by: session.userId,
            status: "pending",
            required_levels: policy?.approval_levels ?? 1,
            request_payload: payload,
            original_data_snapshot: payload,
            original_snapshot_hash: hashCanonicalJson(payload),
            reason: data.reason ?? `Manual discount (${preview.pricing.discountPercent}%) exceeds threshold`,
          },
        });
      }

      await logAuditEvent(
        {
          organizationId: orgId,
          branchId: data.branchId,
          actorUserId: session.userId,
          action: "subscription.created",
          entityType: "membership_subscription",
          entityId: created.id,
          ...meta,
        },
        tx,
      );

      return {
        id: created.id,
        subscriptionNumber: created.subscription_number,
        status: created.status,
        finalPrice: created.final_price.toFixed(2),
        currencyCode: created.currency_code,
        discountApprovalRequired: preview.pricing.requiresDiscountApproval,
      };
    });
  });

export const renewSubscriptionFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => renewSubscriptionSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();
    const meta = getRequestMeta();

    const prev = await prisma.membership_subscriptions.findFirst({
      where: { id: data.previousSubscriptionId, organization_id: orgId },
      include: { branches: { select: { timezone: true } } },
    });
    if (!prev) throw AppError.notFound("Previous subscription");

    const branchId = data.branchId ?? prev.branch_id;
    await requirePermission(session, orgId, "subscriptions.renew", branchId);
    if (data.discountAmount > 0) {
      await requirePermission(session, orgId, "subscriptions.discount", branchId);
    }

    const existingByKey = await prisma.membership_subscriptions.findFirst({
      where: { organization_id: orgId, idempotency_key: data.idempotencyKey },
      select: { id: true, subscription_number: true, status: true, final_price: true, currency_code: true },
    });
    if (existingByKey) {
      return {
        id: existingByKey.id,
        subscriptionNumber: existingByKey.subscription_number,
        status: existingByKey.status,
        finalPrice: existingByKey.final_price.toFixed(2),
        currencyCode: existingByKey.currency_code,
      };
    }

    const today = todayInTimezone(prev.branches.timezone);
    const prevEnd = toIsoDateString(prev.end_date);
    const defaultStart = prevEnd >= today ? addDays(prevEnd, 1) : today;
    const startDate = data.startDate ?? defaultStart;

    const preview = await computePreviewInternal(orgId, {
      memberId: prev.member_id,
      planId: data.planId ?? prev.plan_id,
      branchId,
      startDate,
      discountAmount: data.discountAmount,
    });

    const subNumber = generateReferenceCode(preview.settings?.subscription_code_prefix ?? "SUB");

    return prisma.$transaction(async (tx) => {
      const created = await tx.membership_subscriptions.create({
        data: {
          organization_id: orgId,
          subscription_number: subNumber,
          subscription_type: "renewal",
          member_id: preview.member.id,
          plan_id: preview.plan.id,
          plan_version_id: preview.version.id,
          branch_id: preview.branch.id,
          renewed_from_subscription_id: prev.id,
          start_date: isoDateToUtcDate(preview.startDate),
          scheduled_start_date: isoDateToUtcDate(preview.startDate),
          original_end_date: isoDateToUtcDate(preview.endDate),
          end_date: isoDateToUtcDate(preview.endDate),
          duration_snapshot: {
            value: preview.durationValue,
            unit: preview.durationUnit,
            isCustom: preview.isCustomDuration,
            startDatePolicy: preview.version.start_date_policy,
            timezone: preview.branch.timezone,
          },
          plan_snapshot: {
            planCode: preview.plan.plan_code,
            name: preview.version.name_snapshot,
            planVersionId: preview.version.id,
            planVersionNumber: preview.version.version_number,
            branchAvailabilityMode: preview.version.branch_availability_mode,
            allowedBranchIds: preview.allowedBranchIds,
          },
          original_price: preview.pricing.originalPrice,
          discount_amount: preview.pricing.discountAmount,
          tax_amount: preview.pricing.taxAmount,
          tax_inclusive: preview.pricing.taxInclusive,
          final_price: preview.pricing.finalPrice,
          currency_code: preview.currencyCode,
          payment_status: "pending",
          status: "pending_payment",
          idempotency_key: data.idempotencyKey,
          created_by: session.userId,
          updated_by: session.userId,
        },
      });

      const renewalFreeze = preview.version.membership_plan_freeze_policies[0] ?? null;
      const renewalRestrictions = preview.version.membership_plan_restrictions[0] ?? null;

      await tx.subscription_plan_snapshots.create({
        data: {
          organization_id: orgId,
          subscription_id: created.id,
          plan_id: preview.plan.id,
          plan_version_id: preview.version.id,
          plan_name: preview.version.name_snapshot,
          plan_code: preview.plan.plan_code,
          plan_version_number: preview.version.version_number,
          duration_value: preview.durationValue,
          duration_unit: preview.durationUnit,
          currency_code: preview.currencyCode,
          base_price: preview.pricing.originalPrice,
          discount_amount: preview.pricing.discountAmount,
          tax_amount: preview.pricing.taxAmount,
          tax_rate_percent: Number(preview.activePrice.tax_rate_percent) > 0
            ? Number(preview.activePrice.tax_rate_percent)
            : Number(preview.settings?.default_tax_rate_percent ?? 0),
          tax_inclusive: preview.pricing.taxInclusive,
          final_amount: preview.pricing.finalPrice,
          entitlements_snapshot: preview.benefitsSnapshot as unknown as Prisma.InputJsonValue,
          restrictions_snapshot: (renewalRestrictions ?? {}) as unknown as Prisma.InputJsonValue,
          freeze_policy_snapshot: (renewalFreeze ?? {}) as unknown as Prisma.InputJsonValue,
          branch_policy_snapshot: {
            branchAvailabilityMode: preview.version.branch_availability_mode,
            allowedBranchIds: preview.allowedBranchIds,
          },
        },
      });

      if (preview.benefitsSnapshot.length > 0) {
        await tx.subscription_benefit_snapshots.createMany({
          data: preview.benefitsSnapshot.map((b) => ({
            organization_id: orgId,
            subscription_id: created.id,
            benefit_type_id: b.benefitTypeId,
            benefit_code: b.benefitCode,
            benefit_name: b.benefitName,
            value_type: b.valueType,
            is_enabled: b.isEnabled,
            config_value: b.configValue as Prisma.InputJsonValue,
          })),
        });
      }

      await tx.subscription_status_history.create({
        data: {
          organization_id: orgId,
          subscription_id: created.id,
          from_status: null,
          to_status: "pending_payment",
          reason: `Renewal of ${prev.subscription_number}`,
          source: "user",
          actor_user_id: session.userId,
          metadata: { renewedFromSubscriptionId: prev.id },
        },
      });

      await tx.notifications.createMany({
        data: [
          {
            organization_id: orgId,
            branch_id: branchId,
            definition_code: "subscription.renewed",
            member_id: preview.member.id,
            entity_type: "subscription",
            entity_id: created.id,
            channel: "in_app",
            payload: { subscription_number: created.subscription_number, previous_number: prev.subscription_number },
            dedupe_key: `subscription.renewed:${created.id}`,
          },
        ],
        skipDuplicates: true,
      });

      await logAuditEvent(
        {
          organizationId: orgId,
          branchId,
          actorUserId: session.userId,
          action: "subscription.renewed",
          entityType: "membership_subscription",
          entityId: created.id,
          ...meta,
        },
        tx,
      );

      return {
        id: created.id,
        subscriptionNumber: created.subscription_number,
        status: created.status,
        finalPrice: created.final_price.toFixed(2),
        currencyCode: created.currency_code,
      };
    });
  });

export const freezeSubscriptionFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => freezeSubscriptionSchema.parse(input))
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
      },
    });
    if (!sub) throw AppError.notFound("Subscription");

    await requirePermission(session, orgId, "subscriptions.freeze", sub.branch_id);

    const maxFreezeDays = readIntBenefit(sub.subscription_benefit_snapshots, "freeze_days");
    const maxFreezeCount = readIntBenefit(sub.subscription_benefit_snapshots, "freeze_count");

    const evaluation = evaluateFreezeRequest({
      subscriptionStatus: sub.status,
      subscriptionEndDate: toIsoDateString(sub.end_date),
      freezeStartDate: data.startDate,
      freezeEndDate: data.endDate,
      entitlement: { maxFreezeDays, maxFreezeCount },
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

    return prisma.$transaction(async (tx) => {
      const freeze = await tx.membership_freezes.create({
        data: {
          organization_id: orgId,
          subscription_id: sub.id,
          branch_id: sub.branch_id,
          start_date: isoDateToUtcDate(data.startDate),
          end_date: isoDateToUtcDate(data.endDate),
          planned_days: evaluation.requestedDays,
          reason: data.reason,
          status: "active",
          requested_by: session.userId,
          approved_by: session.userId,
        },
      });

      // Shift any queued scheduled renewal first so GiST overlap exclusion stays clean
      const queuedRenewals = await tx.membership_subscriptions.findMany({
        where: {
          organization_id: orgId,
          renewed_from_subscription_id: sub.id,
          status: "scheduled",
        },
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
        data: {
          status: "frozen",
          end_date: isoDateToUtcDate(evaluation.newSubscriptionEndDate),
          status_reason: data.reason,
          updated_by: session.userId,
        },
      });

      await tx.subscription_status_history.create({
        data: {
          organization_id: orgId,
          subscription_id: sub.id,
          from_status: sub.status,
          to_status: "frozen",
          reason: data.reason,
          source: "freeze",
          actor_user_id: session.userId,
          metadata: { freezeId: freeze.id, days: evaluation.requestedDays },
        },
      });

      await tx.notifications.createMany({
        data: [
          {
            organization_id: orgId,
            branch_id: sub.branch_id,
            definition_code: "subscription.frozen",
            member_id: sub.member_id,
            entity_type: "subscription",
            entity_id: sub.id,
            channel: "in_app",
            payload: { subscription_number: sub.subscription_number, freeze_end_date: data.endDate },
            dedupe_key: `subscription.frozen:${freeze.id}`,
          },
        ],
        skipDuplicates: true,
      });

      await logAuditEvent(
        {
          organizationId: orgId,
          branchId: sub.branch_id,
          actorUserId: session.userId,
          action: "subscription.frozen",
          entityType: "membership_subscription",
          entityId: sub.id,
          ...meta,
        },
        tx,
      );

      return {
        freezeId: freeze.id,
        newEndDate: evaluation.newSubscriptionEndDate,
        daysUsed: evaluation.requestedDays,
      };
    });
  });

export const resumeSubscriptionEarlyFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => resumeFreezeSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();
    const meta = getRequestMeta();

    const sub = await prisma.membership_subscriptions.findFirst({
      where: { id: data.subscriptionId, organization_id: orgId },
      include: { branches: { select: { timezone: true } } },
    });
    if (!sub) throw AppError.notFound("Subscription");

    await requirePermission(session, orgId, "subscriptions.freeze", sub.branch_id);

    const freeze = await prisma.membership_freezes.findFirst({
      where: {
        id: data.freezeId,
        organization_id: orgId,
        subscription_id: sub.id,
        status: "active",
      },
    });
    if (!freeze) throw AppError.notFound("Active freeze record");

    const resumeDate = data.resumeDate ?? todayInTimezone(sub.branches.timezone);
    const adjustment = calculateEarlyResume({
      freezeStartDate: toIsoDateString(freeze.start_date),
      freezeEndDate: toIsoDateString(freeze.end_date),
      plannedDays: freeze.planned_days,
      subscriptionEndDate: toIsoDateString(sub.end_date),
      resumeDate,
    });

    return prisma.$transaction(async (tx) => {
      await tx.membership_freezes.update({
        where: { id: freeze.id },
        data: {
          status: "completed",
          actual_days: adjustment.actualDays,
          resumed_early_at: new Date(),
        },
      });

      await tx.membership_subscriptions.update({
        where: { id: sub.id },
        data: {
          status: "active",
          end_date: isoDateToUtcDate(adjustment.adjustedSubscriptionEndDate),
          status_reason: data.reason ?? "Resumed early from freeze",
          updated_by: session.userId,
        },
      });

      await tx.subscription_status_history.create({
        data: {
          organization_id: orgId,
          subscription_id: sub.id,
          from_status: "frozen",
          to_status: "active",
          reason: data.reason ?? "Resumed early from freeze",
          source: "freeze",
          actor_user_id: session.userId,
          metadata: { freezeId: freeze.id, actualDays: adjustment.actualDays, unusedDays: adjustment.unusedDays },
        },
      });

      await logAuditEvent(
        {
          organizationId: orgId,
          branchId: sub.branch_id,
          actorUserId: session.userId,
          action: "subscription.freeze_resumed_early",
          entityType: "membership_subscription",
          entityId: sub.id,
          ...meta,
        },
        tx,
      );

      return {
        actualDays: adjustment.actualDays,
        unusedDays: adjustment.unusedDays,
        newEndDate: adjustment.adjustedSubscriptionEndDate,
      };
    });
  });

export const cancelSubscriptionFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => cancelOrSuspendSubscriptionSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();
    const meta = getRequestMeta();

    const sub = await prisma.membership_subscriptions.findFirst({
      where: { id: data.subscriptionId, organization_id: orgId },
    });
    if (!sub) throw AppError.notFound("Subscription");

    if (["scheduled", "active", "frozen", "suspended"].includes(sub.status)) {
      throw AppError.validation(
        "Active or paid subscriptions must be cancelled through the Cancellation Request & Approval workflow.",
      );
    }

    await requirePermission(session, orgId, "subscriptions.cancel", sub.branch_id);
    assertValidTransition(sub.status as SubscriptionStatus, "cancelled", sub.payment_status as PaymentStatus);

    return prisma.$transaction(async (tx) => {
      await tx.membership_subscriptions.update({
        where: { id: sub.id },
        data: {
          status: "cancelled",
          status_reason: data.reason,
          cancelled_at: new Date(),
          updated_by: session.userId,
        },
      });
      await tx.subscription_status_history.create({
        data: {
          organization_id: orgId,
          subscription_id: sub.id,
          from_status: sub.status,
          to_status: "cancelled",
          reason: data.reason,
          source: "user",
          actor_user_id: session.userId,
        },
      });
      await logAuditEvent(
        {
          organizationId: orgId,
          branchId: sub.branch_id,
          actorUserId: session.userId,
          action: "subscription.cancelled",
          entityType: "membership_subscription",
          entityId: sub.id,
          ...meta,
        },
        tx,
      );
      return { id: sub.id, status: "cancelled" };
    });
  });

export const suspendSubscriptionFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => cancelOrSuspendSubscriptionSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();
    const meta = getRequestMeta();

    const sub = await prisma.membership_subscriptions.findFirst({
      where: { id: data.subscriptionId, organization_id: orgId },
    });
    if (!sub) throw AppError.notFound("Subscription");

    await requirePermission(session, orgId, "subscriptions.suspend", sub.branch_id);
    assertValidTransition(sub.status as SubscriptionStatus, "suspended", sub.payment_status as PaymentStatus);

    return prisma.$transaction(async (tx) => {
      await tx.membership_subscriptions.update({
        where: { id: sub.id },
        data: {
          status: "suspended",
          status_reason: data.reason,
          suspended_at: new Date(),
          updated_by: session.userId,
        },
      });
      await tx.subscription_status_history.create({
        data: {
          organization_id: orgId,
          subscription_id: sub.id,
          from_status: sub.status,
          to_status: "suspended",
          reason: data.reason,
          source: "user",
          actor_user_id: session.userId,
        },
      });
      await logAuditEvent(
        {
          organizationId: orgId,
          branchId: sub.branch_id,
          actorUserId: session.userId,
          action: "subscription.suspended",
          entityType: "membership_subscription",
          entityId: sub.id,
          ...meta,
        },
        tx,
      );
      return { id: sub.id, status: "suspended" };
    });
  });

export const runLifecycleTickFn = createServerFn({ method: "POST" }).handler(async () => {
  const session = await requireActiveSession();
  const orgId = resolveActiveOrgId(session, undefined);
  await requirePermission(session, orgId, "settings.manage");
  const prisma = getPrisma();

  const rows = await prisma.$queryRaw<Array<{ result: JsonObject }>>`
    SELECT app_security.run_membership_lifecycle_tick() AS result
  `;
  return rows[0]?.result ?? {};
});

export const getSubscriptionsDashboardFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid().optional(), branchId: z.string().uuid().nullable().optional() }).strict().parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const branchId = data.branchId ?? null;
    await requirePermission(session, orgId, "subscriptions.view", branchId);

    const prisma = getPrisma();
    const org = await prisma.organizations.findUnique({ where: { id: orgId }, select: { timezone: true } });
    const settings = await prisma.membership_settings.findUnique({ where: { organization_id: orgId } });
    const today = todayInTimezone(org?.timezone ?? "UTC");
    const expiringCutoff = isoDateToUtcDate(addDays(today, settings?.expiring_soon_days ?? 7));
    const bf = branchId ? { branch_id: branchId } : {};

    const [
      active,
      scheduled,
      frozen,
      pendingPayment,
      pendingApproval,
      expiringSoon,
      pendingFreezes,
      pendingCancellations,
      issuedGuestPasses,
    ] = await Promise.all([
      prisma.membership_subscriptions.count({ where: { organization_id: orgId, status: "active", ...bf } }),
      prisma.membership_subscriptions.count({ where: { organization_id: orgId, status: "scheduled", ...bf } }),
      prisma.membership_subscriptions.count({ where: { organization_id: orgId, status: "frozen", ...bf } }),
      prisma.membership_subscriptions.count({ where: { organization_id: orgId, status: "pending_payment", ...bf } }),
      prisma.membership_subscriptions.count({ where: { organization_id: orgId, status: "pending_approval", ...bf } }),
      prisma.membership_subscriptions.count({
        where: { organization_id: orgId, status: "active", end_date: { lte: expiringCutoff }, ...bf },
      }),
      prisma.membership_freezes.count({ where: { organization_id: orgId, status: "pending", ...bf } }),
      prisma.subscription_cancellation_requests.count({
        where: {
          organization_id: orgId,
          status: { in: ["requested", "under_review", "refund_pending", "cancellation_pending"] },
          ...bf,
        },
      }),
      prisma.subscription_guest_passes.count({ where: { organization_id: orgId, status: "issued" } }),
    ]);

    return {
      active,
      scheduled,
      frozen,
      pendingPayment,
      pendingApproval,
      expiringSoon,
      pendingFreezes,
      pendingCancellations,
      issuedGuestPasses,
    };
  });
