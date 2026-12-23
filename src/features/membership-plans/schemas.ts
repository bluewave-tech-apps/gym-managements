import { z } from "zod";

export const benefitValueTypeEnum = z.enum([
  "boolean",
  "integer",
  "decimal",
  "text",
  "branch_list",
  "json",
]);

export const planTypeEnum = z.enum([
  "standard",
  "trial",
  "student",
  "corporate",
  "family",
  "pt_package",
  "class_pack",
  "day_pass",
]);

export const durationUnitEnum = z.enum(["days", "weeks", "months", "years"]);
export const startDatePolicyEnum = z.enum([
  "purchase_date",
  "selected_date",
  "next_billing_cycle",
  "after_previous",
]);
export const branchAvailabilityModeEnum = z.enum([
  "all_branches",
  "selected_branches",
  "home_branch_only",
]);
export const customerEligibilityModeEnum = z.enum(["all", "selected"]);
export const classConsumptionModeEnum = z.enum([
  "booking_based",
  "attendance_based",
  "both",
]);
export const planStatusEnum = z.enum(["draft", "active", "inactive", "archived"]);
export const planVersionStatusEnum = z.enum([
  "draft",
  "pending_approval",
  "approved",
  "rejected",
  "published",
  "superseded",
  "archived",
]);
export const limitTypeEnum = z.enum(["unlimited", "limited", "boolean"]);
export const resetPolicyEnum = z.enum([
  "never",
  "daily",
  "weekly",
  "monthly",
  "subscription_period",
]);
export const resetAnchorEnum = z.enum(["subscription", "calendar"]);
export const carryForwardPolicyEnum = z.enum(["none", "allowed"]);
export const freezeBehaviorEnum = z.enum([
  "pause_validity",
  "preserve_balance",
  "continue_validity",
]);
export const branchAccessRuleEnum = z.enum(["allow", "exclude"]);
export const genderRestrictionEnum = z.enum(["any", "male", "female"]);
export const salesChannelCodeEnum = z.enum([
  "front_desk",
  "online",
  "mobile_app",
  "corporate_portal",
  "partner_api",
]);

export const createBenefitTypeSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    code: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z][a-z0-9_]{1,63}$/, "Use lowercase letters, numbers, and underscores"),
    name: z.string().trim().min(2).max(120),
    description: z.string().trim().max(500).optional().nullable(),
    valueType: benefitValueTypeEnum,
    unitLabel: z.string().trim().max(32).optional().nullable(),
    categoryId: z.string().uuid().optional().nullable(),
  })
  .strict();

export const createCustomerTypeSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    code: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z][a-z0-9_]{1,49}$/, "Use lowercase letters, numbers, and underscores"),
    name: z.string().trim().min(2).max(100),
    description: z.string().trim().max(300).optional().nullable(),
  })
  .strict();

export const planPriceInputSchema = z
  .object({
    id: z.string().uuid().optional(),
    currencyId: z.string().uuid(),
    amount: z.number().finite().min(0),
    originalAmount: z.number().finite().min(0).optional().nullable(),
    minAllowedPrice: z.number().finite().min(0).default(0),
    defaultDiscountAmount: z.number().finite().min(0).default(0),
    taxRatePercent: z.number().finite().min(0).max(100).default(0),
    taxInclusive: z.boolean().default(false),
    isActive: z.boolean().default(true),
    validFrom: z.string().min(1).optional(),
    validUntil: z.string().min(1).optional().nullable(),
  })
  .strict()
  .refine((v) => v.minAllowedPrice <= v.amount, {
    message: "Minimum allowed price cannot exceed amount",
    path: ["minAllowedPrice"],
  })
  .refine((v) => v.defaultDiscountAmount <= v.amount, {
    message: "Default discount cannot exceed amount",
    path: ["defaultDiscountAmount"],
  });

