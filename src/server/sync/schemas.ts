import { z } from "zod";

export const syncEntityTypeSchema = z.enum([
  "member",
  "membership",
  "plan",
  "attendance_event",
  "payment_intent",
  "cash_shift",
  "class_schedule",
  "class_session",
  "facility",
  "branch",
  "settings",
]);

export const syncOperationTypeSchema = z.enum(["CREATE", "UPDATE", "DELETE", "COMMAND"]);

export const syncStatusSchema = z.enum([
  "PENDING",
  "PROCESSING",
  "SYNCED",
  "FAILED",
  "CONFLICT",
  "REQUIRES_REVIEW",
  "REJECTED",
]);

export const registerDeviceSchema = z.object({
  deviceFingerprint: z.string().trim().min(8).max(128),
  deviceLabel: z.string().trim().min(1).max(120),
  platform: z.enum(["web", "android_pwa", "ios_pwa", "desktop_pwa", "tablet_pwa"]).default("web"),
  branchId: z.string().uuid().nullable().optional(),
  appVersion: z.string().trim().max(40).optional(),
});

export const syncPushOperationSchema = z.object({
  id: z.string().uuid(),
  idempotencyKey: z.string().trim().min(8).max(160),
  entityType: syncEntityTypeSchema,
  entityId: z.string().trim().min(1).max(120),
  operationType: syncOperationTypeSchema,
  payload: z.record(z.unknown()),
  baseSnapshot: z.record(z.unknown()).nullable().optional(),
  branchId: z.string().uuid().nullable().optional(),
  deviceId: z.string().uuid().nullable().optional(),
  clientCapturedAt: z.string().datetime(),
  schemaVersion: z.number().int().min(1).max(10).default(1),
});

export const syncPushBatchSchema = z.object({
  deviceFingerprint: z.string().trim().min(8).max(128).optional(),
  operations: z.array(syncPushOperationSchema).min(1).max(50),
});

export const offlineMemberCreateSchema = z.object({
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().min(1).max(80),
  primaryPhone: z.string().trim().min(5).max(30).nullable().optional(),
  email: z.string().trim().email().max(120).nullable().optional(),
  nationalId: z.string().trim().max(40).nullable().optional(),
  dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  gender: z.enum(["male", "female", "other", "prefer_not_to_say"]).nullable().optional(),
  address: z.string().trim().max(300).nullable().optional(),
  emergencyContactName: z.string().trim().max(120).nullable().optional(),
  emergencyContactPhone: z.string().trim().max(30).nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
});

export const offlineMemberUpdateSchema = offlineMemberCreateSchema.partial();

export const offlineAttendanceEventSchema = z.object({
  clientEventId: z.string().uuid(),
  qrToken: z.string().trim().min(1).max(512).nullable().optional(),
  memberId: z.string().uuid().nullable().optional(),
  entryMethod: z.enum(["qr", "manual", "card"]).default("qr"),
  scanMode: z.enum(["auto", "check_in", "check_out"]).default("auto"),
  notes: z.string().trim().max(300).nullable().optional(),
});

export const offlinePaymentIntentSchema = z.object({
  clientIntentId: z.string().uuid(),
  memberId: z.string().uuid().nullable().optional(),
  subscriptionId: z.string().uuid().nullable().optional(),
  paymentMethod: z.enum(["cash", "bank_transfer"]),
  amountCents: z.number().int().positive().max(100_000_000),
  currency: z.string().trim().length(3).default("EGP"),
  cashRegisterId: z.string().uuid().nullable().optional(),
  cashShiftId: z.string().uuid().nullable().optional(),
  transferReference: z.string().trim().max(120).nullable().optional(),
  notes: z.string().trim().max(500).nullable().optional(),
});

export const resolveConflictSchema = z.object({
  conflictId: z.string().uuid(),
  resolution: z.enum([
    "RESOLVED_SERVER",
    "RESOLVED_LOCAL",
    "RESOLVED_MERGED",
    "APPROVED",
    "REJECTED",
    "DISMISSED",
  ]),
  mergedPatch: z.record(z.unknown()).optional(),
  notes: z.string().trim().max(500).optional(),
});

export const reviewPaymentIntentSchema = z.object({
  intentId: z.string().uuid(),
  decision: z.enum(["reject", "cancel"]),
  reason: z.string().trim().min(2).max(400),
});

export interface SyncPushItemResult {
  clientOpId: string;
  idempotencyKey: string;
  status: z.infer<typeof syncStatusSchema>;
  serverTimestamp: string;
  resultEntityId: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  replayed: boolean;
  conflict?: {
    id: string;
    reason: string;
    localSnapshot: Record<string, unknown>;
    serverSnapshot: Record<string, unknown>;
    baseSnapshot: Record<string, unknown>;
  };
}
