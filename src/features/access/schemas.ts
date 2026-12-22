import { z } from "zod";

export const validateAccessSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    branchId: z.string().uuid(),
    entryMethod: z.enum(["qr", "manual_search"]),
    qrToken: z.string().trim().min(1).max(256).optional(),
    memberId: z.string().uuid().optional(),
    deviceId: z.string().trim().max(120).optional(),
    autoCheckIn: z.boolean().default(false),
    idempotencyKey: z.string().trim().min(8).max(120).optional(),
  })
  .strict()
  .refine(
    (v) => (v.entryMethod === "qr" ? Boolean(v.qrToken) : Boolean(v.memberId)),
    { message: "QR scans require qrToken; manual search requires memberId" },
  );

export const overrideAccessSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    branchId: z.string().uuid(),
    memberId: z.string().uuid(),
    reason: z.string().trim().min(5, "Provide a clear override reason (min 5 chars)").max(500),
    deviceId: z.string().trim().max(120).optional(),
    idempotencyKey: z.string().trim().min(8).max(120).optional(),
  })
  .strict();

export const listAccessAttemptsSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    branchId: z.string().uuid().nullable().optional(),
    memberId: z.string().uuid().optional(),
    accessResult: z.enum(["allowed", "denied"]).optional(),
    page: z.number().int().min(1).default(1),
    pageSize: z.number().int().min(1).max(100).default(25),
  })
  .strict();