export const planEntitlementInputSchema = z
  .object({
    benefitTypeId: z.string().uuid(),
    isEnabled: z.boolean().default(true),
    isOptional: z.boolean().default(false),
    isUnlimited: z.boolean().default(false),
    quantity: z.number().int().min(0).optional().nullable(),
    limitType: limitTypeEnum.default("limited"),
    resetPolicy: resetPolicyEnum.default("never"),
    resetAnchor: resetAnchorEnum.default("subscription"),
    carryForwardPolicy: carryForwardPolicyEnum.default("none"),
    carryForwardLimit: z.number().int().min(0).optional().nullable(),
    freezeBehavior: freezeBehaviorEnum.default("pause_validity"),
    usageRules: z.record(z.unknown()).default({}),
    configValue: z.record(z.unknown()).default({}),
  })
  .strict()
  .refine(
    (v) =>
      (v.limitType === "unlimited" && v.isUnlimited && v.quantity == null) ||
      (v.limitType === "boolean" && !v.isUnlimited && v.quantity == null) ||
      (v.limitType === "limited" && !v.isUnlimited && v.quantity != null && v.quantity >= 0),
    {
      message: "Quantity must match limit type (required for limited, null for unlimited/boolean)",
      path: ["quantity"],
    },
  );

export const freezePolicyInputSchema = z
  .object({
    isEnabled: z.boolean().default(false),
    maxFreezeCount: z.number().int().min(0).default(0),
    maxFreezeDays: z.number().int().min(0).default(0),
    minFreezeDays: z.number().int().min(0).default(0),
    maxSingleFreezeDays: z.number().int().min(0).default(0),
    requiresApproval: z.boolean().default(true),
    freezeFeeAmount: z.number().finite().min(0).default(0),
  })
  .strict()
  .refine(
    (v) =>
      !v.isEnabled ||
      (v.maxFreezeCount >= 1 &&
        v.maxFreezeDays >= 1 &&
        v.minFreezeDays >= 1 &&
        v.maxSingleFreezeDays >= v.minFreezeDays &&
        v.maxSingleFreezeDays <= v.maxFreezeDays),
    {
      message: "Freeze limits must satisfy 1 <= min <= max single <= max total",
      path: ["maxSingleFreezeDays"],
    },
  );

export const guestPassPolicyInputSchema = z
  .object({
    isEnabled: z.boolean().default(false),
    isUnlimited: z.boolean().default(false),
    quantity: z.number().int().positive().optional().nullable(),
    resetPolicy: resetPolicyEnum.default("subscription_period"),
    maxPerGuestPerMonth: z.number().int().positive().optional().nullable(),
    sameBranchOnly: z.boolean().default(false),
    requiresApproval: z.boolean().default(false),
    guestRestrictions: z.record(z.unknown()).default({}),
  })
  .strict()
  .refine(
    (v) => !v.isEnabled || v.isUnlimited || (v.quantity != null && v.quantity > 0),
    {
      message: "Specify guest pass quantity or enable unlimited",
      path: ["quantity"],
    },
  );

export const classPolicyInputSchema = z
  .object({
    isEnabled: z.boolean().default(false),
    consumptionMode: classConsumptionModeEnum.default("attendance_based"),
    noShowConsumes: z.boolean().default(false),
    lateCancelConsumes: z.boolean().default(false),
    maxBookingsPerDay: z.number().int().positive().optional().nullable(),
    maxBookingsPerWeek: z.number().int().positive().optional().nullable(),
    advanceBookingDays: z.number().int().min(0).optional().nullable(),
    cancellationDeadlineMinutes: z.number().int().min(0).optional().nullable(),
    allowWaitlist: z.boolean().default(true),
    notes: z.string().trim().max(500).optional().nullable(),
  })
  .strict();

export const planBranchAccessInputSchema = z
  .object({
    branchId: z.string().uuid(),
    accessRule: branchAccessRuleEnum.default("allow"),
    canSell: z.boolean().default(true),
    canAccess: z.boolean().default(true),
  })
  .strict();

export const planRestrictionsInputSchema = z
  .object({
    minAge: z.number().int().min(0).max(120).optional().nullable(),
    maxAge: z.number().int().min(0).max(120).optional().nullable(),
    genderRestriction: genderRestrictionEnum.default("any"),
    maxActiveSubscriptionsPerMember: z.number().int().positive().optional().nullable(),
    maxTotalSales: z.number().int().positive().optional().nullable(),
    newMembersOnly: z.boolean().default(false),
    allowRenewal: z.boolean().default(true),
    allowUpgrade: z.boolean().default(true),
    allowDowngrade: z.boolean().default(true),
    purchaseWindowStart: z.string().min(1).optional().nullable(),
    purchaseWindowEnd: z.string().min(1).optional().nullable(),
  })
  .strict()
  .refine(
    (v) => v.minAge == null || v.maxAge == null || v.maxAge >= v.minAge,
    { message: "Max age must be >= min age", path: ["maxAge"] },
  );

