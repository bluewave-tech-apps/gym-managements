import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { Prisma } from "@/server/db/generated/prisma/client";
import { AppError } from "@/lib/errors";
import { getPrisma } from "@/server/db/client";
import { requireActiveSession } from "@/server/auth/authorization";
import { resolveActiveOrgId } from "@/server/auth/context";
import { getRequestMeta } from "@/server/auth/cookies";
import { logAuditEvent } from "@/server/lib/audit";
import { enforceRateLimit, RATE_LIMITS } from "@/server/lib/rate-limit";
import {
  attendanceAnalyticsSchema,
  cancelAttendanceSchema,
  checkInSchema,
  checkOutSchema,
  correctAttendanceSchema,
  dailyAttendanceReportSchema,
  exportAttendanceSchema,
  listAttendanceSchema,
  listCorrectionsSchema,
  manualCheckInSchema,
  memberAttendanceQuerySchema,
} from "@/features/attendance/schemas";
import {
  cancelAttendanceRecord,
  correctAttendanceRecord,
  getMemberAttendanceSummary,
  performCheckOut,
  processAttendanceScan,
} from "@/server/attendance/attendance-engine";
import {
  exportAttendanceData,
  getAttendanceAnalytics,
  getDailyAttendanceSummary,
} from "@/server/attendance/attendance-reporting-service";
import {
  ATTENDANCE_PERM_GROUPS,
  requireAnyAttendancePermission,
  resolveAttendanceBranchFilter,
} from "@/server/attendance/permissions";
import { getEffectiveAccessPolicy } from "@/server/attendance/policy-service";
import { toIsoDateString } from "@/server/memberships/dates";
import type { PaginatedResult } from "@/types/api";

