import { createServerFn } from "@tanstack/react-start";
import type { Prisma } from "@/server/db/generated/prisma/client";
import { AppError } from "@/lib/errors";
import { getPrisma } from "@/server/db/client";
import { requireActiveSession, requirePermission } from "@/server/auth/authorization";
import { resolveActiveOrgId } from "@/server/auth/context";
import { getRequestMeta } from "@/server/auth/cookies";
import { logAuditEvent, logSecurityEvent } from "@/server/lib/audit";
import { enforceRateLimit, RATE_LIMITS } from "@/server/lib/rate-limit";
import { evaluateMembershipAccess } from "@/server/memberships/access-engine";
import { hashQrToken, isLikelyQrToken } from "@/server/memberships/codes";
import { branchDayStartUtc, todayInTimezone, toIsoDateString } from "@/server/memberships/dates";
import {
  listAccessAttemptsSchema,
  overrideAccessSchema,
  validateAccessSchema,
} from "@/features/access/schemas";
import type { PaginatedResult } from "@/types/api";

function getDailyVisitLimit(
  snapshots: Array<{ benefit_code: string; is_enabled: boolean; config_value: unknown }>,
): number {
  const row = snapshots.find((s) => s.benefit_code === "daily_visit_limit" && s.is_enabled);
  if (!row || !row.config_value || typeof row.config_value !== "object") return 0;
  const val = (row.config_value as Record<string, unknown>).value;
  return typeof val === "number" && Number.isFinite(val) ? Math.max(0, Math.floor(val)) : 0;
}

/**
 * Centralized 10-step Access Validation Engine (identical for QR scan and manual search).
 * Forged QR tokens return denied with zero PII and emit `forged_qr_attempt` security event.
 */
