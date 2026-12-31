import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { Prisma } from "@/server/db/generated/prisma/client";
import { AppError } from "@/lib/errors";
import { getPrisma } from "@/server/db/client";
import { requireActiveSession, requirePermission } from "@/server/auth/authorization";
import { resolveActiveOrgId } from "@/server/auth/context";
import { getRequestMeta } from "@/server/auth/cookies";
import { logAuditEvent, logSecurityEvent } from "@/server/lib/audit";
import { createLogger } from "@/server/lib/logger";
import { enforceRateLimit, RATE_LIMITS } from "@/server/lib/rate-limit";
import {
  accessDeviceCreateSchema,
  accessDeviceUpdateSchema,
  accessPointCreateSchema,
  accessPointUpdateSchema,
  accessPolicyUpdateSchema,
  issueQrCredentialSchema,
  listAccessAttemptsSchema,
  overrideAccessSchema,
  regenerateQrCredentialByIdSchema,
  revokeQrCredentialByIdSchema,
  rotateDeviceKeySchema,
  validateAccessSchema,
} from "@/features/access/schemas";
import { processAttendanceScan } from "@/server/attendance/attendance-engine";
import {
  createAccessDevice,
  createAccessPoint,
  listAccessDevices,
  listAccessPoints,
  rotateAccessDeviceApiKey,
  updateAccessDevice,
  updateAccessPoint,
} from "@/server/attendance/device-service";
import {
  ATTENDANCE_PERM_GROUPS,
  requireAnyAttendancePermission,
  resolveAttendanceBranchFilter,
} from "@/server/attendance/permissions";
import {
  deleteBranchAccessPolicyOverride,
  getEffectiveAccessPolicy,
  upsertAccessPolicy,
} from "@/server/attendance/policy-service";
import {
  issueMemberQr,
  listMemberQrCredentials,
  regenerateQrCredentialById,
  revokeQrCredentialById,
} from "@/server/attendance/qr-credential-service";
import type { PaginatedResult } from "@/types/api";

const logger = createLogger("access-functions");

/**
 * Centralized QR & manual search access validation backed by `attendance-engine.ts`.
 * Preserves response fields consumed by existing `/access` UI while returning structured
 * `decision`, bilingual EN/AR messages, and signed member photo URL.
 */
export const validateMembershipAccessFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => validateAccessSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    enforceRateLimit(`qr_validate:${session.userId}`, RATE_LIMITS.qrValidate);
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requireAnyAttendancePermission(session, orgId, ATTENDANCE_PERM_GROUPS.scanQr, data.branchId);
    if (data.autoCheckIn) {
      await requireAnyAttendancePermission(session, orgId, ATTENDANCE_PERM_GROUPS.checkIn, data.branchId);
    }

    const meta = getRequestMeta();
    // Accept UUID deviceId as FK; fall back to legacy text label if non-UUID
    const isUuid =
      data.deviceId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(data.deviceId);

    let res: Awaited<ReturnType<typeof processAttendanceScan>>;
    try {
      res = await processAttendanceScan({
        actor: {
          organizationId: orgId,
          actorUserId: session.userId,
          deviceId: isUuid ? (data.deviceId ?? null) : null,
          deviceBoundBranchId: null,
          deviceBoundAccessPointId: null,
          deviceDirection: null,
          requestMeta: meta,
        },
        branchId: data.branchId,
        accessPointId: data.accessPointId ?? null,
        entryMethod: data.entryMethod,
        qrToken: data.qrToken,
        memberId: data.memberId,
        scanMode: data.scanMode,
        autoCheckIn: data.autoCheckIn,
        requestId: data.requestId,
        idempotencyKey: data.idempotencyKey,
        legacyDeviceLabel: !isUuid ? (data.deviceId ?? null) : null,
      });
    } catch (err) {
      if (err instanceof AppError) throw err;
      logger.error("validateMembershipAccessFn failed", {
        organizationId: orgId,
        branchId: data.branchId,
        name: err instanceof Error ? err.name : typeof err,
        error: err instanceof Error ? err.message : String(err),
      });
      throw AppError.internal();
    }

    return {
      result: res.success ? ("allowed" as const) : ("denied" as const),
      decision: res.access.decision,
      actionPerformed: res.actionPerformed,
      attemptId: res.attemptId,
      requestId: res.requestId,
      denialReasonCode: res.access.reason,
      legacyDenialReasonCode: res.access.legacyReason,
      denialReasonMessage: res.access.messageEn,
      denialReasonMessageAr: res.access.messageAr,
      member: res.member,
      subscription: res.membership,
      branch: res.branch,
      openSessionId: res.openSessionId,
      duplicateOpenSession: res.duplicateOpenSession,
      attendanceRecordId: res.attendance?.id ?? null,
      attendance: res.attendance,
      evaluatedAt: res.server_timestamp,
    };
  });

export const overrideAccessAndCheckInFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => overrideAccessSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "membership_access.override", data.branchId);
    const prisma = getPrisma();
    const meta = getRequestMeta();

    const [member, branch] = await Promise.all([
      prisma.members.findFirst({ where: { id: data.memberId, organization_id: orgId } }),
      prisma.branches.findFirst({ where: { id: data.branchId, organization_id: orgId, status: "active" } }),
    ]);
    if (!member) throw AppError.notFound("Member");
    if (!branch) throw AppError.notFound("Active branch");

    const isUuid =
      data.deviceId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(data.deviceId);

    return prisma.$transaction(async (tx) => {
      const lockKey = `${orgId}:${member.id}`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`;

      const openSession = await tx.attendance_records.findFirst({
        where: { organization_id: orgId, member_id: member.id, status: "open", check_out_at: null },
        select: { id: true },
      });
      if (openSession) {
        throw AppError.conflict("Member already has an open attendance session. Check out first.");
      }

      const attempt = await tx.membership_access_attempts.create({
        data: {
          organization_id: orgId,
          branch_id: branch.id,
          member_id: member.id,
          access_point_id: data.accessPointId ?? null,
          access_device_id: isUuid ? (data.deviceId ?? null) : null,
          entry_method: "override",
          action: "check_in",
          access_result: "allowed",
          decision: "ALLOWED",
          override_reason: data.reason,
          device_id: data.deviceId ?? null,
          recorded_by: session.userId,
        },
      });

      const attendance = await tx.attendance_records.create({
        data: {
          organization_id: orgId,
          branch_id: branch.id,
          member_id: member.id,
          access_attempt_id: attempt.id,
          access_point_id: data.accessPointId ?? null,
          access_device_id: isUuid ? (data.deviceId ?? null) : null,
          entry_method: "override",
          status: "open",
          notes: data.reason,
          recorded_by: session.userId,
          device_id: data.deviceId ?? null,
          idempotency_key: data.idempotencyKey ?? null,
        },
      });

      await logSecurityEvent(
        {
          organizationId: orgId,
          branchId: branch.id,
          actorUserId: session.userId,
          eventType: "access_override_used",
          severity: "high",
          metadata: { memberId: member.id, attemptId: attempt.id, reason: data.reason },
          ...meta,
        },
        { db: tx },
      );

      await logAuditEvent(
        {
          organizationId: orgId,
          branchId: branch.id,
          actorUserId: session.userId,
          action: "membership_access.override",
          entityType: "attendance_record",
          entityId: attendance.id,
          ...meta,
        },
        tx,
      );

      return { attemptId: attempt.id, attendanceRecordId: attendance.id };
    });
  });

function resolveAttemptAction(row: {
  action: string | null;
  denial_reason_code: string | null;
  attendance_records: Array<{ id: string }>;
}): "check_in" | "check_out" | "validate_only" | null {
  if (row.action === "check_out") return "check_out";
  if (row.action === "check_in") return "check_in";
  if (row.attendance_records.length > 0) return "check_in";
  if (row.action === "validate_only") return "validate_only";
  if (
    row.denial_reason_code === "NO_OPEN_SESSION" ||
    row.denial_reason_code === "no_open_session"
  ) {
    return "check_out";
  }
  return null;
}

export const listAccessAttemptsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => listAccessAttemptsSchema.parse(input ?? {}))
  .handler(async ({ data }): Promise<PaginatedResult<{
    id: string;
    branchName: string;
    memberName: string | null;
    memberNumber: string | null;
    entryMethod: string;
    action: "check_in" | "check_out" | "validate_only" | null;
    accessResult: string;
    decision: string | null;
    denialReasonCode: string | null;
    denialReasonMessage: string | null;
    denialReasonMessageAr: string | null;
    deviceName: string | null;
    requestId: string | null;
    evaluatedAt: string;
  }>> => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const branchFilter = await resolveAttendanceBranchFilter(
      session,
      orgId,
      data.branchId ?? null,
      [...ATTENDANCE_PERM_GROUPS.viewScanAttempts, "membership_access.validate", "attendance.scan_qr"],
      [...ATTENDANCE_PERM_GROUPS.viewScanAttempts, "membership_access.validate", "attendance.scan_qr"],
    );

    const prisma = getPrisma();
    const where: Prisma.membership_access_attemptsWhereInput = {
      organization_id: orgId,
      ...(branchFilter ? { branch_id: { in: branchFilter } } : {}),
      ...(data.memberId ? { member_id: data.memberId } : {}),
      ...(data.accessDeviceId ? { access_device_id: data.accessDeviceId } : {}),
      ...(data.accessResult ? { access_result: data.accessResult } : {}),
      ...(data.denialReasonCode ? { denial_reason_code: data.denialReasonCode } : {}),
      ...(data.entryMethod ? { entry_method: data.entryMethod } : {}),
      ...(data.dateFrom || data.dateTo
        ? {
            evaluated_at: {
              ...(data.dateFrom ? { gte: new Date(`${data.dateFrom}T00:00:00.000Z`) } : {}),
              ...(data.dateTo ? { lte: new Date(`${data.dateTo}T23:59:59.999Z`) } : {}),
            },
          }
        : {}),
    };

    const [totalItems, rows] = await Promise.all([
      prisma.membership_access_attempts.count({ where }),
      prisma.membership_access_attempts.findMany({
        where,
        include: {
          branches: { select: { name: true } },
          members: { select: { member_number: true, first_name: true, last_name: true } },
          access_devices: { select: { name: true } },
          attendance_records: { select: { id: true }, take: 1 },
        },
        orderBy: { evaluated_at: "desc" },
        skip: (data.page - 1) * data.pageSize,
        take: data.pageSize,
      }),
    ]);

    const totalPages = Math.max(1, Math.ceil(totalItems / data.pageSize));
    return {
      items: rows.map((r) => ({
        id: r.id,
        branchName: r.branches.name,
        memberName: r.members ? `${r.members.first_name} ${r.members.last_name}`.trim() : null,
        memberNumber: r.members?.member_number ?? null,
        entryMethod: r.entry_method,
        action: resolveAttemptAction(r),
        accessResult: r.access_result,
        decision: r.decision,
        denialReasonCode: r.denial_reason_code,
        denialReasonMessage: r.denial_reason_message,
        denialReasonMessageAr: r.denial_reason_message_ar,
        deviceName: r.access_devices?.name ?? r.device_id,
        requestId: r.request_id,
        evaluatedAt: r.evaluated_at.toISOString(),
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

// Access Points ---------------------------------------------------------------
export const listAccessPointsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid().optional(), branchId: z.string().uuid().nullable().optional() }).strict().parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const branchFilter = await resolveAttendanceBranchFilter(
      session,
      orgId,
      data.branchId ?? null,
      ATTENDANCE_PERM_GROUPS.manageDevices,
      [...ATTENDANCE_PERM_GROUPS.manageDevices, ...ATTENDANCE_PERM_GROUPS.scanQr],
    );
    return listAccessPoints(orgId, branchFilter);
  });

export const createAccessPointFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => accessPointCreateSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requireAnyAttendancePermission(session, orgId, ATTENDANCE_PERM_GROUPS.manageDevices, data.branchId);
    return createAccessPoint({
      organizationId: orgId,
      branchId: data.branchId,
      code: data.code,
      name: data.name,
      pointType: data.pointType,
      direction: data.direction,
      status: data.status,
      actorUserId: session.userId,
      requestMeta: getRequestMeta(),
    });
  });

export const updateAccessPointFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => accessPointUpdateSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();
    const existing = await prisma.access_points.findFirst({ where: { id: data.id, organization_id: orgId } });
    if (!existing) throw AppError.notFound("Access point");
    await requireAnyAttendancePermission(session, orgId, ATTENDANCE_PERM_GROUPS.manageDevices, existing.branch_id);
    return updateAccessPoint({
      organizationId: orgId,
      id: data.id,
      name: data.name,
      pointType: data.pointType,
      direction: data.direction,
      status: data.status,
      actorUserId: session.userId,
      requestMeta: getRequestMeta(),
    });
  });

// Access Devices --------------------------------------------------------------
export const listAccessDevicesFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid().optional(), branchId: z.string().uuid().nullable().optional() }).strict().parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const branchFilter = await resolveAttendanceBranchFilter(
      session,
      orgId,
      data.branchId ?? null,
      ATTENDANCE_PERM_GROUPS.manageDevices,
      [...ATTENDANCE_PERM_GROUPS.manageDevices, ...ATTENDANCE_PERM_GROUPS.scanQr],
    );
    return listAccessDevices(orgId, branchFilter);
  });

export const createAccessDeviceFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => accessDeviceCreateSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requireAnyAttendancePermission(session, orgId, ATTENDANCE_PERM_GROUPS.manageDevices, data.branchId);
    return createAccessDevice({
      organizationId: orgId,
      branchId: data.branchId,
      accessPointId: data.accessPointId,
      deviceCode: data.deviceCode,
      name: data.name,
      deviceType: data.deviceType,
      status: data.status,
      generateApiKey: data.generateApiKey,
      actorUserId: session.userId,
      requestMeta: getRequestMeta(),
    });
  });

export const updateAccessDeviceFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => accessDeviceUpdateSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();
    const existing = await prisma.access_devices.findFirst({ where: { id: data.id, organization_id: orgId } });
    if (!existing) throw AppError.notFound("Scanner device");
    await requireAnyAttendancePermission(session, orgId, ATTENDANCE_PERM_GROUPS.manageDevices, existing.branch_id);
    return updateAccessDevice({
      organizationId: orgId,
      id: data.id,
      branchId: data.branchId,
      accessPointId: data.accessPointId,
      name: data.name,
      deviceType: data.deviceType,
      status: data.status,
      actorUserId: session.userId,
      requestMeta: getRequestMeta(),
    });
  });

export const rotateAccessDeviceApiKeyFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => rotateDeviceKeySchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();
    const existing = await prisma.access_devices.findFirst({ where: { id: data.id, organization_id: orgId } });
    if (!existing) throw AppError.notFound("Scanner device");
    await requireAnyAttendancePermission(session, orgId, ATTENDANCE_PERM_GROUPS.manageDevices, existing.branch_id);
    return rotateAccessDeviceApiKey({
      organizationId: orgId,
      id: data.id,
      actorUserId: session.userId,
      requestMeta: getRequestMeta(),
    });
  });

// Access Policies -------------------------------------------------------------
export const getAccessPolicyFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid().optional(), branchId: z.string().uuid().nullable().optional() }).strict().parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requireAnyAttendancePermission(
      session,
      orgId,
      [...ATTENDANCE_PERM_GROUPS.manageSettings, "settings.view", ...ATTENDANCE_PERM_GROUPS.viewScanAttempts, ...ATTENDANCE_PERM_GROUPS.scanQr],
      data.branchId ?? null,
    );
    return getEffectiveAccessPolicy(orgId, data.branchId ?? null);
  });

export const upsertAccessPolicyFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const parsed = accessPolicyUpdateSchema.safeParse(input);
    if (!parsed.success) {
      const { fieldErrors, formErrors } = parsed.error.flatten();
      const firstIssue = parsed.error.issues[0];
      const summary = firstIssue
        ? `${firstIssue.path.join(".") || "Policy"}: ${firstIssue.message}`
        : (formErrors[0] ?? "Invalid access policy settings.");
      throw AppError.validation(summary, fieldErrors);
    }
    return parsed.data;
  })
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requireAnyAttendancePermission(
      session,
      orgId,
      [...ATTENDANCE_PERM_GROUPS.manageSettings, ...ATTENDANCE_PERM_GROUPS.branchCheckinSettingsUpdate],
      data.branchId ?? null,
    );
    return upsertAccessPolicy({
      organizationId: orgId,
      branchId: data.branchId ?? null,
      actorUserId: session.userId,
      attendanceEnabled: data.attendanceEnabled,
      qrCheckinEnabled: data.qrCheckinEnabled,
      allowStaticQr: data.allowStaticQr,
      allowDynamicQr: data.allowDynamicQr,
      dynamicQrTtlSeconds: data.dynamicQrTtlSeconds,
      requireActiveSubscription: data.requireActiveSubscription,
      blockFrozenSubscriptions: data.blockFrozenSubscriptions,
      blockExpiredSubscriptions: data.blockExpiredSubscriptions,
      duplicateEntryPolicy: data.duplicateEntryPolicy,
      duplicateWindowMinutes: data.duplicateWindowMinutes,
      qrTtlMinutes: data.qrTtlMinutes ?? null,
      manualCheckinEnabled: data.manualCheckinEnabled,
      manualCheckoutEnabled: data.manualCheckoutEnabled,
      requireCheckout: data.requireCheckout,
      autoCheckoutEnabled: data.autoCheckoutEnabled,
      autoCheckoutAfterHours: data.autoCheckoutAfterHours,
      enforceDeviceAuth: data.enforceDeviceAuth,
      allowMultipleOpenSessions: data.allowMultipleOpenSessions,
      staleSessionWarningHours: data.staleSessionWarningHours,
      attendanceTimezone: data.attendanceTimezone ?? null,
      failedAttemptAlertThreshold: data.failedAttemptAlertThreshold,
      failedAttemptWindowMinutes: data.failedAttemptWindowMinutes,
      selfCheckinEnabled: data.selfCheckinEnabled,
      selfCheckinVerificationMode: data.selfCheckinVerificationMode,
      selfCheckinChallengeTtlSeconds: data.selfCheckinChallengeTtlSeconds,
      selfCheckinMaxGpsAccuracyM: data.selfCheckinMaxGpsAccuracyM,
      selfCheckinCooldownMinutes: data.selfCheckinCooldownMinutes,
      selfCheckinAllowCheckoutToggle: data.selfCheckinAllowCheckoutToggle,
      selfCheckinPendingExpiryMinutes: data.selfCheckinPendingExpiryMinutes,
      allowedPublicCidrs: data.allowedPublicCidrs,
      requestMeta: getRequestMeta(),
    });
  });

export const deleteBranchAccessPolicyOverrideFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid().optional(), branchId: z.string().uuid() }).strict().parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requireAnyAttendancePermission(session, orgId, ATTENDANCE_PERM_GROUPS.manageSettings, data.branchId);
    return deleteBranchAccessPolicyOverride(orgId, data.branchId, session.userId, getRequestMeta());
  });

// QR Credentials Management ---------------------------------------------------
export const listMemberQrCredentialsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid().optional(), memberId: z.string().uuid() }).strict().parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();
    const member = await prisma.members.findFirst({
      where: { id: data.memberId, organization_id: orgId },
      select: { id: true, registration_branch_id: true },
    });
    if (!member) throw AppError.notFound("Member");
    await requireAnyAttendancePermission(session, orgId, ATTENDANCE_PERM_GROUPS.qrView, member.registration_branch_id ?? null);
    return listMemberQrCredentials(orgId, member.id);
  });

export const issueQrCredentialFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => issueQrCredentialSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    enforceRateLimit(`qr_issue:${session.userId}`, RATE_LIMITS.qrIssue);
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();
    const member = await prisma.members.findFirst({
      where: { id: data.memberId, organization_id: orgId },
      select: { id: true, registration_branch_id: true },
    });
    if (!member) throw AppError.notFound("Member");
    await requireAnyAttendancePermission(
      session,
      orgId,
      ATTENDANCE_PERM_GROUPS.qrGenerate,
      member.registration_branch_id ?? null,
    );
    const policy = await getEffectiveAccessPolicy(orgId, member.registration_branch_id ?? null);
    return issueMemberQr({
      organizationId: orgId,
      memberId: member.id,
      credentialMode: data.credentialMode,
      actorUserId: session.userId,
      ttlSeconds: data.ttlSeconds,
      defaultDynamicTtlSeconds: policy.dynamicQrTtlSeconds,
      expiresAt: data.expiresAt ?? null,
      reason: data.reason,
      requestMeta: getRequestMeta(),
    });
  });

export const revokeQrCredentialByIdFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => revokeQrCredentialByIdSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();
    const existing = await prisma.member_credentials.findFirst({
      where: { id: data.credentialId, organization_id: orgId },
      include: { members: { select: { registration_branch_id: true } } },
    });
    if (!existing) throw AppError.notFound("QR credential");
    await requireAnyAttendancePermission(
      session,
      orgId,
      ATTENDANCE_PERM_GROUPS.qrRevoke,
      existing.members.registration_branch_id ?? null,
    );
    return revokeQrCredentialById({
      organizationId: orgId,
      credentialId: existing.id,
      actorUserId: session.userId,
      reason: data.reason,
      requestMeta: getRequestMeta(),
    });
  });

export const regenerateQrCredentialByIdFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => regenerateQrCredentialByIdSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    enforceRateLimit(`qr_issue:${session.userId}`, RATE_LIMITS.qrIssue);
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();
    const existing = await prisma.member_credentials.findFirst({
      where: { id: data.credentialId, organization_id: orgId },
      include: { members: { select: { registration_branch_id: true } } },
    });
    if (!existing) throw AppError.notFound("QR credential");
    await requireAnyAttendancePermission(
      session,
      orgId,
      ATTENDANCE_PERM_GROUPS.qrRegenerate,
      existing.members.registration_branch_id ?? null,
    );
    return regenerateQrCredentialById({
      organizationId: orgId,
      credentialId: existing.id,
      actorUserId: session.userId,
      ttlSeconds: data.ttlSeconds,
      reason: data.reason,
      requestMeta: getRequestMeta(),
    });
  });