export const checkInFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => checkInSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();
    const meta = getRequestMeta();

    const attempt = await prisma.membership_access_attempts.findFirst({
      where: { id: data.attemptId, organization_id: orgId },
    });
    if (!attempt) throw AppError.notFound("Access evaluation attempt");
    if (attempt.access_result !== "allowed" || !attempt.member_id) {
      throw AppError.validation("Cannot check in from a denied access attempt.");
    }

    await requireAnyAttendancePermission(session, orgId, ATTENDANCE_PERM_GROUPS.checkIn, attempt.branch_id);

    const existingForAttempt = await prisma.attendance_records.findUnique({
      where: { access_attempt_id: attempt.id },
      select: { id: true },
    });
    if (existingForAttempt) return { id: existingForAttempt.id, alreadyCheckedIn: true };

    return prisma.$transaction(async (tx) => {
      const lockKey = `${orgId}:${attempt.member_id}`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`;

      const openSession = await tx.attendance_records.findFirst({
        where: { organization_id: orgId, member_id: attempt.member_id!, status: "open", check_out_at: null },
        select: { id: true },
      });
      if (openSession) {
        throw AppError.conflict("Member already has an open check-in session. Check out first.");
      }

      const record = await tx.attendance_records.create({
        data: {
          organization_id: orgId,
          branch_id: attempt.branch_id,
          member_id: attempt.member_id!,
          subscription_id: attempt.subscription_id,
          access_attempt_id: attempt.id,
          access_point_id: attempt.access_point_id,
          access_device_id: attempt.access_device_id,
          entry_method: attempt.entry_method,
          status: "open",
          notes: data.notes ?? null,
          recorded_by: session.userId,
          device_id: data.deviceId ?? attempt.device_id,
          idempotency_key: data.idempotencyKey ?? null,
        },
      });
      await logAuditEvent(
        {
          organizationId: orgId,
          branchId: attempt.branch_id,
          actorUserId: session.userId,
          action: "attendance.check_in",
          entityType: "attendance_record",
          entityId: record.id,
          ...meta,
        },
        tx,
      );
      return { id: record.id, alreadyCheckedIn: false };
    });
  });

export const manualCheckInFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => manualCheckInSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requireAnyAttendancePermission(session, orgId, ATTENDANCE_PERM_GROUPS.manualCheckIn, data.branchId);

    const policy = await getEffectiveAccessPolicy(orgId, data.branchId);
    if (!policy.manualCheckinEnabled) {
      throw AppError.forbidden("Manual check-in is disabled by attendance policy.");
    }

    return processAttendanceScan({
      actor: {
        organizationId: orgId,
        actorUserId: session.userId,
        deviceId: data.deviceId ?? null,
        deviceBoundBranchId: null,
        deviceBoundAccessPointId: null,
        deviceDirection: null,
        requestMeta: getRequestMeta(),
      },
      branchId: data.branchId,
      accessPointId: data.accessPointId ?? null,
      entryMethod: "manual_search",
      memberId: data.memberId,
      scanMode: "check_in",
      autoCheckIn: true,
      requestId: data.requestId,
      idempotencyKey: data.idempotencyKey,
      notes: data.notes ?? null,
    });
  });

export const checkOutFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => checkOutSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();

    let targetBranchId = data.branchId ?? null;
    if (data.attendanceId) {
      const record = await prisma.attendance_records.findFirst({
        where: { id: data.attendanceId, organization_id: orgId },
        select: { branch_id: true },
      });
      if (!record) throw AppError.notFound("Attendance record");
      targetBranchId = record.branch_id;
    }

    const perms =
      data.method === "manual" ? ATTENDANCE_PERM_GROUPS.manualCheckOut : ATTENDANCE_PERM_GROUPS.checkOut;
    await requireAnyAttendancePermission(session, orgId, perms, targetBranchId);

    if (data.method === "manual") {
      const policy = await getEffectiveAccessPolicy(orgId, targetBranchId);
      if (!policy.manualCheckoutEnabled) {
        throw AppError.forbidden("Manual check-out is disabled by attendance policy.");
      }
    }

    return performCheckOut({
      organizationId: orgId,
      actorUserId: session.userId,
      attendanceId: data.attendanceId,
      memberId: data.memberId,
      branchId: targetBranchId,
      method: data.method,
      notes: data.notes,
      requestMeta: getRequestMeta(),
    });
  });

export const cancelAttendanceFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => cancelAttendanceSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();
    const record = await prisma.attendance_records.findFirst({
      where: { id: data.attendanceId, organization_id: orgId },
      select: { branch_id: true },
    });
    if (!record) throw AppError.notFound("Attendance record");
    await requireAnyAttendancePermission(session, orgId, ATTENDANCE_PERM_GROUPS.cancel, record.branch_id);

    return cancelAttendanceRecord({
      organizationId: orgId,
      attendanceId: data.attendanceId,
      reason: data.reason,
      actorUserId: session.userId,
      requestMeta: getRequestMeta(),
    });
  });

export const correctAttendanceFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => correctAttendanceSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();
    const record = await prisma.attendance_records.findFirst({
      where: { id: data.attendanceId, organization_id: orgId },
      select: { branch_id: true },
    });
    if (!record) throw AppError.notFound("Attendance record");
    await requireAnyAttendancePermission(session, orgId, ATTENDANCE_PERM_GROUPS.edit, record.branch_id);

    return correctAttendanceRecord({
      organizationId: orgId,
      attendanceId: data.attendanceId,
      newCheckInAt: data.newCheckInAt,
      newCheckOutAt: data.newCheckOutAt ?? null,
      reason: data.reason,
      actorUserId: session.userId,
      requestMeta: getRequestMeta(),
    });
  });

export const listAttendanceFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => listAttendanceSchema.parse(input ?? {}))
  .handler(async ({ data }): Promise<PaginatedResult<{
    id: string;
    branchId: string;
    branchName: string;
    memberId: string;
    memberNumber: string;
    memberName: string;
    status: string;
    attendanceDate: string;
    entryMethod: string;
    checkOutMethod: string | null;
    checkInAt: string;
    checkOutAt: string | null;
    durationMinutes: number | null;
    deviceName: string | null;
    recordedByName: string | null;
    notes: string | null;
    isStale: boolean;
  }>> => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const branchFilter = await resolveAttendanceBranchFilter(session, orgId, data.branchId ?? null);
    const policy = await getEffectiveAccessPolicy(orgId, branchFilter?.length === 1 ? branchFilter[0] : null);
    const staleCutoffMs = Date.now() - policy.staleSessionWarningHours * 3_600_000;

    const prisma = getPrisma();
    const q = data.search?.trim();
    const where: Prisma.attendance_recordsWhereInput = {
      organization_id: orgId,
      ...(branchFilter ? { branch_id: { in: branchFilter } } : {}),
      ...(data.memberId ? { member_id: data.memberId } : {}),
      ...(data.deviceId ? { access_device_id: data.deviceId } : {}),
      ...(data.status ? { status: data.status } : {}),
      ...(data.entryMethod ? { entry_method: data.entryMethod } : {}),
      ...(data.onlyOpen || data.staleOnly ? { status: "open", check_out_at: null } : {}),
      ...(data.staleOnly ? { check_in_at: { lte: new Date(staleCutoffMs) } } : {}),
      ...(data.dateFrom || data.dateTo
        ? {
            attendance_date: {
              ...(data.dateFrom ? { gte: new Date(`${data.dateFrom}T00:00:00.000Z`) } : {}),
              ...(data.dateTo ? { lte: new Date(`${data.dateTo}T00:00:00.000Z`) } : {}),
            },
          }
        : {}),
      ...(q
        ? {
            members: {
              OR: [
                { member_number: { contains: q, mode: "insensitive" } },
                { first_name: { contains: q, mode: "insensitive" } },
                { last_name: { contains: q, mode: "insensitive" } },
              ],
            },
          }
        : {}),
    };

    const [totalItems, rows] = await Promise.all([
      prisma.attendance_records.count({ where }),
      prisma.attendance_records.findMany({
        where,
        include: {
          branches: { select: { name: true } },
          members: { select: { id: true, member_number: true, first_name: true, last_name: true } },
          access_devices: { select: { name: true } },
          app_users_attendance_records_recorded_byToapp_users: { select: { full_name: true } },
        },
        orderBy: { check_in_at: "desc" },
        skip: (data.page - 1) * data.pageSize,
        take: data.pageSize,
      }),
    ]);

    const totalPages = Math.max(1, Math.ceil(totalItems / data.pageSize));
    return {
      items: rows.map((r) => ({
        id: r.id,
        branchId: r.branch_id,
        branchName: r.branches.name,
        memberId: r.member_id,
        memberNumber: r.members.member_number,
        memberName: `${r.members.first_name} ${r.members.last_name}`.trim() || r.members.member_number,
        status: r.status,
        attendanceDate: toIsoDateString(r.attendance_date),
        entryMethod: r.entry_method,
        checkOutMethod: r.check_out_method,
        checkInAt: r.check_in_at.toISOString(),
        checkOutAt: r.check_out_at?.toISOString() ?? null,
        durationMinutes: r.check_out_at
          ? Math.max(0, Math.round((r.check_out_at.getTime() - r.check_in_at.getTime()) / 60_000))
          : null,
        deviceName: r.access_devices?.name ?? r.device_id,
        recordedByName: r.app_users_attendance_records_recorded_byToapp_users?.full_name ?? null,
        notes: r.notes,
        isStale: r.status === "open" && r.check_out_at === null && r.check_in_at.getTime() <= staleCutoffMs,
      })),
      pagination: {
        page: data.page,
        pageSize: data.pageSize,
        totalItems,
        totalPages,
        hasNextPage: data.page < totalPages,
        hasPreviousPage: data.page > 1,
      },
    };
  });

export const getAttendanceDetailFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid().optional(), id: z.string().uuid() }).strict().parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();
    const row = await prisma.attendance_records.findFirst({
      where: { id: data.id, organization_id: orgId },
      include: {
        branches: { select: { name: true, timezone: true } },
        members: { select: { id: true, member_number: true, first_name: true, last_name: true, status: true } },
        access_devices: { select: { id: true, name: true, device_code: true } },
        access_points: { select: { id: true, name: true, direction: true } },
        attendance_corrections: {
          include: { app_users: { select: { full_name: true } } },
          orderBy: { created_at: "desc" },
        },
        app_users_attendance_records_recorded_byToapp_users: { select: { full_name: true } },
        app_users_attendance_records_checked_out_byToapp_users: { select: { full_name: true } },
        app_users_attendance_records_cancelled_byToapp_users: { select: { full_name: true } },
      },
    });
    if (!row) throw AppError.notFound("Attendance record");
    await requireAnyAttendancePermission(session, orgId, ATTENDANCE_PERM_GROUPS.view, row.branch_id);

    return {
      id: row.id,
      branchId: row.branch_id,
      branchName: row.branches.name,
      branchTimezone: row.branches.timezone,
      memberId: row.member_id,
      memberNumber: row.members.member_number,
      memberName: `${row.members.first_name} ${row.members.last_name}`.trim() || row.members.member_number,
      status: row.status,
      attendanceDate: toIsoDateString(row.attendance_date),
      entryMethod: row.entry_method,
      checkOutMethod: row.check_out_method,
      checkInAt: row.check_in_at.toISOString(),
      checkOutAt: row.check_out_at?.toISOString() ?? null,
      notes: row.notes,
      deviceName: row.access_devices?.name ?? row.device_id,
      accessPointName: row.access_points?.name ?? null,
      recordedByName: row.app_users_attendance_records_recorded_byToapp_users?.full_name ?? null,
      checkedOutByName: row.app_users_attendance_records_checked_out_byToapp_users?.full_name ?? null,
      cancelledAt: row.cancelled_at?.toISOString() ?? null,
      cancelledByName: row.app_users_attendance_records_cancelled_byToapp_users?.full_name ?? null,
      cancellationReason: row.cancellation_reason,
      autoClosedReason: row.auto_closed_reason,
      corrections: row.attendance_corrections.map((c) => ({
        id: c.id,
        previousCheckInAt: c.previous_check_in_at.toISOString(),
        previousCheckOutAt: c.previous_check_out_at?.toISOString() ?? null,
        newCheckInAt: c.new_check_in_at.toISOString(),
        newCheckOutAt: c.new_check_out_at?.toISOString() ?? null,
        reason: c.reason,
        correctedByName: c.app_users.full_name,
        createdAt: c.created_at.toISOString(),
      })),
    };
  });

export const listAttendanceCorrectionsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => listCorrectionsSchema.parse(input ?? {}))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const branchFilter = await resolveAttendanceBranchFilter(
      session,
      orgId,
      data.branchId ?? null,
      [...ATTENDANCE_PERM_GROUPS.edit, "audit.view"],
      [...ATTENDANCE_PERM_GROUPS.edit, "audit.view"],
    );

    const prisma = getPrisma();
    const where: Prisma.attendance_correctionsWhereInput = {
      organization_id: orgId,
      ...(branchFilter ? { branch_id: { in: branchFilter } } : {}),
      ...(data.attendanceId ? { attendance_record_id: data.attendanceId } : {}),
    };

    const [totalItems, rows] = await Promise.all([
      prisma.attendance_corrections.count({ where }),
      prisma.attendance_corrections.findMany({
        where,
        include: {
          branches: { select: { name: true } },
          app_users: { select: { full_name: true } },
          attendance_records: {
            select: {
              members: { select: { member_number: true, first_name: true, last_name: true } },
            },
          },
        },
        orderBy: { created_at: "desc" },
        skip: (data.page - 1) * data.pageSize,
        take: data.pageSize,
      }),
    ]);

    const totalPages = Math.max(1, Math.ceil(totalItems / data.pageSize));
    return {
      items: rows.map((c) => ({
        id: c.id,
        attendanceRecordId: c.attendance_record_id,
        branchName: c.branches.name,
        memberName:
          `${c.attendance_records.members.first_name} ${c.attendance_records.members.last_name}`.trim() ||
          c.attendance_records.members.member_number,
        memberNumber: c.attendance_records.members.member_number,
        previousCheckInAt: c.previous_check_in_at.toISOString(),
        previousCheckOutAt: c.previous_check_out_at?.toISOString() ?? null,
        newCheckInAt: c.new_check_in_at.toISOString(),
        newCheckOutAt: c.new_check_out_at?.toISOString() ?? null,
        reason: c.reason,
        correctedByName: c.app_users.full_name,
        createdAt: c.created_at.toISOString(),
      })),
      pagination: {
        page: data.page,
        pageSize: data.pageSize,
        totalItems,
        totalPages,
        hasNextPage: data.page < totalPages,
        hasPreviousPage: data.page > 1,
      },
    };
  });

export const getDailyAttendanceReportFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => dailyAttendanceReportSchema.parse(input ?? {}))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const branchFilter = await resolveAttendanceBranchFilter(
      session,
      orgId,
      data.branchId ?? null,
      ATTENDANCE_PERM_GROUPS.reports,
      ATTENDANCE_PERM_GROUPS.reports,
    );
    return getDailyAttendanceSummary(orgId, branchFilter, data.date);
  });

export const getAttendanceAnalyticsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => attendanceAnalyticsSchema.parse(input ?? {}))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const branchFilter = await resolveAttendanceBranchFilter(
      session,
      orgId,
      data.branchId ?? null,
      ATTENDANCE_PERM_GROUPS.reports,
      ATTENDANCE_PERM_GROUPS.reports,
    );
    return getAttendanceAnalytics(orgId, branchFilter, {
      dateFrom: data.dateFrom,
      dateTo: data.dateTo,
      inactiveDaysThreshold: data.inactiveDaysThreshold,
    });
  });

export const exportAttendanceFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => exportAttendanceSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    enforceRateLimit(`attendance_export:${session.userId}`, RATE_LIMITS.attendanceExport);
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const branchFilter = await resolveAttendanceBranchFilter(
      session,
      orgId,
      data.branchId ?? null,
      ATTENDANCE_PERM_GROUPS.export,
      ATTENDANCE_PERM_GROUPS.export,
    );
    const result = await exportAttendanceData(orgId, branchFilter, {
      dateFrom: data.dateFrom,
      dateTo: data.dateTo,
      status: data.status,
      format: data.format,
    });

    await logAuditEvent({
      organizationId: orgId,
      branchId: branchFilter?.length === 1 ? branchFilter[0] : null,
      actorUserId: session.userId,
      action: "attendance.exported",
      entityType: "attendance_record",
      ...getRequestMeta(),
    });
    return result;
  });

export const getMemberAttendanceSummaryFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => memberAttendanceQuerySchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();
    const member = await prisma.members.findFirst({
      where: { id: data.memberId, organization_id: orgId },
      select: { id: true, registration_branch_id: true },
    });
    if (!member) throw AppError.notFound("Member");
    await requireAnyAttendancePermission(session, orgId, ATTENDANCE_PERM_GROUPS.view, member.registration_branch_id ?? null);
    return getMemberAttendanceSummary(orgId, member.id, data.page, data.pageSize);
  });
