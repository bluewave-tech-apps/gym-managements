import { z } from "zod";

export const validateAccessSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    branchId: z.string().uuid(),
    accessPointId: z.string().uuid().optional().nullable(),
    entryMethod: z.enum(["qr", "manual_search"]),
    qrToken: z.string().trim().min(1).max(512).optional(),
    memberId: z.string().uuid().optional(),
    deviceId: z.string().trim().max(120).optional().nullable(),
    scanMode: z.enum(["auto", "check_in", "check_out"]).default("check_in"),
    autoCheckIn: z.boolean().default(false),
    requestId: z.string().trim().min(4).max(120).optional(),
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
    deviceId: z.string().trim().max(120).optional().nullable(),
    accessPointId: z.string().uuid().optional().nullable(),
    idempotencyKey: z.string().trim().min(8).max(120).optional(),
  })
  .strict();

export const listAccessAttemptsSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    branchId: z.string().uuid().nullable().optional(),
    memberId: z.string().uuid().optional(),
    accessDeviceId: z.string().uuid().optional(),
    accessResult: z.enum(["allowed", "denied"]).optional(),
    denialReasonCode: z.string().trim().max(64).optional(),
    entryMethod: z
      .enum(["qr", "barcode", "rfid", "nfc", "manual_search", "override", "turnstile"])
      .optional(),
    dateFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    dateTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    page: z.number().int().min(1).default(1),
    pageSize: z.number().int().min(1).max(100).default(25),
  })
  .strict();

// Access Points ---------------------------------------------------------------
export const accessPointCreateSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    branchId: z.string().uuid(),
    code: z.string().trim().min(2).max(40).regex(/^[A-Za-z0-9_-]+$/, "Use letters, numbers, _ or -"),
    name: z.string().trim().min(2).max(120),
    pointType: z.enum(["main_gate", "turnstile", "studio_door", "pool_gate", "desk"]).default("main_gate"),
    direction: z.enum(["entry", "exit", "bidirectional"]).default("bidirectional"),
    status: z.enum(["active", "inactive", "maintenance"]).default("active"),
  })
  .strict();

export const accessPointUpdateSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    id: z.string().uuid(),
    name: z.string().trim().min(2).max(120).optional(),
    pointType: z.enum(["main_gate", "turnstile", "studio_door", "pool_gate", "desk"]).optional(),
    direction: z.enum(["entry", "exit", "bidirectional"]).optional(),
    status: z.enum(["active", "inactive", "maintenance"]).optional(),
  })
  .strict();

// Access Devices --------------------------------------------------------------
export const accessDeviceCreateSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    branchId: z.string().uuid(),
    accessPointId: z.string().uuid(),
    deviceCode: z.string().trim().min(2).max(50).regex(/^[A-Za-z0-9_-]+$/, "Use letters, numbers, _ or -"),
    name: z.string().trim().min(2).max(120),
    deviceType: z
      .enum(["qr_scanner", "barcode_scanner", "rfid_reader", "turnstile_controller", "tablet"])
      .default("qr_scanner"),
    status: z.enum(["online", "offline", "maintenance", "retired"]).default("online"),
    generateApiKey: z.boolean().default(true),
  })
  .strict();

export const accessDeviceUpdateSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    id: z.string().uuid(),
    branchId: z.string().uuid().optional(),
    accessPointId: z.string().uuid().optional(),
    name: z.string().trim().min(2).max(120).optional(),
    deviceType: z
      .enum(["qr_scanner", "barcode_scanner", "rfid_reader", "turnstile_controller", "tablet"])
      .optional(),
    status: z.enum(["online", "offline", "maintenance", "retired"]).optional(),
  })
  .strict();

export const rotateDeviceKeySchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    id: z.string().uuid(),
  })
  .strict();

// Access Policies (Org default + Branch override) -----------------------------
export const accessPolicyUpdateSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    branchId: z.string().uuid().nullable().optional(),
    attendanceEnabled: z.boolean().default(true),
    qrCheckinEnabled: z.boolean().default(true),
    allowStaticQr: z.boolean().default(true),
    allowDynamicQr: z.boolean().default(true),
    dynamicQrTtlSeconds: z.number().int().min(15).max(600).default(60),
    requireActiveSubscription: z.boolean().default(true),
    blockFrozenSubscriptions: z.boolean().default(true),
    blockExpiredSubscriptions: z.boolean().default(true),
    duplicateEntryPolicy: z.enum(["block_open_session", "warn", "allow"]).default("block_open_session"),
    duplicateWindowMinutes: z.number().int().min(0).max(1440).default(5),
    qrTtlMinutes: z.number().int().min(1).max(525600).nullable().optional(),
    manualCheckinEnabled: z.boolean().default(true),
    manualCheckoutEnabled: z.boolean().default(true),
    requireCheckout: z.boolean().default(false),
    autoCheckoutEnabled: z.boolean().default(false),
    autoCheckoutAfterHours: z.number().int().min(1).max(48).default(12),
    enforceDeviceAuth: z.boolean().default(false),
    allowMultipleOpenSessions: z.boolean().default(false),
    staleSessionWarningHours: z.number().int().min(1).max(48).default(6),
    attendanceTimezone: z.string().trim().max(64).nullable().optional(),
    failedAttemptAlertThreshold: z.number().int().min(2).max(100).default(5),
    failedAttemptWindowMinutes: z.number().int().min(1).max(1440).default(15),
    selfCheckinEnabled: z.boolean().default(true),
    selfCheckinVerificationMode: z.enum(["frictionless", "balanced", "strict"]).default("balanced"),
    selfCheckinChallengeTtlSeconds: z.number().int().min(30).max(600).default(120),
    selfCheckinMaxGpsAccuracyM: z.number().int().min(20).max(500).default(100),
    selfCheckinCooldownMinutes: z.number().int().min(0).max(1440).default(120),
    selfCheckinAllowCheckoutToggle: z.boolean().default(true),
    selfCheckinPendingExpiryMinutes: z.number().int().min(5).max(240).default(30),
    allowedPublicCidrs: z.array(z.string().trim().min(7).max(43)).max(32).default([]),
  })
  .strict();

// QR Credentials Management ---------------------------------------------------
export const issueQrCredentialSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    memberId: z.string().uuid(),
    credentialMode: z.enum(["static", "dynamic"]).default("dynamic"),
    ttlSeconds: z.number().int().min(15).max(600).optional(),
    expiresAt: z.string().datetime({ offset: true }).nullable().optional(),
    reason: z.string().trim().max(300).optional(),
  })
  .strict();

export const revokeQrCredentialByIdSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    credentialId: z.string().uuid(),
    reason: z.string().trim().min(3).max(300).optional(),
  })
  .strict();

export const regenerateQrCredentialByIdSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    credentialId: z.string().uuid(),
    ttlSeconds: z.number().int().min(15).max(600).optional(),
    reason: z.string().trim().max(300).optional(),
  })
  .strict();
