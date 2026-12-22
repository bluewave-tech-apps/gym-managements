import { z } from "zod";

export const paymentStatusEnum = z.enum(["pending", "completed", "failed", "refunded", "cancelled"]);

export const recordPaymentSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    subscriptionId: z.string().uuid(),
    paymentMethodId: z.string().uuid(),
    amount: z.number().finite().min(0),
    currencyCode: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{3}$/),
    transactionReference: z.string().trim().max(120).optional().nullable(),
    markCompleted: z.boolean().default(false),
    notes: z.string().trim().max(500).optional().nullable(),
    idempotencyKey: z.string().trim().min(8).max(120),
  })
  .strict();

export const verifyPaymentSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    paymentId: z.string().uuid(),
    decision: z.enum(["confirm", "reject"]),
    reason: z.string().trim().max(500).optional(),
  })
  .strict();

export const refundPaymentSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    paymentId: z.string().uuid(),
    amount: z.number().finite().positive(),
    reason: z.string().trim().min(3).max(500),
    referenceNumber: z.string().trim().max(120).optional().nullable(),
    idempotencyKey: z.string().trim().min(8).max(120),
  })
  .strict();

export const listPaymentsSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    branchId: z.string().uuid().nullable().optional(),
    memberId: z.string().uuid().optional(),
    subscriptionId: z.string().uuid().optional(),
    status: paymentStatusEnum.optional(),
    paymentMethodId: z.string().uuid().optional(),
    page: z.number().int().min(1).default(1),
    pageSize: z.number().int().min(1).max(100).default(25),
  })
  .strict();
