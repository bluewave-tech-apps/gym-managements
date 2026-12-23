import { z } from "zod";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD format");

export const attendanceStatusEnum = z.enum(["open", "completed", "cancelled", "auto_closed"]);
export const scanModeEnum = z.enum(["auto", "check_in", "check_out"]);
export const checkOutMethodEnum = z.enum(["qr", "manual", "auto_close", "correction"]);

export const scanAttendanceSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    branchId: z.string().uuid().optional(),
    accessPointId: z.string().uuid().optional().nullable(),
    deviceId: z.string().uuid().optional().nullable(),
    deviceCode: z.string().trim().max(120).optional().nullable(),
    qrToken: z.string().trim().min(1, "QR token is required").max(512),
    scanMode: scanModeEnum.default("auto"),
    requestId: z.string().trim().min(4).max(120).optional(),
    idempotencyKey: z.string().trim().min(8).max(120).optional(),
  })
  .strict();

export const manualCheckInSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    branchId: z.string().uuid(),
    memberId: z.string().uuid(),
    accessPointId: z.string().uuid().optional().nullable(),
    deviceId: z.string().uuid().optional().nullable(),
    notes: z.string().trim().max(500).optional().nullable(),
    requestId: z.string().trim().min(4).max(120).optional(),
    idempotencyKey: z.string().trim().min(8).max(120).optional(),
  })
  .strict();

export const checkInSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    attemptId: z.string().uuid(),
    idempotencyKey: z.string().trim().min(8).max(120).optional(),
    deviceId: z.string().trim().max(120).optional(),
    notes: z.string().trim().max(500).optional().nullable(),
  })
  .strict();

export const checkOutSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    attendanceId: z.string().uuid().optional(),
    memberId: z.string().uuid().optional(),
    branchId: z.string().uuid().optional(),
    method: checkOutMethodEnum.default("manual"),
    notes: z.string().trim().max(500).optional().nullable(),
  })
  .strict()
  .refine((v) => Boolean(v.attendanceId) || Boolean(v.memberId), {
    message: "Provide either attendanceId or memberId to check out.",
  });

export const cancelAttendanceSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    attendanceId: z.string().uuid(),
    reason: z.string().trim().min(5, "Cancellation reason must be at least 5 characters").max(500),
  })
  .strict();

export const correctAttendanceSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    attendanceId: z.string().uuid(),
    newCheckInAt: z.string().datetime({ offset: true }),
    newCheckOutAt: z.string().datetime({ offset: true }).nullable().optional(),
    reason: z.string().trim().min(5, "Correction reason must be at least 5 characters").max(500),
  })
  .strict()
  .refine(
    (v) => !v.newCheckOutAt || new Date(v.newCheckOutAt).getTime() >= new Date(v.newCheckInAt).getTime(),
    { message: "Check-out timestamp cannot be earlier than check-in timestamp." },
  );

export const listAttendanceSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    branchId: z.string().uuid().nullable().optional(),
    memberId: z.string().uuid().optional(),
    deviceId: z.string().uuid().optional(),
    status: attendanceStatusEnum.optional(),
    entryMethod: z.enum(["qr", "barcode", "rfid", "nfc", "manual_search", "override", "turnstile"]).optional(),
    search: z.string().trim().max(120).optional(),
    onlyOpen: z.boolean().default(false),
    staleOnly: z.boolean().default(false),
    dateFrom: isoDate.optional(),
    dateTo: isoDate.optional(),
    page: z.number().int().min(1).default(1),
    pageSize: z.number().int().min(1).max(100).default(25),
  })
  .strict();

export const listCorrectionsSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    branchId: z.string().uuid().nullable().optional(),
    attendanceId: z.string().uuid().optional(),
    page: z.number().int().min(1).default(1),
    pageSize: z.number().int().min(1).max(100).default(25),
  })
  .strict();

export const dailyAttendanceReportSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    branchId: z.string().uuid().nullable().optional(),
    date: isoDate.optional(),
  })
  .strict();

export const attendanceAnalyticsSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    branchId: z.string().uuid().nullable().optional(),
    dateFrom: isoDate.optional(),
    dateTo: isoDate.optional(),
    inactiveDaysThreshold: z.number().int().min(3).max(365).default(14),
  })
  .strict();

export const exportAttendanceSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    branchId: z.string().uuid().nullable().optional(),
    dateFrom: isoDate.optional(),
    dateTo: isoDate.optional(),
    status: attendanceStatusEnum.optional(),
    format: z.enum(["csv", "xlsx"]).default("csv"),
  })
  .strict();

export const memberAttendanceQuerySchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    memberId: z.string().uuid(),
    page: z.number().int().min(1).default(1),
    pageSize: z.number().int().min(1).max(100).default(25),
  })
  .strict();