export const validateMembershipAccessFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => validateAccessSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    enforceRateLimit(`qr_validate:${session.userId}`, RATE_LIMITS.qrValidate);
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "membership_access.validate", data.branchId);
    if (data.autoCheckIn) {
      await requirePermission(session, orgId, "attendance.check_in", data.branchId);
    }

    const prisma = getPrisma();
    const meta = getRequestMeta();

    const [branch, settings] = await Promise.all([
      prisma.branches.findFirst({
        where: { id: data.branchId, organization_id: orgId },
        select: { id: true, name: true, timezone: true, status: true },
      }),
      prisma.membership_settings.findUnique({ where: { organization_id: orgId } }),
    ]);
    if (!branch) throw AppError.notFound("Branch");

    const branchToday = todayInTimezone(branch.timezone);
    const orgMultiBranchMode = (settings?.multi_branch_access_mode ?? "all_branches") as
      | "all_branches"
      | "home_branch_only"
      | "selected_branches";

    let credentialId: string | null = null;
    let credentialFound = false;
    let credentialStatus: "active" | "revoked" | null = null;
    let memberId: string | null = data.entryMethod === "manual_search" ? (data.memberId ?? null) : null;

    if (data.entryMethod === "qr" && data.qrToken) {
      if (isLikelyQrToken(data.qrToken)) {
        const tokenHash = hashQrToken(data.qrToken);
        const cred = await prisma.member_credentials.findFirst({
          where: { organization_id: orgId, token_hash: tokenHash },
          select: { id: true, member_id: true, status: true },
        });
        if (cred) {
          credentialFound = true;
          credentialId = cred.id;
          credentialStatus = cred.status as "active" | "revoked";
          memberId = cred.member_id;
        }
      }
    }

    const member = memberId
      ? await prisma.members.findFirst({
          where: { id: memberId, organization_id: orgId },
          select: {
            id: true,
            member_number: true,
            first_name: true,
            last_name: true,
            status: true,
            registration_branch_id: true,
          },
        })
      : null;

    // Fetch best candidate subscription (active > frozen > scheduled > pending_payment > expired)
    const allSubs = member
      ? await prisma.membership_subscriptions.findMany({
          where: { organization_id: orgId, member_id: member.id },
          include: {
            membership_plans: { select: { name: true } },
            subscription_benefit_snapshots: true,
            subscription_branch_access: {
              where: { branch_id: branch.id },
              take: 1,
            },
          },
          orderBy: { end_date: "desc" },
          take: 15,
        })
      : [];

    const PRIORITY = ["active", "frozen", "scheduled", "pending_payment", "suspended", "expired", "cancelled"];
    const pickedSub =
      allSubs
        .slice()
        .sort((a, b) => PRIORITY.indexOf(a.status) - PRIORITY.indexOf(b.status))[0] ?? null;

    // Count branch-local today visits for daily visit limit check
    const todayStartUtc = branchDayStartUtc(branch.timezone, branchToday);
    const [todayVisitsCount, openSession] = member
      ? await Promise.all([
          prisma.attendance_records.count({
            where: {
              organization_id: orgId,
              member_id: member.id,
              check_in_at: { gte: todayStartUtc },
            },
          }),
          prisma.attendance_records.findFirst({
            where: { organization_id: orgId, member_id: member.id, check_out_at: null },
            select: { id: true },
          }),
        ])
      : [0, null];

    const planSnap = (pickedSub?.plan_snapshot ?? {}) as {
      branchAvailabilityMode?: "all_branches" | "selected_branches" | "home_branch_only";
      allowedBranchIds?: string[];
    };

    const evaluation = evaluateMembershipAccess({
      branchActive: branch.status === "active",
      branchId: branch.id,
      branchToday,
      entryMethod: data.entryMethod,
      credentialFound,
      credentialStatus,
      member: member
        ? { status: member.status, registrationBranchId: member.registration_branch_id }
        : null,
      subscription: pickedSub
        ? {
            status: pickedSub.status,
            paymentStatus: pickedSub.payment_status,
            startDate: toIsoDateString(pickedSub.start_date),
            endDate: toIsoDateString(pickedSub.end_date),
            branchId: pickedSub.branch_id,
            branchAvailabilityMode: planSnap.branchAvailabilityMode ?? "all_branches",
            allowedAccessBranchIds: Array.isArray(planSnap.allowedBranchIds) ? planSnap.allowedBranchIds : [],
            dailyVisitLimit: getDailyVisitLimit(pickedSub.subscription_benefit_snapshots),
            materializedBranchAccess: pickedSub.subscription_branch_access[0]
              ? {
                  accessType: pickedSub.subscription_branch_access[0].access_type as "allowed" | "denied",
                  validFrom: toIsoDateString(pickedSub.subscription_branch_access[0].valid_from),
                  validUntilExclusive: toIsoDateString(
                    pickedSub.subscription_branch_access[0].valid_until_exclusive,
                  ),
                }
              : null,
          }
        : null,
      orgMultiBranchMode,
      todayVisitsCount,
    });

    const outcome = await prisma.$transaction(async (tx) => {
      const attempt = await tx.membership_access_attempts.create({
        data: {
          organization_id: orgId,
          branch_id: branch.id,
          member_id: member?.id ?? null,
          subscription_id: pickedSub?.id ?? null,
          credential_id: credentialId,
          entry_method: data.entryMethod,
          access_result: evaluation.allowed ? "allowed" : "denied",
          denial_reason_code: evaluation.denialReasonCode,
          denial_reason_message: evaluation.denialReasonMessage,
          device_id: data.deviceId ?? null,
          recorded_by: session.userId,
        },
      });

      if (
        evaluation.denialReasonCode === "invalid_credential" ||
        evaluation.denialReasonCode === "credential_revoked"
      ) {
        await logSecurityEvent(
          {
            organizationId: orgId,
            branchId: branch.id,
            actorUserId: session.userId,
            eventType: "forged_qr_attempt",
            severity: evaluation.denialReasonCode === "invalid_credential" ? "high" : "medium",
            metadata: {
              attemptId: attempt.id,
              reason: evaluation.denialReasonCode,
            },
            ...meta,
          },
          { db: tx },
        );
      }

      let attendanceRecordId: string | null = null;
      let duplicateOpenSession = false;

      if (evaluation.allowed && data.autoCheckIn && member && pickedSub) {
        if (openSession) {
          duplicateOpenSession = true;
        } else {
          const att = await tx.attendance_records.create({
            data: {
              organization_id: orgId,
              branch_id: branch.id,
              member_id: member.id,
              subscription_id: pickedSub.id,
              access_attempt_id: attempt.id,
              entry_method: data.entryMethod,
              recorded_by: session.userId,
              device_id: data.deviceId ?? null,
              idempotency_key: data.idempotencyKey ?? null,
            },
          });
          attendanceRecordId = att.id;
        }
      }

      return { attempt, attendanceRecordId, duplicateOpenSession };
    });

    return {
      result: evaluation.allowed ? ("allowed" as const) : ("denied" as const),
      attemptId: outcome.attempt.id,
      denialReasonCode: evaluation.denialReasonCode,
      denialReasonMessage: evaluation.denialReasonMessage,
      member: member
        ? {
            id: member.id,
            memberNumber: member.member_number,
            fullName: `${member.first_name} ${member.last_name}`.trim() || member.member_number,
            status: member.status,
          }
        : null,
      subscription: pickedSub
        ? {
            id: pickedSub.id,
            subscriptionNumber: pickedSub.subscription_number,
            planName: pickedSub.membership_plans.name,
            startDate: toIsoDateString(pickedSub.start_date),
            endDate: toIsoDateString(pickedSub.end_date),
            status: pickedSub.status,
          }
        : null,
      branch: { id: branch.id, name: branch.name },
      openSessionId: openSession?.id ?? null,
      duplicateOpenSession: outcome.duplicateOpenSession,
      attendanceRecordId: outcome.attendanceRecordId,
      evaluatedAt: outcome.attempt.evaluated_at.toISOString(),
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

    const openSession = await prisma.attendance_records.findFirst({
      where: { organization_id: orgId, member_id: member.id, check_out_at: null },
      select: { id: true },
    });
    if (openSession) throw AppError.conflict("Member already has an open attendance session.");

    return prisma.$transaction(async (tx) => {
      const attempt = await tx.membership_access_attempts.create({
        data: {
          organization_id: orgId,
          branch_id: branch.id,
          member_id: member.id,
          entry_method: "override",
          access_result: "allowed",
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
          entry_method: "override",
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

export const listAccessAttemptsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => listAccessAttemptsSchema.parse(input ?? {}))
  .handler(async ({ data }): Promise<PaginatedResult<{
    id: string;
    branchName: string;
    memberName: string | null;
    memberNumber: string | null;
    entryMethod: string;
    accessResult: string;
    denialReasonCode: string | null;
    denialReasonMessage: string | null;
    evaluatedAt: string;
  }>> => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "membership_access.validate", data.branchId ?? null);

    const prisma = getPrisma();
    const where: Prisma.membership_access_attemptsWhereInput = {
      organization_id: orgId,
      ...(data.branchId ? { branch_id: data.branchId } : {}),
      ...(data.memberId ? { member_id: data.memberId } : {}),
      ...(data.accessResult ? { access_result: data.accessResult } : {}),
    };

    const [totalItems, rows] = await Promise.all([
      prisma.membership_access_attempts.count({ where }),
      prisma.membership_access_attempts.findMany({
        where,
        include: {
          branches: { select: { name: true } },
          members: { select: { member_number: true, first_name: true, last_name: true } },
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
        accessResult: r.access_result,
        denialReasonCode: r.denial_reason_code,
        denialReasonMessage: r.denial_reason_message,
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
