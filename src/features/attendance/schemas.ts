import { z } from "zod";

export const checkInSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    attemptId: z.string().uuid(),
    idempotencyKey: z.string().trim().min(8).max(120).optional(),
    deviceId: z.string().trim().max(120).optional(),
  })
  .strict();

export const checkOutSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    attendanceId: z.string().uuid(),
  })
  .strict();

export const listAttendanceSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    branchId: z.string().uuid().nullable().optional(),
    memberId: z.string().uuid().optional(),
    onlyOpen: z.boolean().default(false),
    dateFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    dateTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    page: z.number().int().min(1).default(1),
    pageSize: z.number().int().min(1).max(100).default(25),
  })
  .strict();

export const dailyAttendanceReportSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    branchId: z.string().uuid().nullable().optional(),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  })
  .strict();
