import { z } from "zod";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD format");

export const subscriptionStatusEnum = z.enum([
  "draft",
  "pending_approval",
  "pending_payment",
  "scheduled",
  "active",
  "frozen",
  "expired",
  "cancelled",
  "suspended",
]);

export const subscriptionTypeEnum = z.enum(["new", "renewal", "upgrade", "downgrade", "replacement"]);

export const previewSubscriptionSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    memberId: z.string().uuid(),
    planId: z.string().uuid(),
    branchId: z.string().uuid(),
    startDate: isoDate,
    discountAmount: z.number().finite().min(0).default(0),
    customDurationValue: z.number().int().positive().optional(),
    customDurationUnit: z.enum(["days", "weeks", "months", "years"]).optional(),
  })
  .strict();

export const createSubscriptionSchema = previewSubscriptionSchema
  .extend({
    subscriptionType: subscriptionTypeEnum.default("new"),
    previousSubscriptionId: z.string().uuid().optional(),
    saveAsDraft: z.boolean().default(false),
    idempotencyKey: z.string().trim().min(8).max(120),
    reason: z.string().trim().max(500).optional(),
  })
  .strict();

export const renewSubscriptionSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    previousSubscriptionId: z.string().uuid(),
    planId: z.string().uuid().optional(),
    branchId: z.string().uuid().optional(),
    startDate: isoDate.optional(),
    discountAmount: z.number().finite().min(0).default(0),
    idempotencyKey: z.string().trim().min(8).max(120),
  })
  .strict();

export const freezeSubscriptionSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    subscriptionId: z.string().uuid(),
    startDate: isoDate,
    endDate: isoDate,
    reason: z.string().trim().min(3).max(500),
  })
  .strict();

export const resumeFreezeSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    subscriptionId: z.string().uuid(),
    freezeId: z.string().uuid(),
    resumeDate: isoDate.optional(),
    reason: z.string().trim().min(3).max(500).optional(),
  })
  .strict();

export const cancelOrSuspendSubscriptionSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    subscriptionId: z.string().uuid(),
    reason: z.string().trim().min(3).max(500),
  })
  .strict();

export const listSubscriptionsSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    branchId: z.string().uuid().nullable().optional(),
    memberId: z.string().uuid().optional(),
    planId: z.string().uuid().optional(),
    status: subscriptionStatusEnum.optional(),
    expiringWithinDays: z.number().int().min(1).max(90).optional(),
    page: z.number().int().min(1).default(1),
    pageSize: z.number().int().min(1).max(100).default(25),
  })
  .strict();
