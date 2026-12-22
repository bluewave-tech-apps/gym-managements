import { createServerFn } from "@tanstack/react-start";
import type { Prisma } from "@/server/db/generated/prisma/client";
import { AppError } from "@/lib/errors";
import { getPrisma } from "@/server/db/client";
import { requireActiveSession, requirePermission } from "@/server/auth/authorization";
import { resolveActiveOrgId } from "@/server/auth/context";
import { getRequestMeta } from "@/server/auth/cookies";
import { logAuditEvent } from "@/server/lib/audit";
import {
  checkInSchema,
  checkOutSchema,
  dailyAttendanceReportSchema,
  listAttendanceSchema,
} from "@/features/attendance/schemas";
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

    await requirePermission(session, orgId, "attendance.check_in", attempt.branch_id);

    const existingForAttempt = await prisma.attendance_records.findUnique({
      where: { access_attempt_id: attempt.id },
      select: { id: true },
    });
    if (existingForAttempt) return { id: existingForAttempt.id, alreadyCheckedIn: true };

    const openSession = await prisma.attendance_records.findFirst({
      where: { organization_id: orgId, member_id: attempt.member_id, check_out_at: null },
      select: { id: true },
    });
    if (openSession) {
      throw AppError.conflict("Member already has an open check-in session. Check out first.");
    }

    return prisma.$transaction(async (tx) => {
      const record = await tx.attendance_records.create({
        data: {
          organization_id: orgId,
          branch_id: attempt.branch_id,
          member_id: attempt.member_id!,
          subscription_id: attempt.subscription_id,
          access_attempt_id: attempt.id,
          entry_method: attempt.entry_method,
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

export const checkOutFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => checkOutSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();
    const meta = getRequestMeta();

    const record = await prisma.attendance_records.findFirst({
      where: { id: data.attendanceId, organization_id: orgId },
    });
    if (!record) throw AppError.notFound("Attendance record");

    await requirePermission(session, orgId, "attendance.check_out", record.branch_id);

    if (record.check_out_at) {
      return { id: record.id, checkOutAt: record.check_out_at.toISOString(), alreadyCheckedOut: true };
    }

    return prisma.$transaction(async (tx) => {
      const updated = await tx.attendance_records.update({
        where: { id: record.id },
        data: { check_out_at: new Date(), checked_out_by: session.userId },
      });
      await logAuditEvent(
        {
          organizationId: orgId,
          branchId: record.branch_id,
          actorUserId: session.userId,
          action: "attendance.check_out",
          entityType: "attendance_record",
          entityId: updated.id,
          ...meta,
        },
        tx,
      );
      return { id: updated.id, checkOutAt: updated.check_out_at!.toISOString(), alreadyCheckedOut: false };
    });
  });

export const listAttendanceFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => listAttendanceSchema.parse(input ?? {}))
  .handler(async ({ data }): Promise<PaginatedResult<{
    id: string;
    branchName: string;
    memberId: string;
    memberNumber: string;
    memberName: string;
    entryMethod: string;
    checkInAt: string;
    checkOutAt: string | null;
  }>> => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "attendance.view", data.branchId ?? null);

    const prisma = getPrisma();
    const where: Prisma.attendance_recordsWhereInput = {
      organization_id: orgId,
      ...(data.branchId ? { branch_id: data.branchId } : {}),
      ...(data.memberId ? { member_id: data.memberId } : {}),
      ...(data.onlyOpen ? { check_out_at: null } : {}),
      ...(data.dateFrom || data.dateTo
        ? {
            check_in_at: {
              ...(data.dateFrom ? { gte: new Date(`${data.dateFrom}T00:00:00.000Z`) } : {}),
              ...(data.dateTo ? { lte: new Date(`${data.dateTo}T23:59:59.999Z`) } : {}),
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
        branchName: r.branches.name,
        memberId: r.member_id,
        memberNumber: r.members.member_number,
        memberName: `${r.members.first_name} ${r.members.last_name}`.trim() || r.members.member_number,
        entryMethod: r.entry_method,
        checkInAt: r.check_in_at.toISOString(),
        checkOutAt: r.check_out_at?.toISOString() ?? null,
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
    await requirePermission(session, orgId, "attendance.reports", data.branchId ?? null);

    const prisma = getPrisma();
    const targetDate = data.date ?? new Date().toISOString().slice(0, 10);
    const start = new Date(`${targetDate}T00:00:00.000Z`);
    const end = new Date(`${targetDate}T23:59:59.999Z`);

    const whereBase: Prisma.attendance_recordsWhereInput = {
      organization_id: orgId,
      ...(data.branchId ? { branch_id: data.branchId } : {}),
    };

    const [totalCheckIns, openNow, qrCheckIns, manualCheckIns, overrideCheckIns, deniedAttempts] =
      await Promise.all([
        prisma.attendance_records.count({
          where: { ...whereBase, check_in_at: { gte: start, lte: end } },
        }),
        prisma.attendance_records.count({
          where: { ...whereBase, check_out_at: null },
        }),
        prisma.attendance_records.count({
          where: { ...whereBase, entry_method: "qr", check_in_at: { gte: start, lte: end } },
        }),
        prisma.attendance_records.count({
          where: { ...whereBase, entry_method: "manual_search", check_in_at: { gte: start, lte: end } },
        }),
        prisma.attendance_records.count({
          where: { ...whereBase, entry_method: "override", check_in_at: { gte: start, lte: end } },
        }),
        prisma.membership_access_attempts.count({
          where: {
            organization_id: orgId,
            ...(data.branchId ? { branch_id: data.branchId } : {}),
            access_result: "denied",
            evaluated_at: { gte: start, lte: end },
          },
        }),
      ]);

    return {
      date: targetDate,
      totalCheckIns,
      openNow,
      qrCheckIns,
      manualCheckIns,
      overrideCheckIns,
      deniedAttempts,
    };
  });