export const salesChannelInputSchema = z
  .object({
    channelCode: salesChannelCodeEnum,
    isEnabled: z.boolean().default(true),
    availableFrom: z.string().min(1).optional().nullable(),
    availableUntil: z.string().min(1).optional().nullable(),
  })
  .strict();

const versionDraftPayload = {
  name: z.string().trim().min(2).max(150),
  description: z.string().trim().max(2000).optional().nullable(),
  durationValue: z.number().int().positive(),
  durationUnit: durationUnitEnum,
  startDatePolicy: startDatePolicyEnum.default("selected_date"),
  allowCustomDuration: z.boolean().default(false),
  branchAvailabilityMode: branchAvailabilityModeEnum.default("all_branches"),
  customerEligibilityMode: customerEligibilityModeEnum.default("all"),
  classConsumptionMode: classConsumptionModeEnum.default("attendance_based"),
  effectiveFrom: z.string().min(1).optional().nullable(),
  effectiveUntil: z.string().min(1).optional().nullable(),
  changeSummary: z.string().trim().max(500).optional().nullable(),
  prices: z.array(planPriceInputSchema).min(1, "Add at least one price"),
  entitlements: z.array(planEntitlementInputSchema).default([]),
  freezePolicy: freezePolicyInputSchema.default({}),
  guestPassPolicy: guestPassPolicyInputSchema.default({}),
  classPolicy: classPolicyInputSchema.default({}),
  branches: z.array(planBranchAccessInputSchema).default([]),
  customerTypeIds: z.array(z.string().uuid()).default([]),
  restrictions: planRestrictionsInputSchema.default({}),
  salesChannels: z
    .array(salesChannelInputSchema)
    .default([{ channelCode: "front_desk", isEnabled: true }]),
};

export const createPlanSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    planCode: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9_-]{2,32}$/, "Use uppercase letters, digits, underscores, or hyphens"),
    planType: planTypeEnum.default("standard"),
    ...versionDraftPayload,
  })
  .strict();

export const updatePlanDraftSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    planId: z.string().uuid(),
    versionId: z.string().uuid(),
    planType: planTypeEnum.optional(),
    ...versionDraftPayload,
  })
  .strict();

export const createPlanVersionSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    planId: z.string().uuid(),
    sourceVersionId: z.string().uuid(),
    changeSummary: z.string().trim().max(500).optional().nullable(),
  })
  .strict();

export const duplicatePlanSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    sourcePlanId: z.string().uuid(),
    sourceVersionId: z.string().uuid().optional(),
    newPlanCode: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9_-]{2,32}$/),
    newName: z.string().trim().min(2).max(150),
  })
  .strict();

export const submitPlanApprovalSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    versionId: z.string().uuid(),
    comments: z.string().trim().max(1000).optional().nullable(),
  })
  .strict();

export const decidePlanApprovalSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    requestId: z.string().uuid(),
    decision: z.enum(["approved", "rejected"]),
    comments: z.string().trim().max(1000).optional().nullable(),
  })
  .strict();

export const publishPlanVersionSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    versionId: z.string().uuid(),
    notes: z.string().trim().max(1000).optional().nullable(),
  })
  .strict();

export const planActionSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    planId: z.string().uuid(),
    notes: z.string().trim().max(1000).optional().nullable(),
  })
  .strict();

export const comparePlanVersionsSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    planId: z.string().uuid(),
    leftVersionId: z.string().uuid(),
    rightVersionId: z.string().uuid(),
  })
  .strict();

export const updatePlanApprovalSettingSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    requireMembershipPlanApproval: z.boolean(),
  })
  .strict();

export const listPlansSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    status: planStatusEnum.optional(),
    planType: planTypeEnum.optional(),
    query: z.string().trim().max(120).optional(),
    page: z.number().int().min(1).default(1),
    pageSize: z.number().int().min(1).max(100).default(25),
  })
  .strict();
