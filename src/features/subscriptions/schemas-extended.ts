import { z } from "zod";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD format");

export const subscriptionTypeEnum = z.enum(["new", "renewal", "upgrade", "downgrade", "replacement"]);

export const entitlementOperationSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    entitlementId: z.string().uuid(),
    branchId: z.string().uuid(),
    quantity: z.number().int().positive(),
    referenceType: z.string().trim().min(2).max(64),
    referenceId: z.string().uuid(),
    idempotencyKey: z.string().trim().min(8).max(160),
    periodDate: isoDate.optional(),
    reason: z.string().trim().max(500).optional(),
  })
  .strict();

export const adjustEntitlementSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    entitlementId: z.string().uuid(),
    branchId: z.string().uuid(),
    quantity: z.number().int().positive().max(10000),
    direction: z.enum(["credit", "debit"]),
    reason: z.string().trim().min(3).max(500),
    adjustmentReference: z.string().trim().max(120).optional(),
    idempotencyKey: z.string().trim().min(8).max(160),
  })
  .strict();

export const reverseEntitlementUsageSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    ledgerEntryId: z.string().uuid(),
    reason: z.string().trim().min(3).max(500),
    idempotencyKey: z.string().trim().min(8).max(160),
  })
  .strict();

export const listEntitlementUsageSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    subscriptionId: z.string().uuid(),
    entitlementId: z.string().uuid().optional(),
    operationType: z.enum(["grant", "reserve", "consume", "release", "adjustment", "reversal", "expire"]).optional(),
    page: z.number().int().min(1).default(1),
    pageSize: z.number().int().min(1).max(100).default(25),
  })
  .strict();

export const requestFreezeSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    subscriptionId: z.string().uuid(),
    startDate: isoDate,
    endDate: isoDate,
    reason: z.string().trim().min(3).max(500),
    idempotencyKey: z.string().trim().min(8).max(160).optional(),
  })
  .strict();

export const decideFreezeSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    freezeId: z.string().uuid(),
    decision: z.enum(["approve", "reject"]),
    reason: z.string().trim().max(500).optional(),
  })
  .strict();

export const listFreezesSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    branchId: z.string().uuid().nullable().optional(),
    subscriptionId: z.string().uuid().optional(),
    status: z.enum(["pending", "approved", "rejected", "active", "completed", "cancelled"]).optional(),
    page: z.number().int().min(1).default(1),
    pageSize: z.number().int().min(1).max(100).default(25),
  })
  .strict();

export const overrideBranchAccessSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    subscriptionId: z.string().uuid(),
    branchId: z.string().uuid(),
    accessType: z.enum(["allowed", "denied"]),
    reason: z.string().trim().min(3).max(500),
  })
  .strict();

export const recalculateBranchAccessSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    subscriptionId: z.string().uuid(),
    resetOverrides: z.boolean().default(false),
    reason: z.string().trim().min(3).max(500),
  })
  .strict();

export const issueGuestPassSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    subscriptionId: z.string().uuid(),
    entitlementId: z.string().uuid().optional(),
    guestMemberId: z.string().uuid().optional(),
    guestName: z.string().trim().min(2).max(150),
    guestPhone: z.string().trim().max(40).optional(),
    validFrom: isoDate,
    validUntilExclusive: isoDate,
    idempotencyKey: z.string().trim().min(8).max(160),
  })
  .strict();

export const verifyGuestPassSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    passCode: z.string().trim().min(16).max(128),
    branchId: z.string().uuid(),
    consume: z.boolean().default(true),
  })
  .strict();

export const revokeGuestPassSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    guestPassId: z.string().uuid(),
    reason: z.string().trim().min(3).max(500),
  })
  .strict();

export const listGuestPassesSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    subscriptionId: z.string().uuid().optional(),
    status: z.enum(["issued", "used", "expired", "revoked"]).optional(),
    page: z.number().int().min(1).default(1),
    pageSize: z.number().int().min(1).max(100).default(25),
  })
  .strict();

export const requestCancellationSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    subscriptionId: z.string().uuid(),
    cancellationType: z
      .enum(["standard", "non_payment", "medical", "relocation", "upgrade_replace", "admin"])
      .default("standard"),
    reason: z.string().trim().min(3).max(500),
    refundRequired: z.boolean().default(false),
    refundAmount: z.number().finite().min(0).optional(),
    idempotencyKey: z.string().trim().min(8).max(160).optional(),
  })
  .strict();

export const decideCancellationSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    cancellationId: z.string().uuid(),
    decision: z.enum(["approve", "reject"]),
    refundRequired: z.boolean().optional(),
    refundAmount: z.number().finite().min(0).optional(),
    reason: z.string().trim().max(500).optional(),
  })
  .strict();

export const completeCancellationSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    cancellationId: z.string().uuid(),
    reason: z.string().trim().max(500).optional(),
  })
  .strict();

export const listCancellationsSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    branchId: z.string().uuid().nullable().optional(),
    subscriptionId: z.string().uuid().optional(),
    status: z
      .enum([
        "requested",
        "under_review",
        "rejected",
        "approved",
        "refund_pending",
        "cancellation_pending",
        "completed",
      ])
      .optional(),
    page: z.number().int().min(1).default(1),
    pageSize: z.number().int().min(1).max(100).default(25),
  })
  .strict();
