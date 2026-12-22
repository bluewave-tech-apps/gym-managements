import { z } from "zod";

export const benefitValueTypeEnum = z.enum([
  "boolean",
  "integer",
  "decimal",
  "text",
  "branch_list",
  "json",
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
export const planStatusEnum = z.enum(["draft", "active", "inactive", "archived"]);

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
  })
  .strict();

export const planBenefitInputSchema = z
  .object({
    benefitTypeId: z.string().uuid(),
    isEnabled: z.boolean().default(true),
    configValue: z.record(z.unknown()).default({}),
  })
  .strict();

export const planBranchInputSchema = z
  .object({
    branchId: z.string().uuid(),
    canSell: z.boolean().default(true),
    canAccess: z.boolean().default(true),
  })
  .strict();

const planBaseFields = {
  organizationId: z.string().uuid().optional(),
  planCode: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9_-]{2,32}$/, "Use uppercase letters, digits, underscores, or hyphens"),
  name: z.string().trim().min(2).max(150),
  description: z.string().trim().max(2000).optional().nullable(),
  basePrice: z.number().finite().min(0),
  minAllowedPrice: z.number().finite().min(0),
  defaultDiscountAmount: z.number().finite().min(0).default(0),
  currencyCode: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/)
    .default("EGP"),
  taxRatePercent: z.number().finite().min(0).max(100).default(0),
  durationValue: z.number().int().positive(),
  durationUnit: durationUnitEnum,
  startDatePolicy: startDatePolicyEnum.default("selected_date"),
  allowCustomDuration: z.boolean().default(false),
  branchAvailabilityMode: branchAvailabilityModeEnum.default("all_branches"),
  benefits: z.array(planBenefitInputSchema).default([]),
  branches: z.array(planBranchInputSchema).default([]),
};

export const createPlanSchema = z
  .object(planBaseFields)
  .strict()
  .refine((v) => v.minAllowedPrice <= v.basePrice, {
    message: "Minimum allowed price cannot exceed base price",
    path: ["minAllowedPrice"],
  })
  .refine((v) => v.defaultDiscountAmount <= v.basePrice, {
    message: "Default discount cannot exceed base price",
    path: ["defaultDiscountAmount"],
  })
  .refine(
    (v) => v.branchAvailabilityMode !== "selected_branches" || v.branches.length > 0,
    {
      message: "Select at least one branch when branch availability is 'selected_branches'",
      path: ["branches"],
    },
  );

export const updatePlanSchema = z
  .object({
    ...planBaseFields,
    planId: z.string().uuid(),
  })
  .strict()
  .refine((v) => v.minAllowedPrice <= v.basePrice, {
    message: "Minimum allowed price cannot exceed base price",
    path: ["minAllowedPrice"],
  })
  .refine((v) => v.defaultDiscountAmount <= v.basePrice, {
    message: "Default discount cannot exceed base price",
    path: ["defaultDiscountAmount"],
  });

export const setPlanStatusSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    planId: z.string().uuid(),
    status: planStatusEnum,
  })
  .strict();

export const listPlansSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    status: planStatusEnum.optional(),
    branchId: z.string().uuid().nullable().optional(),
    query: z.string().trim().max(120).optional(),
    page: z.number().int().min(1).default(1),
    pageSize: z.number().int().min(1).max(100).default(25),
  })
  .strict();
