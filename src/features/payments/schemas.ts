import { z } from "zod";

export const paymentStatusEnum = z.enum([
  "pending",
  "awaiting_verification",
  "completed",
  "failed",
  "rejected",
  "refunded",
  "cancelled",
]);

export const proofUploadSchema = z
  .object({
    fileName: z.string().trim().min(1).max(200),
    mimeType: z.enum(["image/jpeg", "image/png", "image/webp", "application/pdf"]),
    base64Data: z.string().min(16).max(15_000_000),
  })
  .strict();

export const recordPaymentSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    subscriptionId: z.string().uuid(),
    paymentMethodId: z.string().uuid(),
    cashShiftId: z.string().uuid().optional().nullable(),
    amount: z.number().finite().min(0),
    currencyCode: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{3}$/),
    transactionReference: z.string().trim().max(120).optional().nullable(),
    transferBankName: z.string().trim().max(120).optional().nullable(),
    transferAccountLast4: z
      .string()
      .trim()
      .regex(/^\d{4}$/)
      .optional()
      .nullable(),
    transferDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional()
      .nullable(),
    proof: proofUploadSchema.optional().nullable(),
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
    paymentMethodId: z.string().uuid().optional(),
    cashShiftId: z.string().uuid().optional().nullable(),
    amount: z.number().finite().positive(),
    reason: z.string().trim().min(3).max(500),
    notes: z.string().trim().max(500).optional().nullable(),
    referenceNumber: z.string().trim().max(120).optional().nullable(),
    idempotencyKey: z.string().trim().min(8).max(120),
  })
  .strict();

export const cancelPaymentSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    paymentId: z.string().uuid(),
    reason: z.string().trim().min(3).max(500),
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
    receivedBy: z.string().uuid().optional(),
    search: z.string().trim().max(120).optional(),
    dateFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    dateTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    sortBy: z.enum(["payment_date", "amount", "payment_number", "status"]).default("payment_date"),
    sortDir: z.enum(["asc", "desc"]).default("desc"),
    page: z.number().int().min(1).default(1),
    pageSize: z.number().int().min(1).max(100).default(25),
  })
  .strict();
