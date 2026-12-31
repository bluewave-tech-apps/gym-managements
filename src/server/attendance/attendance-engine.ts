import { randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "@/server/db/generated/prisma/client";
import { AppError } from "@/lib/errors";
import { getPrisma } from "@/server/db/client";
import { logAuditEvent, logSecurityEvent } from "@/server/lib/audit";
import { createLogger } from "@/server/lib/logger";
import { evaluateAutoCheckoutGuard, evaluateMembershipAccess } from "@/server/memberships/access-engine";
import { branchDayStartUtc, isoDateToUtcDate, todayInTimezone, toIsoDateString } from "@/server/memberships/dates";
import { createPrivateSignedUrl, MEMBER_AVATAR_BUCKET } from "@/server/supabase/storage";
import {
  type AccessDecision,
  DENIAL_REASON_CATALOG,
} from "@/features/attendance/denial-reasons";
import type { NotificationChannel, NotificationStatus } from "@/features/notifications/schemas";
import { getEffectiveAccessPolicy } from "./policy-service";
import { consumeDynamicQrJti, resolveQrCredential } from "./qr-credential-service";
import { publishAttendanceEvent } from "./realtime-service";

const logger = createLogger("attendance-engine");

export interface ScanActorContext {
  organizationId: string;
  actorUserId: string | null;
  deviceId: string | null;
  deviceBoundBranchId: string | null;
  deviceBoundAccessPointId: string | null;
  deviceDirection: "entry" | "exit" | "bidirectional" | null;
  requestMeta?: { ipAddress?: string | null; userAgent?: string | null; requestId?: string | null };
}

export interface ScanResponseDto {
  success: boolean;
  attemptId: string;
  requestId: string;
  actionPerformed: "check_in" | "check_out" | "validate_only" | "none";
  access: {
    decision: AccessDecision;
    reason: string | null;
    legacyReason: string | null;
    messageEn: string | null;
    messageAr: string | null;
  };
  attendance: {
    id: string;
    status: string;
    attendanceDate: string;
    checkInAt: string;
    checkOutAt: string | null;
    entryMethod: string;
    checkOutMethod: string | null;
  } | null;
  member: {
    id: string;
    memberNumber: string;
    fullName: string;
    status: string;
    photoUrl: string | null;
    homeBranchName: string | null;
  } | null;
  membership: {
    id: string;
    subscriptionNumber: string;
    planName: string;
    status: string;
    startDate: string;
    endDate: string;
  } | null;
  branch: { id: string; name: string; timezone: string };
  duplicateOpenSession: boolean;
  openSessionId: string | null;
  server_timestamp: string;
}

function getDailyVisitLimit(
  snapshots: Array<{ benefit_code: string; is_enabled: boolean; config_value: unknown }>,
): number {
  const row = snapshots.find((s) => s.benefit_code === "daily_visit_limit" && s.is_enabled);
  if (!row || !row.config_value || typeof row.config_value !== "object") return 0;
  const val = (row.config_value as Record<string, unknown>).value;
  return typeof val === "number" && Number.isFinite(val) ? Math.max(0, Math.floor(val)) : 0;
}

function extractAllowedHours(planSnapshot: unknown): { start: string | null; end: string | null } {
  if (!planSnapshot || typeof planSnapshot !== "object") return { start: null, end: null };
  const s = planSnapshot as Record<string, unknown>;
  const start = typeof s.allowedHoursStart === "string" ? s.allowedHoursStart : null;
  const end = typeof s.allowedHoursEnd === "string" ? s.allowedHoursEnd : null;
  return { start, end };
}

function localTimeHHMM(timezone: string, now: Date): string {
  const tz = timezone && timezone.trim().length > 0 ? timezone : "UTC";
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: tz,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(now);
  const hh = parts.find((p) => p.type === "hour")?.value ?? "00";
  const mm = parts.find((p) => p.type === "minute")?.value ?? "00";
  return `${hh === "24" ? "00" : hh}:${mm}`;
}

type RepeatedDenialDb =
  | Pick<PrismaClient, "membership_access_attempts" | "notifications">
  | Pick<Prisma.TransactionClient, "membership_access_attempts" | "notifications">;

export async function maybeTriggerRepeatedDenialAlert(
  db: RepeatedDenialDb,
  params: {
    orgId: string;
    branchId: string;
    branchName: string;
    memberId: string | null;
    attemptId: string;
    threshold: number;
    windowMinutes: number;
  },
): Promise<boolean> {
  if (params.threshold < 2) return false;
  const windowStart = new Date(Date.now() - params.windowMinutes * 60_000);
  const count = await db.membership_access_attempts.count({
    where: {
      organization_id: params.orgId,
      branch_id: params.branchId,
      access_result: "denied",
      evaluated_at: { gte: windowStart },
      ...(params.memberId ? { member_id: params.memberId } : {}),
    },
  });
  if (count < params.threshold) return false;

  const bucket = Math.floor(Date.now() / (params.windowMinutes * 60_000));
  const dedupeKey = `access.repeated_denial:${params.orgId}:${params.branchId}:${params.memberId ?? "anon"}:${bucket}`;
  const channel: NotificationChannel = "in_app";
  const initialStatus: NotificationStatus = "queued";

  await db.notifications.upsert({
    where: { organization_id_dedupe_key: { organization_id: params.orgId, dedupe_key: dedupeKey } },
    create: {
      organization_id: params.orgId,
      branch_id: params.branchId,
      definition_code: "access.repeated_denial",
      member_id: params.memberId,
      entity_type: "membership_access_attempt",
      entity_id: params.attemptId,
      channel,
      dedupe_key: dedupeKey,
      status: initialStatus,
      payload: {
        count,
        branch_name: params.branchName,
        window_minutes: params.windowMinutes,
      },
    },
    update: {},
  });
  return true;
}

/**
 * Authoritative transactional QR / Manual scan & check-in/out workflow.
 * - Serializes concurrent scans per member with `pg_advisory_xact_lock`.
 * - Enforces idempotency via `idempotencyKey`.
 * - Replays dynamic QR JTIs atomically via `qr_token_redemptions`.
 * - Logs every attempt (allowed & denied) to immutable `membership_access_attempts`.
 * - Creates attendance records atomically with the access decision.
 */
export async function processAttendanceScan(params: {
  actor: ScanActorContext;
  branchId: string;
  accessPointId?: string | null;
  entryMethod: "qr" | "manual_search";
  qrToken?: string;
  memberId?: string;
  scanMode: "auto" | "check_in" | "check_out";
  autoCheckIn: boolean;
  requestId?: string;
  idempotencyKey?: string;
  notes?: string | null;
  legacyDeviceLabel?: string | null;
}): Promise<ScanResponseDto> {
  const prisma = getPrisma();
  const orgId = params.actor.organizationId;
  const now = new Date();
  const reqId = params.requestId ?? params.actor.requestMeta?.requestId ?? randomUUID();

  // Never trust a tampered branchId for a bound hardware scanner device
  if (params.actor.deviceBoundBranchId && params.branchId !== params.actor.deviceBoundBranchId) {
    throw AppError.forbidden("Scanner device is not authorized for this branch.");
  }

  const branch = await prisma.branches.findFirst({
    where: { id: params.branchId, organization_id: orgId },
    select: { id: true, name: true, timezone: true, status: true },
  });
  if (!branch) throw AppError.notFound("Branch");

  // Load effective policy + optional access point direction
  const effectiveAccessPointId = params.accessPointId ?? params.actor.deviceBoundAccessPointId ?? null;
  const [policy, accessPoint] = await Promise.all([
    getEffectiveAccessPolicy(orgId, branch.id, prisma),
    effectiveAccessPointId
      ? prisma.access_points.findFirst({
          where: { id: effectiveAccessPointId, organization_id: orgId, branch_id: branch.id },
          select: { id: true, direction: true, status: true },
        })
      : Promise.resolve(null),
  ]);

  if (policy.enforceDeviceAuth && !params.actor.deviceId) {
    const meta = DENIAL_REASON_CATALOG.DEVICE_NOT_AUTHORIZED;
    throw AppError.forbidden(meta.messageEn);
  }

  const effectiveTz = policy.attendanceTimezone || branch.timezone || "UTC";
  const branchToday = todayInTimezone(effectiveTz, now);
  const currentHHMM = localTimeHHMM(effectiveTz, now);
  const todayStartUtc = branchDayStartUtc(effectiveTz, branchToday);
  const effectiveDirection =
    (accessPoint?.direction as "entry" | "exit" | "bidirectional" | undefined) ??
    params.actor.deviceDirection ??
    "bidirectional";

  // Idempotency shortcut: return existing attempt + attendance without re-processing
  if (params.idempotencyKey) {
    const prevAttempt = await prisma.membership_access_attempts.findFirst({
      where: { organization_id: orgId, idempotency_key: params.idempotencyKey },
      include: {
        attendance_records: { take: 1 },
        members: {
          select: {
            id: true,
            member_number: true,
            first_name: true,
            last_name: true,
            status: true,
            profile_image_path: true,
          },
        },
        membership_subscriptions: {
          select: {
            id: true,
            subscription_number: true,
            status: true,
            start_date: true,
            end_date: true,
            membership_plans: { select: { name: true } },
          },
        },
      },
    });
    if (prevAttempt) {
      const att = prevAttempt.attendance_records[0] ?? null;
      const photoUrl = prevAttempt.members?.profile_image_path
        ? await createPrivateSignedUrl(MEMBER_AVATAR_BUCKET, prevAttempt.members.profile_image_path, 300)
        : null;
      const inferredAction: "check_in" | "check_out" | "validate_only" | "none" =
        prevAttempt.access_result !== "allowed"
          ? "none"
          : prevAttempt.action === "check_out"
            ? "check_out"
            : prevAttempt.action === "check_in" || att
              ? "check_in"
              : prevAttempt.action === "validate_only"
                ? "validate_only"
                : "none";
      return {
        success: prevAttempt.access_result === "allowed",
        attemptId: prevAttempt.id,
        requestId: prevAttempt.request_id ?? reqId,
        actionPerformed: inferredAction,
        access: {
          decision: (prevAttempt.decision as AccessDecision) ?? (prevAttempt.access_result === "allowed" ? "ALLOWED" : "DENIED"),
          reason: prevAttempt.denial_reason_code,
          legacyReason: prevAttempt.denial_reason_code,
          messageEn: prevAttempt.denial_reason_message,
          messageAr: prevAttempt.denial_reason_message_ar,
        },
        attendance: att
          ? {
              id: att.id,
              status: att.status,
              attendanceDate: toIsoDateString(att.attendance_date),
              checkInAt: att.check_in_at.toISOString(),
              checkOutAt: att.check_out_at?.toISOString() ?? null,
              entryMethod: att.entry_method,
              checkOutMethod: att.check_out_method,
            }
          : null,
        member: prevAttempt.members
          ? {
              id: prevAttempt.members.id,
              memberNumber: prevAttempt.members.member_number,
              fullName:
                `${prevAttempt.members.first_name} ${prevAttempt.members.last_name}`.trim() ||
                prevAttempt.members.member_number,
              status: prevAttempt.members.status,
              photoUrl,
              homeBranchName: null,
            }
          : null,
        membership: prevAttempt.membership_subscriptions
          ? {
              id: prevAttempt.membership_subscriptions.id,
              subscriptionNumber: prevAttempt.membership_subscriptions.subscription_number,
              planName: prevAttempt.membership_subscriptions.membership_plans.name,
              status: prevAttempt.membership_subscriptions.status,
              startDate: toIsoDateString(prevAttempt.membership_subscriptions.start_date),
              endDate: toIsoDateString(prevAttempt.membership_subscriptions.end_date),
            }
          : null,
        branch: { id: branch.id, name: branch.name, timezone: effectiveTz },
        duplicateOpenSession: false,
        openSessionId: att?.status === "open" ? att.id : null,
        server_timestamp: prevAttempt.evaluated_at.toISOString(),
      };
    }
  }

  // Decide intended action from access_point.direction + scanMode
  const txResult = await prisma.$transaction(async (tx) => {
    let credResult: Awaited<ReturnType<typeof resolveQrCredential>> | null = null;
    let resolvedMemberId: string | null = params.entryMethod === "manual_search" ? (params.memberId ?? null) : null;

    if (params.entryMethod === "qr" && params.qrToken) {
      credResult = await resolveQrCredential(tx, orgId, params.qrToken, now);
      resolvedMemberId = credResult.memberId;
    }

    // Serialize concurrent requests for the same member within this org!
    if (resolvedMemberId) {
      const lockKey = `${orgId}:${resolvedMemberId}`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`;
    }

    // Atomic single-use replay prevention for dynamic tokens (only if token passed signature/status/expiry)
    let credentialReplayed = false;
    if (
      credResult &&
      credResult.mode === "dynamic" &&
      credResult.found &&
      credResult.status === "active" &&
      !credResult.expired &&
      credResult.dynamicJti &&
      credResult.credentialId &&
      credResult.memberId &&
      credResult.dynamicExpiresAt
    ) {
      const consumed = await consumeDynamicQrJti(tx, {
        organizationId: orgId,
        credentialId: credResult.credentialId,
        memberId: credResult.memberId,
        jti: credResult.dynamicJti,
        branchId: branch.id,
        expiresAt: credResult.dynamicExpiresAt,
      });
      if (!consumed) {
        credentialReplayed = true;
      }
    }

    const member = resolvedMemberId
      ? await tx.members.findFirst({
          where: { id: resolvedMemberId, organization_id: orgId },
          select: {
            id: true,
            member_number: true,
            first_name: true,
            last_name: true,
            status: true,
            profile_image_path: true,
            registration_branch_id: true,
          },
        })
      : null;

    const homeBranch = member?.registration_branch_id
      ? await tx.branches.findUnique({
          where: { id: member.registration_branch_id },
          select: { name: true },
        })
      : null;

    const [allSubs, todayVisitsCount, openSession, lastRecord] = member
      ? await Promise.all([
          tx.membership_subscriptions.findMany({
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
          }),
          tx.attendance_records.count({
            where: {
              organization_id: orgId,
              member_id: member.id,
              status: { not: "cancelled" },
              check_in_at: { gte: todayStartUtc },
            },
          }),
          tx.attendance_records.findFirst({
            where: { organization_id: orgId, member_id: member.id, status: "open", check_out_at: null },
            orderBy: { check_in_at: "desc" },
          }),
          tx.attendance_records.findFirst({
            where: { organization_id: orgId, member_id: member.id, status: { not: "cancelled" } },
            orderBy: { check_in_at: "desc" },
            select: { check_in_at: true },
          }),
        ])
      : [[], 0, null, null];

    const PRIORITY = ["active", "frozen", "scheduled", "pending_payment", "suspended", "expired", "cancelled"];
    const pickedSub =
      allSubs
        .slice()
        .sort((a, b) => PRIORITY.indexOf(a.status) - PRIORITY.indexOf(b.status))[0] ?? null;

    // Resolve check-out vs check-in intention
    const isAutoCheckOut =
      effectiveDirection === "bidirectional" && params.scanMode === "auto" && Boolean(openSession);
    const wantsCheckOut =
      effectiveDirection === "exit" ||
      params.scanMode === "check_out" ||
      isAutoCheckOut;

    // Handle exit / check-out path
    if (wantsCheckOut) {
      // Still verify QR validity/revocation/replay & member exists for exit scans
      if (params.entryMethod === "qr" && credResult) {
        if (credResult.badFormatOrSig || !credResult.found) {
          const d = DENIAL_REASON_CATALOG.INVALID_QR;
          const attempt = await tx.membership_access_attempts.create({
            data: {
              organization_id: orgId,
              branch_id: branch.id,
              access_point_id: accessPoint?.id ?? null,
              access_device_id: params.actor.deviceId,
              device_id: params.legacyDeviceLabel ?? params.actor.deviceId,
              entry_method: params.entryMethod,
              action: "check_out",
              access_result: "denied",
              decision: "DENIED",
              denial_reason_code: d.legacyCode,
              denial_reason_message: d.messageEn,
              denial_reason_message_ar: d.messageAr,
              request_id: reqId,
              idempotency_key: params.idempotencyKey ?? null,
              recorded_by: params.actor.actorUserId,
            },
          });
          await logSecurityEvent(
            {
              organizationId: orgId,
              branchId: branch.id,
              actorUserId: params.actor.actorUserId,
              eventType: "forged_qr_attempt",
              severity: "high",
              metadata: { attemptId: attempt.id, phase: "check_out" },
              ...params.actor.requestMeta,
            },
            { db: tx },
          );
          return {
            actionPerformed: "none" as const,
            attempt,
            attendance: null,
            member: null,
            homeBranchName: null,
            pickedSub: null,
            decision: "DENIED" as AccessDecision,
            canonicalCode: d.code,
            legacyCode: d.legacyCode,
            messageEn: d.messageEn,
            messageAr: d.messageAr,
            allowed: false,
            openSessionId: null,
            duplicateOpenSession: false,
          };
        }
        if (credResult.status !== "active" || credResult.expired || credentialReplayed) {
          const meta = credentialReplayed
            ? DENIAL_REASON_CATALOG.REPLAYED_CREDENTIAL
            : credResult.expired
              ? DENIAL_REASON_CATALOG.EXPIRED_CREDENTIAL
              : DENIAL_REASON_CATALOG.REVOKED_CREDENTIAL;
          const attempt = await tx.membership_access_attempts.create({
            data: {
              organization_id: orgId,
              branch_id: branch.id,
              member_id: member?.id ?? null,
              credential_id: credResult.credentialId,
              access_point_id: accessPoint?.id ?? null,
              access_device_id: params.actor.deviceId,
              device_id: params.legacyDeviceLabel ?? params.actor.deviceId,
              entry_method: params.entryMethod,
              action: "check_out",
              access_result: "denied",
              decision: "DENIED",
              denial_reason_code: meta.legacyCode,
              denial_reason_message: meta.messageEn,
              denial_reason_message_ar: meta.messageAr,
              request_id: reqId,
              idempotency_key: params.idempotencyKey ?? null,
              recorded_by: params.actor.actorUserId,
            },
          });
          if (credentialReplayed) {
            await logSecurityEvent(
              {
                organizationId: orgId,
                branchId: branch.id,
                actorUserId: params.actor.actorUserId,
                eventType: "qr_replay_attempt",
                severity: "high",
                metadata: { attemptId: attempt.id, memberId: member?.id ?? null },
                ...params.actor.requestMeta,
              },
              { db: tx },
            );
          }
          return {
            actionPerformed: "none" as const,
            attempt,
            attendance: null,
            member,
            homeBranchName: homeBranch?.name ?? null,
            pickedSub,
            decision: "DENIED" as AccessDecision,
            canonicalCode: meta.code,
            legacyCode: meta.legacyCode,
            messageEn: meta.messageEn,
            messageAr: meta.messageAr,
            allowed: false,
            openSessionId: openSession?.id ?? null,
            duplicateOpenSession: false,
          };
        }
      }

      if (!openSession) {
        const meta = DENIAL_REASON_CATALOG.NO_OPEN_SESSION;
        const attempt = await tx.membership_access_attempts.create({
          data: {
            organization_id: orgId,
            branch_id: branch.id,
            member_id: member?.id ?? null,
            subscription_id: pickedSub?.id ?? null,
            credential_id: credResult?.credentialId ?? null,
            access_point_id: accessPoint?.id ?? null,
            access_device_id: params.actor.deviceId,
            device_id: params.legacyDeviceLabel ?? params.actor.deviceId,
            entry_method: params.entryMethod,
            action: "check_out",
            access_result: "denied",
            decision: "DENIED",
            denial_reason_code: meta.legacyCode,
            denial_reason_message: meta.messageEn,
            denial_reason_message_ar: meta.messageAr,
            request_id: reqId,
            idempotency_key: params.idempotencyKey ?? null,
            recorded_by: params.actor.actorUserId,
          },
        });
        return {
          actionPerformed: "none" as const,
          attempt,
          attendance: null,
          member,
          homeBranchName: homeBranch?.name ?? null,
          pickedSub,
          decision: "DENIED" as AccessDecision,
          canonicalCode: meta.code,
          legacyCode: meta.legacyCode,
          messageEn: meta.messageEn,
          messageAr: meta.messageAr,
          allowed: false,
          openSessionId: null,
          duplicateOpenSession: false,
        };
      }

      // Guard accidental immediate auto check-out within duplicateWindowMinutes
      if (isAutoCheckOut) {
        const checkoutGuard = evaluateAutoCheckoutGuard({
          checkInAt: openSession.check_in_at,
          now,
          duplicateWindowMinutes: policy.duplicateWindowMinutes,
          duplicateEntryPolicy: policy.duplicateEntryPolicy,
        });
        if (!checkoutGuard.allowed) {
          const attempt = await tx.membership_access_attempts.create({
            data: {
              organization_id: orgId,
              branch_id: branch.id,
              member_id: member?.id ?? null,
              subscription_id: pickedSub?.id ?? null,
              credential_id: credResult?.credentialId ?? null,
              access_point_id: accessPoint?.id ?? null,
              access_device_id: params.actor.deviceId,
              device_id: params.legacyDeviceLabel ?? params.actor.deviceId,
              entry_method: params.entryMethod,
              action: "check_out",
              access_result: "denied",
              decision: checkoutGuard.decision,
              denial_reason_code: checkoutGuard.canonicalCode ?? checkoutGuard.denialReasonCode,
              denial_reason_message: checkoutGuard.denialReasonMessage,
              denial_reason_message_ar: checkoutGuard.denialReasonMessageAr,
              request_id: reqId,
              idempotency_key: params.idempotencyKey ?? null,
              recorded_by: params.actor.actorUserId,
            },
          });
          return {
            actionPerformed: "none" as const,
            attempt,
            attendance: null,
            member,
            homeBranchName: homeBranch?.name ?? null,
            pickedSub,
            decision: checkoutGuard.decision,
            canonicalCode: checkoutGuard.canonicalCode,
            legacyCode: checkoutGuard.denialReasonCode,
            messageEn: checkoutGuard.denialReasonMessage,
            messageAr: checkoutGuard.denialReasonMessageAr,
            allowed: false,
            openSessionId: openSession.id,
            duplicateOpenSession: true,
          };
        }
      }

      // Close open session atomically
      const closed = await tx.attendance_records.update({
        where: { id: openSession.id },
        data: {
          check_out_at: now,
          check_out_method: params.entryMethod === "qr" ? "qr" : "manual",
          status: "completed",
          checked_out_by: params.actor.actorUserId,
        },
      });
      if (credResult?.credentialId) {
        await tx.member_credentials.update({
          where: { id: credResult.credentialId },
          data: { last_used_at: now },
        });
      }
      const attempt = await tx.membership_access_attempts.create({
        data: {
          organization_id: orgId,
          branch_id: branch.id,
          member_id: member?.id ?? null,
          subscription_id: pickedSub?.id ?? null,
          credential_id: credResult?.credentialId ?? null,
          access_point_id: accessPoint?.id ?? null,
          access_device_id: params.actor.deviceId,
          device_id: params.legacyDeviceLabel ?? params.actor.deviceId,
          entry_method: params.entryMethod,
          action: "check_out",
          access_result: "allowed",
          decision: "ALLOWED",
          request_id: reqId,
          idempotency_key: params.idempotencyKey ?? null,
          recorded_by: params.actor.actorUserId,
        },
      });
      await logAuditEvent(
        {
          organizationId: orgId,
          branchId: branch.id,
          actorUserId: params.actor.actorUserId,
          action: "attendance.check_out",
          entityType: "attendance_record",
          entityId: closed.id,
          ...params.actor.requestMeta,
        },
        tx,
      );

      return {
        actionPerformed: "check_out" as const,
        attempt,
        attendance: closed,
        member,
        homeBranchName: homeBranch?.name ?? null,
        pickedSub,
        decision: "ALLOWED" as AccessDecision,
        canonicalCode: null,
        legacyCode: null,
        messageEn: "Checked out successfully.",
        messageAr: "تم تسجيل الخروج بنجاح.",
        allowed: true,
        openSessionId: null,
        duplicateOpenSession: false,
      };
    }

    // Entry / Check-in evaluation path
    const planSnap = (pickedSub?.plan_snapshot ?? {}) as {
      branchAvailabilityMode?: "all_branches" | "selected_branches" | "home_branch_only";
      allowedBranchIds?: string[];
    };
    const hours = extractAllowedHours(pickedSub?.plan_snapshot);

    const evaluation = evaluateMembershipAccess({
      branchActive: branch.status === "active",
      branchId: branch.id,
      branchToday,
      branchLocalTimeHHMM: currentHHMM,
      entryMethod: params.entryMethod,
      credentialMode: credResult?.mode ?? "unknown",
      credentialFound: credResult?.found ?? false,
      credentialStatus: credResult?.status ?? null,
      credentialExpired: credResult?.expired ?? false,
      credentialReplayed,
      credentialBadFormat: credResult?.badFormatOrSig ?? false,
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
            allowedHoursStart: hours.start,
            allowedHoursEnd: hours.end,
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
      orgMultiBranchMode: policy.orgMultiBranchMode,
      todayVisitsCount,
      hasOpenSession: Boolean(openSession),
      lastCheckInAt: lastRecord?.check_in_at ?? null,
      now,
      policy: {
        attendanceEnabled: policy.attendanceEnabled,
        qrCheckinEnabled: policy.qrCheckinEnabled,
        allowStaticQr: policy.allowStaticQr,
        allowDynamicQr: policy.allowDynamicQr,
        requireActiveSubscription: policy.requireActiveSubscription,
        blockFrozenSubscriptions: policy.blockFrozenSubscriptions,
        blockExpiredSubscriptions: policy.blockExpiredSubscriptions,
        duplicateEntryPolicy: policy.duplicateEntryPolicy,
        duplicateWindowMinutes: policy.duplicateWindowMinutes,
        allowMultipleOpenSessions: policy.allowMultipleOpenSessions,
      },
    });

    const attemptAction: "check_in" | "validate_only" =
      !evaluation.allowed || params.autoCheckIn ? "check_in" : "validate_only";
    const attempt = await tx.membership_access_attempts.create({
      data: {
        organization_id: orgId,
        branch_id: branch.id,
        member_id: member?.id ?? null,
        subscription_id: pickedSub?.id ?? null,
        credential_id: credResult?.credentialId ?? null,
        access_point_id: accessPoint?.id ?? null,
        access_device_id: params.actor.deviceId,
        device_id: params.legacyDeviceLabel ?? params.actor.deviceId,
        entry_method: params.entryMethod,
        action: attemptAction,
        access_result: evaluation.allowed ? "allowed" : "denied",
        decision: evaluation.decision,
        denial_reason_code: evaluation.canonicalCode ?? evaluation.denialReasonCode,
        denial_reason_message: evaluation.denialReasonMessage,
        denial_reason_message_ar: evaluation.denialReasonMessageAr,
        request_id: reqId,
        idempotency_key: params.idempotencyKey ?? null,
        recorded_by: params.actor.actorUserId,
      },
    });

    if (!evaluation.allowed) {
      if (
        evaluation.canonicalCode === "INVALID_QR" ||
        evaluation.canonicalCode === "REVOKED_CREDENTIAL"
      ) {
        await logSecurityEvent(
          {
            organizationId: orgId,
            branchId: branch.id,
            actorUserId: params.actor.actorUserId,
            eventType: "forged_qr_attempt",
            severity: evaluation.canonicalCode === "INVALID_QR" ? "high" : "medium",
            metadata: { attemptId: attempt.id, reason: evaluation.canonicalCode },
            ...params.actor.requestMeta,
          },
          { db: tx },
        );
      } else if (evaluation.canonicalCode === "REPLAYED_CREDENTIAL") {
        await logSecurityEvent(
          {
            organizationId: orgId,
            branchId: branch.id,
            actorUserId: params.actor.actorUserId,
            eventType: "qr_replay_attempt",
            severity: "high",
            metadata: { attemptId: attempt.id, memberId: member?.id ?? null },
            ...params.actor.requestMeta,
          },
          { db: tx },
        );
      }

      return {
        actionPerformed: "none" as const,
        attempt,
        attendance: null,
        member,
        homeBranchName: homeBranch?.name ?? null,
        pickedSub,
        decision: evaluation.decision,
        canonicalCode: evaluation.canonicalCode,
        legacyCode: evaluation.denialReasonCode,
        messageEn: evaluation.denialReasonMessage,
        messageAr: evaluation.denialReasonMessageAr,
        allowed: false,
        openSessionId: openSession?.id ?? null,
        duplicateOpenSession: evaluation.canonicalCode === "ALREADY_CHECKED_IN",
      };
    }

    // Update last_used_at on credential when validated
    if (credResult?.credentialId) {
      await tx.member_credentials.update({
        where: { id: credResult.credentialId },
        data: { last_used_at: now },
      });
    }

    let createdAttendance = null;
    if (params.autoCheckIn && member) {
      createdAttendance = await tx.attendance_records.create({
        data: {
          organization_id: orgId,
          branch_id: branch.id,
          member_id: member.id,
          subscription_id: pickedSub?.id ?? null,
          access_attempt_id: attempt.id,
          access_point_id: accessPoint?.id ?? null,
          access_device_id: params.actor.deviceId,
          device_id: params.legacyDeviceLabel ?? params.actor.deviceId,
          entry_method: params.entryMethod,
          attendance_date: isoDateToUtcDate(branchToday),
          status: "open",
          notes: params.notes ?? null,
          recorded_by: params.actor.actorUserId,
          idempotency_key: params.idempotencyKey ?? null,
        },
      });
      await logAuditEvent(
        {
          organizationId: orgId,
          branchId: branch.id,
          actorUserId: params.actor.actorUserId,
          action: "attendance.check_in",
          entityType: "attendance_record",
          entityId: createdAttendance.id,
          ...params.actor.requestMeta,
        },
        tx,
      );
    }

    return {
      actionPerformed: createdAttendance ? ("check_in" as const) : ("validate_only" as const),
      attempt,
      attendance: createdAttendance,
      member,
      homeBranchName: homeBranch?.name ?? null,
      pickedSub,
      decision: "ALLOWED" as AccessDecision,
      canonicalCode: null,
      legacyCode: null,
      messageEn: createdAttendance ? "Access allowed and checked in." : "Access allowed.",
      messageAr: createdAttendance ? "تم السماح بالدخول وتسجيل الحضور." : "تم السماح بالدخول.",
      allowed: true,
      openSessionId: createdAttendance?.id ?? openSession?.id ?? null,
      duplicateOpenSession: false,
    };
  });

  // Signed photo URL only when authorized member matched
  const photoUrl = txResult.member?.profile_image_path
    ? await createPrivateSignedUrl(MEMBER_AVATAR_BUCKET, txResult.member.profile_image_path, 300)
    : null;

  const serverTimestamp = now.toISOString();

  // Best-effort repeated-denial alert after commit so notification failures
  // never roll back denied access attempts or security events.
  if (!txResult.allowed) {
    try {
      await maybeTriggerRepeatedDenialAlert(prisma, {
        orgId,
        branchId: branch.id,
        branchName: branch.name,
        memberId: txResult.member?.id ?? null,
        attemptId: txResult.attempt.id,
        threshold: policy.failedAttemptAlertThreshold,
        windowMinutes: policy.failedAttemptWindowMinutes,
      });
    } catch (err) {
      logger.warn("Failed to enqueue repeated-denial notification", {
        organizationId: orgId,
        branchId: branch.id,
        attemptId: txResult.attempt.id,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  // Fire-and-forget realtime broadcast (never carries PII)
  void publishAttendanceEvent({
    event:
      txResult.actionPerformed === "check_out"
        ? "attendance.checked_out"
        : txResult.allowed
          ? "attendance.checked_in"
          : "attendance.access_denied",
    organizationId: orgId,
    branchId: branch.id,
    entityId: txResult.attendance?.id ?? txResult.attempt.id,
    decision: txResult.decision,
    reasonCode: txResult.canonicalCode,
    serverTimestamp,
  });

  return {
    success: txResult.allowed,
    attemptId: txResult.attempt.id,
    requestId: reqId,
    actionPerformed: txResult.actionPerformed,
    access: {
      decision: txResult.decision,
      reason: txResult.canonicalCode,
      legacyReason: txResult.legacyCode,
      messageEn: txResult.messageEn,
      messageAr: txResult.messageAr,
    },
    attendance: txResult.attendance
      ? {
          id: txResult.attendance.id,
          status: txResult.attendance.status,
          attendanceDate: toIsoDateString(txResult.attendance.attendance_date),
          checkInAt: txResult.attendance.check_in_at.toISOString(),
          checkOutAt: txResult.attendance.check_out_at?.toISOString() ?? null,
          entryMethod: txResult.attendance.entry_method,
          checkOutMethod: txResult.attendance.check_out_method,
        }
      : null,
    member: txResult.member
      ? {
          id: txResult.member.id,
          memberNumber: txResult.member.member_number,
          fullName:
            `${txResult.member.first_name} ${txResult.member.last_name}`.trim() ||
            txResult.member.member_number,
          status: txResult.member.status,
          photoUrl,
          homeBranchName: txResult.homeBranchName,
        }
      : null,
    membership: txResult.pickedSub
      ? {
          id: txResult.pickedSub.id,
          subscriptionNumber: txResult.pickedSub.subscription_number,
          planName: txResult.pickedSub.membership_plans.name,
          status: txResult.pickedSub.status,
          startDate: toIsoDateString(txResult.pickedSub.start_date),
          endDate: toIsoDateString(txResult.pickedSub.end_date),
        }
      : null,
    branch: { id: branch.id, name: branch.name, timezone: effectiveTz },
    duplicateOpenSession: txResult.duplicateOpenSession,
    openSessionId: txResult.openSessionId,
    server_timestamp: serverTimestamp,
  };
}

export async function performCheckOut(params: {
  organizationId: string;
  actorUserId: string | null;
  attendanceId?: string;
  memberId?: string;
  branchId?: string | null;
  method: "qr" | "manual" | "auto_close" | "correction";
  notes?: string | null;
  requestMeta?: { ipAddress?: string | null; userAgent?: string | null; requestId?: string | null };
}) {
  const prisma = getPrisma();
  const now = new Date();

  const updated = await prisma.$transaction(async (tx) => {
    // Resolve memberId to serialize concurrent check-out attempts per member
    let lockMemberId = params.memberId ?? null;
    if (!lockMemberId && params.attendanceId) {
      const target = await tx.attendance_records.findFirst({
        where: { id: params.attendanceId, organization_id: params.organizationId },
        select: { member_id: true },
      });
      if (!target) {
        throw AppError.conflict(DENIAL_REASON_CATALOG.NO_OPEN_SESSION.messageEn);
      }
      lockMemberId = target.member_id;
    }

    if (lockMemberId) {
      const lockKey = `${params.organizationId}:${lockMemberId}`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`;
    }

    const record = params.attendanceId
      ? await tx.attendance_records.findFirst({
          where: { id: params.attendanceId, organization_id: params.organizationId },
        })
      : await tx.attendance_records.findFirst({
          where: {
            organization_id: params.organizationId,
            member_id: params.memberId,
            status: "open",
            check_out_at: null,
            ...(params.branchId ? { branch_id: params.branchId } : {}),
          },
          orderBy: { check_in_at: "desc" },
        });

    if (!record) {
      throw AppError.conflict(DENIAL_REASON_CATALOG.NO_OPEN_SESSION.messageEn);
    }
    if (record.status === "cancelled") {
      throw AppError.conflict("Cannot check out a cancelled attendance record.");
    }
    if (record.check_out_at || record.status !== "open") {
      throw AppError.conflict("Member is already checked out for this session.");
    }
    if (now < record.check_in_at) {
      throw AppError.validation("Check-out time cannot be earlier than check-in time.");
    }

    const updateRes = await tx.attendance_records.updateMany({
      where: {
        id: record.id,
        organization_id: params.organizationId,
        status: "open",
        check_out_at: null,
      },
      data: {
        check_out_at: now,
        check_out_method: params.method,
        status: "completed",
        checked_out_by: params.actorUserId,
        ...(params.notes !== undefined ? { notes: params.notes } : {}),
      },
    });
    if (updateRes.count === 0) {
      throw AppError.conflict("Member is already checked out for this session.");
    }

    await logAuditEvent(
      {
        organizationId: params.organizationId,
        branchId: record.branch_id,
        actorUserId: params.actorUserId,
        action: params.method === "manual" ? "attendance.manual_check_out" : "attendance.check_out",
        entityType: "attendance_record",
        entityId: record.id,
        ...params.requestMeta,
      },
      tx,
    );
    return {
      id: record.id,
      branchId: record.branch_id,
      checkOutAt: now.toISOString(),
      status: "completed",
    };
  });

  void publishAttendanceEvent({
    event: "attendance.checked_out",
    organizationId: params.organizationId,
    branchId: updated.branchId,
    entityId: updated.id,
    serverTimestamp: now.toISOString(),
  });

  return {
    id: updated.id,
    branchId: updated.branchId,
    checkOutAt: updated.checkOutAt,
    status: updated.status,
    alreadyCheckedOut: false,
  };
}

export async function cancelAttendanceRecord(params: {
  organizationId: string;
  attendanceId: string;
  reason: string;
  actorUserId: string;
  requestMeta?: { ipAddress?: string | null; userAgent?: string | null; requestId?: string | null };
}) {
  const prisma = getPrisma();
  const record = await prisma.attendance_records.findFirst({
    where: { id: params.attendanceId, organization_id: params.organizationId },
  });
  if (!record) throw AppError.notFound("Attendance record");
  if (record.status === "cancelled") {
    return { id: record.id, branchId: record.branch_id, status: "cancelled", alreadyCancelled: true };
  }

  const now = new Date();
  await prisma.$transaction(async (tx) => {
    await tx.attendance_records.update({
      where: { id: record.id },
      data: {
        status: "cancelled",
        cancelled_at: now,
        cancelled_by: params.actorUserId,
        cancellation_reason: params.reason.trim(),
      },
    });
    await logAuditEvent(
      {
        organizationId: params.organizationId,
        branchId: record.branch_id,
        actorUserId: params.actorUserId,
        action: "attendance.cancelled",
        entityType: "attendance_record",
        entityId: record.id,
        changes: [
          { fieldName: "status", oldValue: record.status, newValue: "cancelled" },
          { fieldName: "cancellation_reason", oldValue: null, newValue: params.reason.trim() },
        ],
        ...params.requestMeta,
      },
      tx,
    );
    await logSecurityEvent(
      {
        organizationId: params.organizationId,
        branchId: record.branch_id,
        actorUserId: params.actorUserId,
        eventType: "attendance_cancelled",
        severity: "medium",
        metadata: { attendanceId: record.id, memberId: record.member_id, reason: params.reason.trim() },
        ...params.requestMeta,
      },
      { db: tx },
    );
  });

  void publishAttendanceEvent({
    event: "attendance.record_cancelled",
    organizationId: params.organizationId,
    branchId: record.branch_id,
    entityId: record.id,
    serverTimestamp: now.toISOString(),
  });

  return { id: record.id, branchId: record.branch_id, status: "cancelled", alreadyCancelled: false };
}

export async function correctAttendanceRecord(params: {
  organizationId: string;
  attendanceId: string;
  newCheckInAt: string;
  newCheckOutAt?: string | null;
  reason: string;
  actorUserId: string;
  requestMeta?: { ipAddress?: string | null; userAgent?: string | null; requestId?: string | null };
}) {
  const prisma = getPrisma();
  const record = await prisma.attendance_records.findFirst({
    where: { id: params.attendanceId, organization_id: params.organizationId },
    include: { branches: { select: { timezone: true } } },
  });
  if (!record) throw AppError.notFound("Attendance record");
  if (record.status === "cancelled") {
    throw AppError.conflict("Cannot correct a cancelled attendance record.");
  }

  const nextIn = new Date(params.newCheckInAt);
  const nextOut = params.newCheckOutAt ? new Date(params.newCheckOutAt) : null;
  if (nextOut && nextOut < nextIn) {
    throw AppError.validation("Check-out time cannot be earlier than check-in time.");
  }

  const nextAttDate = isoDateToUtcDate(todayInTimezone(record.branches.timezone || "UTC", nextIn));

  const correction = await prisma.$transaction(async (tx) => {
    const corr = await tx.attendance_corrections.create({
      data: {
        organization_id: params.organizationId,
        branch_id: record.branch_id,
        attendance_record_id: record.id,
        previous_check_in_at: record.check_in_at,
        previous_check_out_at: record.check_out_at,
        new_check_in_at: nextIn,
        new_check_out_at: nextOut,
        reason: params.reason.trim(),
        corrected_by: params.actorUserId,
      },
    });

    await tx.attendance_records.update({
      where: { id: record.id },
      data: {
        check_in_at: nextIn,
        check_out_at: nextOut,
        attendance_date: nextAttDate,
        check_out_method: nextOut ? "correction" : record.check_out_method,
        status: nextOut ? "completed" : "open",
        checked_out_by: nextOut ? params.actorUserId : null,
      },
    });

    await logAuditEvent(
      {
        organizationId: params.organizationId,
        branchId: record.branch_id,
        actorUserId: params.actorUserId,
        action: "attendance.corrected",
        entityType: "attendance_record",
        entityId: record.id,
        changes: [
          { fieldName: "check_in_at", oldValue: record.check_in_at.toISOString(), newValue: nextIn.toISOString() },
          {
            fieldName: "check_out_at",
            oldValue: record.check_out_at?.toISOString() ?? null,
            newValue: nextOut?.toISOString() ?? null,
          },
          { fieldName: "reason", oldValue: null, newValue: params.reason.trim() },
        ],
        ...params.requestMeta,
      },
      tx,
    );
    await logSecurityEvent(
      {
        organizationId: params.organizationId,
        branchId: record.branch_id,
        actorUserId: params.actorUserId,
        eventType: "attendance_corrected",
        severity: "low",
        metadata: { attendanceId: record.id, correctionId: corr.id, reason: params.reason.trim() },
        ...params.requestMeta,
      },
      { db: tx },
    );

    return corr;
  });

  void publishAttendanceEvent({
    event: "attendance.record_corrected",
    organizationId: params.organizationId,
    branchId: record.branch_id,
    entityId: record.id,
    serverTimestamp: new Date().toISOString(),
  });

  return { id: correction.id, attendanceRecordId: record.id, branchId: record.branch_id };
}

export async function getMemberAttendanceSummary(orgId: string, memberId: string, page = 1, pageSize = 25) {
  const prisma = getPrisma();
  const thirtyDaysAgo = new Date(Date.now() - 30 * 86_400_000);

  const [totalVisits, last30Days, lastRecord, byBranch, rows] = await Promise.all([
    prisma.attendance_records.count({
      where: { organization_id: orgId, member_id: memberId, status: { not: "cancelled" } },
    }),
    prisma.attendance_records.count({
      where: {
        organization_id: orgId,
        member_id: memberId,
        status: { not: "cancelled" },
        check_in_at: { gte: thirtyDaysAgo },
      },
    }),
    prisma.attendance_records.findFirst({
      where: { organization_id: orgId, member_id: memberId, status: { not: "cancelled" } },
      orderBy: { check_in_at: "desc" },
      select: { check_in_at: true, branch_id: true, branches: { select: { name: true } } },
    }),
    prisma.$queryRaw<Array<{ branch_id: string; branch_name: string; visit_count: bigint }>>`
      SELECT ar.branch_id, b.name AS branch_name, COUNT(*) AS visit_count
      FROM public.attendance_records ar
      JOIN public.branches b ON b.organization_id = ar.organization_id AND b.id = ar.branch_id
      WHERE ar.organization_id = ${orgId}::uuid
        AND ar.member_id = ${memberId}::uuid
        AND ar.status <> 'cancelled'
      GROUP BY ar.branch_id, b.name
      ORDER BY visit_count DESC
    `,
    prisma.attendance_records.findMany({
      where: { organization_id: orgId, member_id: memberId },
      include: {
        branches: { select: { name: true } },
        access_devices: { select: { name: true, device_code: true } },
      },
      orderBy: { check_in_at: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);

  return {
    totalVisits,
    visitsLast30Days: last30Days,
    avgVisitsPerWeek: Number(((last30Days / 30) * 7).toFixed(1)),
    lastVisitAt: lastRecord?.check_in_at.toISOString() ?? null,
    lastVisitBranch: lastRecord?.branches.name ?? null,
    branchUsage: byBranch.map((b) => ({
      branchId: b.branch_id,
      branchName: b.branch_name,
      visits: Number(b.visit_count),
    })),
    records: rows.map((r) => ({
      id: r.id,
      branchName: r.branches.name,
      status: r.status,
      attendanceDate: toIsoDateString(r.attendance_date),
      checkInAt: r.check_in_at.toISOString(),
      checkOutAt: r.check_out_at?.toISOString() ?? null,
      entryMethod: r.entry_method,
      checkOutMethod: r.check_out_method,
      deviceName: r.access_devices?.name ?? null,
      durationMinutes: r.check_out_at
        ? Math.max(0, Math.round((r.check_out_at.getTime() - r.check_in_at.getTime()) / 60_000))
        : null,
    })),
  };
}
