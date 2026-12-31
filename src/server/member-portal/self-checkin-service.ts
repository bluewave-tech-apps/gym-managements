import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { AppError } from "@/lib/errors";
import { getPrisma } from "@/server/db/client";
import { getServerEnv } from "@/server/env";
import { logAuditEvent, logSecurityEvent } from "@/server/lib/audit";
import { evaluateMembershipAccess } from "@/server/memberships/access-engine";
import { branchDayStartUtc, isoDateToUtcDate, todayInTimezone, toIsoDateString } from "@/server/memberships/dates";
import {
  DENIAL_REASON_CATALOG,
  type CanonicalDenialCode,
} from "@/features/attendance/denial-reasons";
import {
  getEffectiveAccessPolicy,
  type SelfCheckinVerificationMode,
} from "@/server/attendance/policy-service";
import { publishAttendanceEvent } from "@/server/attendance/realtime-service";
import { isValidPublicBranchCode } from "./branch-qr-service";
import {
  evaluatePresence,
  type GpsReadingInput,
  type PresenceRiskFlag,
  type PresenceVerificationMethod,
  type PresenceVerificationResult,
} from "./presence-engine";

const CHALLENGE_PREFIX = "sc_v1.";

interface ChallengePayload {
  oid: string;
  bid: string;
  mid: string;
  qid: string;
  jti: string;
  mode: SelfCheckinVerificationMode;
  iat: number;
  exp: number;
}

function getChallengeSecret(): string {
  const env = getServerEnv();
  const raw = env.QR_SIGNING_SECRET || env.AUTH_SECRET;
  if (env.NODE_ENV === "production" && (!raw || raw.length < 32)) {
    throw new Error("QR_SIGNING_SECRET or AUTH_SECRET (>= 32 chars) required in production.");
  }
  return raw || "dev-only-self-checkin-challenge-secret-change-in-env-32b";
}

function hashJti(jti: string): string {
  return createHash("sha256").update(jti, "utf8").digest("hex");
}

function signPayload(encoded: string): Buffer {
  return createHmac("sha256", getChallengeSecret()).update(encoded, "utf8").digest();
}

export function signSelfCheckinChallenge(params: {
  organizationId: string;
  branchId: string;
  memberId: string;
  branchQrCodeId: string;
  mode: SelfCheckinVerificationMode;
  ttlSeconds: number;
  now?: Date;
}): { token: string; jtiHash: string; expiresAt: Date } {
  const nowSec = Math.floor((params.now ?? new Date()).getTime() / 1000);
  const ttl = Math.max(30, Math.min(600, Math.floor(params.ttlSeconds)));
  const jti = randomBytes(24).toString("base64url");
  const payload: ChallengePayload = {
    oid: params.organizationId,
    bid: params.branchId,
    mid: params.memberId,
    qid: params.branchQrCodeId,
    jti,
    mode: params.mode,
    iat: nowSec,
    exp: nowSec + ttl,
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = signPayload(encoded).toString("base64url");
  return {
    token: `${CHALLENGE_PREFIX}${encoded}.${sig}`,
    jtiHash: hashJti(jti),
    expiresAt: new Date(payload.exp * 1000),
  };
}

export function verifySelfCheckinChallenge(
  token: string,
  now: Date = new Date(),
): { valid: true; payload: ChallengePayload; jtiHash: string } | { valid: false; code: CanonicalDenialCode } {
  const trimmed = token.trim();
  if (!trimmed.startsWith(CHALLENGE_PREFIX)) {
    return { valid: false, code: "CHALLENGE_INVALID" };
  }
  const rest = trimmed.slice(CHALLENGE_PREFIX.length);
  const dot = rest.indexOf(".");
  if (dot <= 0 || dot === rest.length - 1) {
    return { valid: false, code: "CHALLENGE_INVALID" };
  }
  const encoded = rest.slice(0, dot);
  const sigStr = rest.slice(dot + 1);
  const expected = signPayload(encoded);
  let actual: Buffer;
  try {
    actual = Buffer.from(sigStr, "base64url");
  } catch {
    return { valid: false, code: "CHALLENGE_INVALID" };
  }
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    return { valid: false, code: "CHALLENGE_INVALID" };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
  } catch {
    return { valid: false, code: "CHALLENGE_INVALID" };
  }
  if (!parsed || typeof parsed !== "object") {
    return { valid: false, code: "CHALLENGE_INVALID" };
  }
  const p = parsed as Partial<ChallengePayload>;
  if (
    typeof p.oid !== "string" ||
    typeof p.bid !== "string" ||
    typeof p.mid !== "string" ||
    typeof p.qid !== "string" ||
    typeof p.jti !== "string" ||
    typeof p.exp !== "number" ||
    (p.mode !== "frictionless" && p.mode !== "balanced" && p.mode !== "strict")
  ) {
    return { valid: false, code: "CHALLENGE_INVALID" };
  }
  const nowSec = Math.floor(now.getTime() / 1000);
  if (p.exp < nowSec) {
    return { valid: false, code: "CHALLENGE_EXPIRED" };
  }
  return {
    valid: true,
    payload: p as ChallengePayload,
    jtiHash: hashJti(p.jti),
  };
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
  return {
    start: typeof s.allowedHoursStart === "string" ? s.allowedHoursStart : null,
    end: typeof s.allowedHoursEnd === "string" ? s.allowedHoursEnd : null,
  };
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

export interface IssueChallengeResult {
  outcome: "ready" | "can_checkout" | "already_checked_in" | "denied";
  challengeToken?: string;
  expiresAt?: string;
  verificationMode?: SelfCheckinVerificationMode;
  gpsRequired?: boolean;
  branch: { name: string; timezone: string; geofenceRadiusMeters: number };
  member?: { fullName: string; memberNumber: string; status: string };
  subscription?: {
    planName: string;
    status: string;
    startDate: string;
    endDate: string;
    remainingDays: number;
  } | null;
  openSession?: {
    attendanceId: string;
    branchName: string;
    sameBranch: boolean;
    checkInAt: string;
  } | null;
  denial?: {
    code: CanonicalDenialCode;
    messageEn: string;
    messageAr: string;
  };
}

export interface ConfirmSelfCheckinResult {
  outcome: "checked_in" | "pending_review" | "denied";
  attendanceId?: string;
  requestId?: string;
  checkInAt?: string;
  expiresAt?: string;
  verificationMethod?: PresenceVerificationMethod;
  verificationResult?: PresenceVerificationResult;
  distanceMeters?: number | null;
  member?: { fullName: string; memberNumber: string };
  branch?: { name: string };
  subscription?: { planName: string; status: string; endDate: string; remainingDays: number } | null;
  denial?: { code: CanonicalDenialCode; messageEn: string; messageAr: string };
}

function makeDenial(code: CanonicalDenialCode, overrideEn?: string) {
  const meta = DENIAL_REASON_CATALOG[code];
  return {
    code,
    messageEn: overrideEn ?? meta.messageEn,
    messageAr: meta.messageAr,
  };
}

function computeRemainingDays(endDateIso: string, todayIso: string): number {
  const endMs = new Date(`${endDateIso}T00:00:00Z`).getTime();
  const todayMs = new Date(`${todayIso}T00:00:00Z`).getTime();
  return Math.max(0, Math.ceil((endMs - todayMs) / 86_400_000));
}

export async function issueSelfCheckinChallenge(params: {
  publicCode: string;
  actorUserId: string;
  organizationId: string;
  memberId: string;
  clientIp?: string | null;
  requestMeta?: { ipAddress?: string | null; userAgent?: string | null; requestId?: string | null };
}): Promise<IssueChallengeResult> {
  const code = params.publicCode.trim();
  if (!isValidPublicBranchCode(code)) {
    return {
      outcome: "denied",
      branch: { name: "", timezone: "UTC", geofenceRadiusMeters: 150 },
      denial: makeDenial("BRANCH_QR_INVALID"),
    };
  }

  const prisma = getPrisma();
  const now = new Date();

  const qr = await prisma.branch_qr_codes.findUnique({
    where: { public_code: code },
    include: {
      branches: {
        select: {
          id: true,
          organization_id: true,
          name: true,
          status: true,
          timezone: true,
          latitude: true,
          longitude: true,
          geofence_radius_meters: true,
        },
      },
    },
  });

  if (!qr || qr.organization_id !== params.organizationId) {
    return {
      outcome: "denied",
      branch: { name: "", timezone: "UTC", geofenceRadiusMeters: 150 },
      denial: makeDenial("BRANCH_QR_INVALID"),
    };
  }

  const branch = qr.branches;
  if (qr.status !== "active") {
    return {
      outcome: "denied",
      branch: { name: branch.name, timezone: branch.timezone, geofenceRadiusMeters: branch.geofence_radius_meters },
      denial: makeDenial("BRANCH_QR_REVOKED"),
    };
  }

  const policy = await getEffectiveAccessPolicy(params.organizationId, branch.id, prisma);
  if (!policy.attendanceEnabled || !policy.selfCheckinEnabled) {
    return {
      outcome: "denied",
      branch: { name: branch.name, timezone: branch.timezone, geofenceRadiusMeters: branch.geofence_radius_meters },
      denial: makeDenial("SELF_CHECKIN_DISABLED"),
    };
  }

  const effectiveTz = policy.attendanceTimezone || branch.timezone || "UTC";
  const branchToday = todayInTimezone(effectiveTz, now);
  const currentHHMM = localTimeHHMM(effectiveTz, now);
  const todayStartUtc = branchDayStartUtc(effectiveTz, branchToday);

  const [member, subscriptions, openSession, lastClosedCheckin, todayVisitsCount] = await Promise.all([
    prisma.members.findFirst({
      where: { id: params.memberId, organization_id: params.organizationId, deleted_at: null },
      select: {
        id: true,
        member_number: true,
        first_name: true,
        last_name: true,
        status: true,
        registration_branch_id: true,
      },
    }),
    prisma.membership_subscriptions.findMany({
      where: {
        organization_id: params.organizationId,
        member_id: params.memberId,
        status: { in: ["active", "frozen", "scheduled", "expired", "suspended", "cancelled", "pending_payment"] },
      },
      include: {
        membership_plans: { select: { name: true } },
        subscription_benefit_snapshots: {
          select: { benefit_code: true, is_enabled: true, config_value: true },
        },
        subscription_branch_access: {
          where: { branch_id: branch.id },
          take: 1,
          select: { access_type: true, valid_from: true, valid_until_exclusive: true },
        },
      },
      orderBy: [{ end_date: "desc" }, { created_at: "desc" }],
      take: 10,
    }),
    prisma.attendance_records.findFirst({
      where: {
        organization_id: params.organizationId,
        member_id: params.memberId,
        status: "open",
        check_out_at: null,
      },
      include: { branches: { select: { name: true } } },
      orderBy: { check_in_at: "desc" },
    }),
    prisma.attendance_records.findFirst({
      where: {
        organization_id: params.organizationId,
        member_id: params.memberId,
        status: { in: ["completed", "auto_closed", "open"] },
      },
      orderBy: { check_in_at: "desc" },
      select: { check_in_at: true, branch_id: true },
    }),
    prisma.attendance_records.count({
      where: {
        organization_id: params.organizationId,
        member_id: params.memberId,
        status: { in: ["open", "completed", "auto_closed"] },
        check_in_at: { gte: todayStartUtc },
      },
    }),
  ]);

  if (!member) {
    return {
      outcome: "denied",
      branch: { name: branch.name, timezone: effectiveTz, geofenceRadiusMeters: branch.geofence_radius_meters },
      denial: makeDenial("MEMBER_NOT_FOUND"),
    };
  }

  const memberDto = {
    fullName: `${member.first_name} ${member.last_name}`.trim(),
    memberNumber: member.member_number,
    status: member.status,
  };

  // Pick best candidate subscription (prefer active/paid)
  const chosenSub =
    subscriptions.find((s) => s.status === "active" && s.payment_status === "completed") ??
    subscriptions.find((s) => s.status === "active") ??
    subscriptions.find((s) => s.status === "frozen") ??
    subscriptions.find((s) => s.status === "scheduled") ??
    subscriptions[0] ??
    null;

  const subDto = chosenSub
    ? {
        planName: chosenSub.membership_plans.name,
        status: chosenSub.status,
        startDate: toIsoDateString(chosenSub.start_date),
        endDate: toIsoDateString(chosenSub.end_date),
        remainingDays: computeRemainingDays(toIsoDateString(chosenSub.end_date), branchToday),
      }
    : null;

  // Handle open session cleanly before running entry eligibility
  if (openSession) {
    const sameBranch = openSession.branch_id === branch.id;
    const openInfo = {
      attendanceId: openSession.id,
      branchName: openSession.branches.name,
      sameBranch,
      checkInAt: openSession.check_in_at.toISOString(),
    };
    if (sameBranch && policy.selfCheckinAllowCheckoutToggle) {
      return {
        outcome: "can_checkout",
        branch: { name: branch.name, timezone: effectiveTz, geofenceRadiusMeters: branch.geofence_radius_meters },
        member: memberDto,
        subscription: subDto,
        openSession: openInfo,
      };
    }
    return {
      outcome: "already_checked_in",
      branch: { name: branch.name, timezone: effectiveTz, geofenceRadiusMeters: branch.geofence_radius_meters },
      member: memberDto,
      subscription: subDto,
      openSession: openInfo,
      denial: makeDenial("ALREADY_CHECKED_IN"),
    };
  }

  // Reuse centralized Membership Access Eligibility Evaluator (zero duplicated business rules!)
  const allowedHours = chosenSub ? extractAllowedHours(chosenSub.plan_snapshot) : { start: null, end: null };
  const matAccess = chosenSub?.subscription_branch_access[0] ?? null;
  const planSnap = (chosenSub?.plan_snapshot ?? {}) as {
    branchAvailabilityMode?: "all_branches" | "selected_branches" | "home_branch_only";
    allowedBranchIds?: string[];
  };
  const planBranchIds = Array.isArray(planSnap.allowedBranchIds) ? planSnap.allowedBranchIds : [];

  const eligibility = evaluateMembershipAccess({
    branchActive: branch.status === "active",
    branchId: branch.id,
    branchToday,
    entryMethod: "manual_search", // QR credential validated via branch_qr_codes above
    member: {
      status: member.status,
      registrationBranchId: member.registration_branch_id,
    },
    subscription: chosenSub
      ? {
          status: chosenSub.status,
          paymentStatus: chosenSub.payment_status,
          startDate: toIsoDateString(chosenSub.start_date),
          endDate: toIsoDateString(chosenSub.end_date),
          branchId: chosenSub.branch_id,
          branchAvailabilityMode: planSnap.branchAvailabilityMode ?? "all_branches",
          allowedAccessBranchIds: planBranchIds,
          dailyVisitLimit: getDailyVisitLimit(chosenSub.subscription_benefit_snapshots),
          allowedHoursStart: allowedHours.start,
          allowedHoursEnd: allowedHours.end,
          materializedBranchAccess: matAccess
            ? {
                accessType: matAccess.access_type === "denied" ? "denied" : "allowed",
                validFrom: toIsoDateString(matAccess.valid_from),
                validUntilExclusive: toIsoDateString(matAccess.valid_until_exclusive),
              }
            : null,
        }
      : null,
    orgMultiBranchMode: policy.orgMultiBranchMode,
    todayVisitsCount,
    branchLocalTimeHHMM: currentHHMM,
    hasOpenSession: false,
    lastCheckInAt: lastClosedCheckin?.check_in_at ?? null,
    now,
    policy: {
      attendanceEnabled: policy.attendanceEnabled,
      qrCheckinEnabled: true,
      allowStaticQr: true,
      allowDynamicQr: true,
      requireActiveSubscription: policy.requireActiveSubscription,
      blockFrozenSubscriptions: policy.blockFrozenSubscriptions,
      blockExpiredSubscriptions: policy.blockExpiredSubscriptions,
      duplicateEntryPolicy: policy.duplicateEntryPolicy,
      duplicateWindowMinutes: policy.duplicateWindowMinutes,
      allowMultipleOpenSessions: false,
    },
  });

  if (!eligibility.allowed) {
    const codeKey = eligibility.canonicalCode ?? "ACCESS_RESTRICTED";
    await prisma.membership_access_attempts.create({
      data: {
        organization_id: params.organizationId,
        branch_id: branch.id,
        member_id: member.id,
        subscription_id: chosenSub?.id ?? null,
        entry_method: "member_self_check_in",
        action: "check_in",
        access_result: "denied",
        decision: eligibility.decision,
        denial_reason_code: eligibility.denialReasonCode,
        denial_reason_message: eligibility.denialReasonMessage,
        denial_reason_message_ar: eligibility.denialReasonMessageAr,
        recorded_by: params.actorUserId,
        request_id: params.requestMeta?.requestId ?? randomUUID(),
      },
    });
    return {
      outcome: "denied",
      branch: { name: branch.name, timezone: effectiveTz, geofenceRadiusMeters: branch.geofence_radius_meters },
      member: memberDto,
      subscription: subDto,
      denial: makeDenial(codeKey, eligibility.denialReasonMessage ?? undefined),
    };
  }

  // Self-check-in cooldown check (configurable default: 120 minutes)
  if (lastClosedCheckin && policy.selfCheckinCooldownMinutes > 0) {
    const elapsedMs = now.getTime() - lastClosedCheckin.check_in_at.getTime();
    if (elapsedMs >= 0 && elapsedMs < policy.selfCheckinCooldownMinutes * 60_000) {
      await prisma.membership_access_attempts.create({
        data: {
          organization_id: params.organizationId,
          branch_id: branch.id,
          member_id: member.id,
          subscription_id: chosenSub?.id ?? null,
          entry_method: "member_self_check_in",
          action: "check_in",
          access_result: "denied",
          decision: "DENIED",
          denial_reason_code: DENIAL_REASON_CATALOG.SELF_CHECKIN_COOLDOWN.legacyCode,
          denial_reason_message: DENIAL_REASON_CATALOG.SELF_CHECKIN_COOLDOWN.messageEn,
          denial_reason_message_ar: DENIAL_REASON_CATALOG.SELF_CHECKIN_COOLDOWN.messageAr,
          recorded_by: params.actorUserId,
          request_id: params.requestMeta?.requestId ?? randomUUID(),
        },
      });
      return {
        outcome: "denied",
        branch: { name: branch.name, timezone: effectiveTz, geofenceRadiusMeters: branch.geofence_radius_meters },
        member: memberDto,
        subscription: subDto,
        denial: makeDenial("SELF_CHECKIN_COOLDOWN"),
      };
    }
  }

  // Issue single-use HMAC challenge and persist hashed JTI
  const challenge = signSelfCheckinChallenge({
    organizationId: params.organizationId,
    branchId: branch.id,
    memberId: member.id,
    branchQrCodeId: qr.id,
    mode: policy.selfCheckinVerificationMode,
    ttlSeconds: policy.selfCheckinChallengeTtlSeconds,
    now,
  });

  await prisma.self_checkin_challenges.create({
    data: {
      organization_id: params.organizationId,
      branch_id: branch.id,
      member_id: member.id,
      branch_qr_code_id: qr.id,
      jti_hash: challenge.jtiHash,
      verification_mode: policy.selfCheckinVerificationMode,
      client_ip: params.clientIp ?? null,
      expires_at: challenge.expiresAt,
    },
  });

  return {
    outcome: "ready",
    challengeToken: challenge.token,
    expiresAt: challenge.expiresAt.toISOString(),
    verificationMode: policy.selfCheckinVerificationMode,
    gpsRequired:
      policy.selfCheckinVerificationMode !== "frictionless" &&
      branch.latitude !== null &&
      branch.longitude !== null,
    branch: { name: branch.name, timezone: effectiveTz, geofenceRadiusMeters: branch.geofence_radius_meters },
    member: memberDto,
    subscription: subDto,
  };
}

export async function confirmSelfCheckin(params: {
  challengeToken: string;
  actorUserId: string;
  organizationId: string;
  memberId: string;
  idempotencyKey: string;
  gps: GpsReadingInput | null;
  clientIp?: string | null;
  requestMeta?: { ipAddress?: string | null; userAgent?: string | null; requestId?: string | null };
}): Promise<ConfirmSelfCheckinResult> {
  const verified = verifySelfCheckinChallenge(params.challengeToken);
  if (!verified.valid) {
    return { outcome: "denied", denial: makeDenial(verified.code) };
  }

  const { payload, jtiHash } = verified;
  if (payload.oid !== params.organizationId || payload.mid !== params.memberId) {
    await logSecurityEvent({
      organizationId: params.organizationId,
      actorUserId: params.actorUserId,
      eventType: "unauthorized_access",
      severity: "high",
      metadata: { reason: "self_checkin_challenge_member_mismatch" },
      ...params.requestMeta,
    });
    return { outcome: "denied", denial: makeDenial("CHALLENGE_INVALID") };
  }

  const prisma = getPrisma();
  const now = new Date();
  const reqId = params.requestMeta?.requestId ?? randomUUID();

  const txResult = await prisma.$transaction(async (tx): Promise<ConfirmSelfCheckinResult & { broadcast?: "checked_in" | "review_requested"; branchId?: string; entityId?: string }> => {
    // Serialize concurrent requests per member inside this org
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${params.organizationId + ":" + params.memberId}))`;

    // Idempotency replay check
    const existingAtt = await tx.attendance_records.findFirst({
      where: { organization_id: params.organizationId, idempotency_key: params.idempotencyKey },
      include: {
        branches: { select: { name: true } },
        members: { select: { first_name: true, last_name: true, member_number: true } },
        membership_subscriptions: {
          select: {
            status: true,
            end_date: true,
            membership_plans: { select: { name: true } },
          },
        },
      },
    });
    if (existingAtt) {
      const tz = "UTC";
      const endIso = existingAtt.membership_subscriptions
        ? toIsoDateString(existingAtt.membership_subscriptions.end_date)
        : null;
      return {
        outcome: "checked_in",
        attendanceId: existingAtt.id,
        checkInAt: existingAtt.check_in_at.toISOString(),
        member: {
          fullName: `${existingAtt.members.first_name} ${existingAtt.members.last_name}`.trim(),
          memberNumber: existingAtt.members.member_number,
        },
        branch: { name: existingAtt.branches.name },
        subscription: existingAtt.membership_subscriptions && endIso
          ? {
              planName: existingAtt.membership_subscriptions.membership_plans.name,
              status: existingAtt.membership_subscriptions.status,
              endDate: endIso,
              remainingDays: computeRemainingDays(endIso, todayInTimezone(tz, now)),
            }
          : null,
      };
    }

    // Atomically consume single-use challenge
    const challengeRow = await tx.self_checkin_challenges.findUnique({
      where: { jti_hash: jtiHash },
    });
    if (!challengeRow || challengeRow.organization_id !== params.organizationId || challengeRow.member_id !== params.memberId) {
      return { outcome: "denied", denial: makeDenial("CHALLENGE_INVALID") };
    }
    if (challengeRow.consumed_at) {
      return { outcome: "denied", denial: makeDenial("CHALLENGE_REPLAYED") };
    }
    if (challengeRow.expires_at.getTime() < now.getTime()) {
      return { outcome: "denied", denial: makeDenial("CHALLENGE_EXPIRED") };
    }

    const [qr, branch, policy, member, activeSub, openSession, recentOtherBranch, recentFailures] =
      await Promise.all([
        tx.branch_qr_codes.findFirst({
          where: { id: challengeRow.branch_qr_code_id, organization_id: params.organizationId },
          select: { id: true, status: true },
        }),
        tx.branches.findFirst({
          where: { id: challengeRow.branch_id, organization_id: params.organizationId },
          select: {
            id: true,
            name: true,
            status: true,
            timezone: true,
            latitude: true,
            longitude: true,
            geofence_radius_meters: true,
          },
        }),
        getEffectiveAccessPolicy(params.organizationId, challengeRow.branch_id, tx),
        tx.members.findFirst({
          where: { id: params.memberId, organization_id: params.organizationId, deleted_at: null },
          select: { id: true, first_name: true, last_name: true, member_number: true, status: true },
        }),
        tx.membership_subscriptions.findFirst({
          where: {
            organization_id: params.organizationId,
            member_id: params.memberId,
            status: "active",
            payment_status: "completed",
          },
          orderBy: { end_date: "desc" },
          select: {
            id: true,
            status: true,
            end_date: true,
            membership_plans: { select: { name: true } },
          },
        }),
        tx.attendance_records.findFirst({
          where: {
            organization_id: params.organizationId,
            member_id: params.memberId,
            status: "open",
            check_out_at: null,
          },
          select: { id: true },
        }),
        tx.attendance_records.findFirst({
          where: {
            organization_id: params.organizationId,
            member_id: params.memberId,
            branch_id: { not: challengeRow.branch_id },
            check_in_at: { gte: new Date(now.getTime() - 30 * 60_000) },
          },
          select: { id: true },
        }),
        tx.self_checkin_attempts.count({
          where: {
            organization_id: params.organizationId,
            member_id: params.memberId,
            verification_result: "rejected",
            created_at: { gte: new Date(now.getTime() - 15 * 60_000) },
          },
        }),
      ]);

    if (!qr || qr.status !== "active") {
      return { outcome: "denied", denial: makeDenial("BRANCH_QR_REVOKED") };
    }
    if (!branch || branch.status !== "active") {
      return { outcome: "denied", denial: makeDenial("BRANCH_INACTIVE") };
    }
    if (!member || member.status !== "active") {
      return { outcome: "denied", denial: makeDenial("INACTIVE_MEMBER") };
    }
    if (openSession) {
      return { outcome: "denied", denial: makeDenial("ALREADY_CHECKED_IN") };
    }

    // Mark challenge consumed now (single-use)
    await tx.self_checkin_challenges.update({
      where: { id: challengeRow.id },
      data: { consumed_at: now },
    });

    const presence = evaluatePresence({
      mode: policy.selfCheckinVerificationMode,
      branchLat: branch.latitude !== null ? Number(branch.latitude) : null,
      branchLng: branch.longitude !== null ? Number(branch.longitude) : null,
      geofenceRadiusMeters: branch.geofence_radius_meters,
      maxGpsAccuracyMeters: policy.selfCheckinMaxGpsAccuracyM,
      gps: params.gps,
      clientIp: params.clientIp ?? null,
      allowedPublicCidrs: policy.allowedPublicCidrs,
      recentDifferentBranchCheckin: Boolean(recentOtherBranch),
      recentFailedAttempts: recentFailures,
    });

    const effectiveTz = policy.attendanceTimezone || branch.timezone || "UTC";
    const branchToday = todayInTimezone(effectiveTz, now);
    const memberDto = {
      fullName: `${member.first_name} ${member.last_name}`.trim(),
      memberNumber: member.member_number,
    };
    const subDto = activeSub
      ? {
          planName: activeSub.membership_plans.name,
          status: activeSub.status,
          endDate: toIsoDateString(activeSub.end_date),
          remainingDays: computeRemainingDays(toIsoDateString(activeSub.end_date), branchToday),
        }
      : null;

    if (presence.verificationResult === "rejected") {
      const code = presence.reasonCode ?? "OUTSIDE_GEOFENCE";
      const meta = DENIAL_REASON_CATALOG[code];
      const attempt = await tx.membership_access_attempts.create({
        data: {
          organization_id: params.organizationId,
          branch_id: branch.id,
          member_id: member.id,
          subscription_id: activeSub?.id ?? null,
          entry_method: "member_self_check_in",
          action: "check_in",
          access_result: "denied",
          decision: "DENIED",
          denial_reason_code: meta.legacyCode,
          denial_reason_message: meta.messageEn,
          denial_reason_message_ar: meta.messageAr,
          recorded_by: params.actorUserId,
          request_id: reqId,
          idempotency_key: params.idempotencyKey,
        },
      });
      await tx.self_checkin_attempts.create({
        data: {
          organization_id: params.organizationId,
          branch_id: branch.id,
          member_id: member.id,
          challenge_id: challengeRow.id,
          access_attempt_id: attempt.id,
          branch_qr_code_id: qr.id,
          verification_method: presence.verificationMethod,
          verification_result: "rejected",
          within_geofence: presence.withinGeofence,
          distance_meters: presence.distanceMeters,
          accuracy_meters: presence.accuracyMeters,
          risk_flags: presence.riskFlags,
          denial_reason_code: code,
        },
      });
      return {
        outcome: "denied",
        verificationMethod: presence.verificationMethod,
        verificationResult: "rejected",
        distanceMeters: presence.distanceMeters,
        member: memberDto,
        branch: { name: branch.name },
        subscription: subDto,
        denial: makeDenial(code),
      };
    }

    if (presence.verificationResult === "pending_review") {
      const code = presence.reasonCode ?? "GPS_UNAVAILABLE";
      const meta = DENIAL_REASON_CATALOG[code];
      const expiresAt = new Date(now.getTime() + policy.selfCheckinPendingExpiryMinutes * 60_000);

      const attempt = await tx.membership_access_attempts.create({
        data: {
          organization_id: params.organizationId,
          branch_id: branch.id,
          member_id: member.id,
          subscription_id: activeSub?.id ?? null,
          entry_method: "member_self_check_in",
          action: "check_in",
          access_result: "denied",
          decision: "MANUAL_REVIEW_REQUIRED",
          denial_reason_code: meta.legacyCode,
          denial_reason_message: meta.messageEn,
          denial_reason_message_ar: meta.messageAr,
          recorded_by: params.actorUserId,
          request_id: reqId,
          idempotency_key: params.idempotencyKey,
        },
      });

      await tx.self_checkin_attempts.create({
        data: {
          organization_id: params.organizationId,
          branch_id: branch.id,
          member_id: member.id,
          challenge_id: challengeRow.id,
          access_attempt_id: attempt.id,
          branch_qr_code_id: qr.id,
          verification_method: presence.verificationMethod,
          verification_result: "pending_review",
          within_geofence: presence.withinGeofence,
          distance_meters: presence.distanceMeters,
          accuracy_meters: presence.accuracyMeters,
          risk_flags: presence.riskFlags,
          denial_reason_code: code,
        },
      });

      const pendingReq = await tx.self_checkin_requests.create({
        data: {
          organization_id: params.organizationId,
          branch_id: branch.id,
          member_id: member.id,
          subscription_id: activeSub?.id ?? null,
          challenge_id: challengeRow.id,
          access_attempt_id: attempt.id,
          status: "pending",
          reason_code: code,
          reason_message: meta.messageEn,
          distance_meters: presence.distanceMeters,
          accuracy_meters: presence.accuracyMeters,
          risk_flags: presence.riskFlags,
          expires_at: expiresAt,
        },
      });

      await logAuditEvent(
        {
          organizationId: params.organizationId,
          branchId: branch.id,
          actorUserId: params.actorUserId,
          action: "attendance.self_check_in_pending_review",
          entityType: "self_checkin_request",
          entityId: pendingReq.id,
          ...params.requestMeta,
        },
        tx,
      );

      return {
        outcome: "pending_review",
        requestId: pendingReq.id,
        expiresAt: expiresAt.toISOString(),
        verificationMethod: presence.verificationMethod,
        verificationResult: "pending_review",
        distanceMeters: presence.distanceMeters,
        member: memberDto,
        branch: { name: branch.name },
        subscription: subDto,
        denial: makeDenial("PENDING_RECEPTION_REVIEW"),
        broadcast: "review_requested",
        branchId: branch.id,
        entityId: pendingReq.id,
      };
    }

    // Verified or soft_fallback => record confirmed attendance atomically!
    const attempt = await tx.membership_access_attempts.create({
      data: {
        organization_id: params.organizationId,
        branch_id: branch.id,
        member_id: member.id,
        subscription_id: activeSub?.id ?? null,
        entry_method: "member_self_check_in",
        action: "check_in",
        access_result: "allowed",
        decision: "ALLOWED",
        recorded_by: params.actorUserId,
        request_id: reqId,
        idempotency_key: params.idempotencyKey,
      },
    });

    const attendance = await tx.attendance_records.create({
      data: {
        organization_id: params.organizationId,
        branch_id: branch.id,
        member_id: member.id,
        subscription_id: activeSub?.id ?? null,
        access_attempt_id: attempt.id,
        entry_method: "member_self_check_in",
        status: "open",
        attendance_date: isoDateToUtcDate(branchToday),
        check_in_at: now,
        recorded_by: params.actorUserId,
        idempotency_key: params.idempotencyKey,
      },
    });

    await tx.self_checkin_attempts.create({
      data: {
        organization_id: params.organizationId,
        branch_id: branch.id,
        member_id: member.id,
        challenge_id: challengeRow.id,
        access_attempt_id: attempt.id,
        branch_qr_code_id: qr.id,
        verification_method: presence.verificationMethod,
        verification_result: presence.verificationResult,
        within_geofence: presence.withinGeofence,
        distance_meters: presence.distanceMeters,
        accuracy_meters: presence.accuracyMeters,
        risk_flags: presence.riskFlags,
      },
    });

    await logAuditEvent(
      {
        organizationId: params.organizationId,
        branchId: branch.id,
        actorUserId: params.actorUserId,
        action: "attendance.member_self_check_in",
        entityType: "attendance_record",
        entityId: attendance.id,
        ...params.requestMeta,
      },
      tx,
    );

    return {
      outcome: "checked_in",
      attendanceId: attendance.id,
      checkInAt: attendance.check_in_at.toISOString(),
      verificationMethod: presence.verificationMethod,
      verificationResult: presence.verificationResult,
      distanceMeters: presence.distanceMeters,
      member: memberDto,
      branch: { name: branch.name },
      subscription: subDto,
      broadcast: "checked_in",
      branchId: branch.id,
      entityId: attendance.id,
    };
  });

  if (txResult.broadcast && txResult.branchId) {
    void publishAttendanceEvent({
      event:
        txResult.broadcast === "checked_in"
          ? "attendance.checked_in"
          : "self_checkin.review_requested",
      organizationId: params.organizationId,
      branchId: txResult.branchId,
      entityId: txResult.entityId ?? null,
      decision: txResult.broadcast === "checked_in" ? "ALLOWED" : "MANUAL_REVIEW_REQUIRED",
      serverTimestamp: now.toISOString(),
    });
  }

  return {
    outcome: txResult.outcome,
    attendanceId: txResult.attendanceId,
    requestId: txResult.requestId,
    checkInAt: txResult.checkInAt,
    expiresAt: txResult.expiresAt,
    verificationMethod: txResult.verificationMethod,
    verificationResult: txResult.verificationResult,
    distanceMeters: txResult.distanceMeters,
    member: txResult.member,
    branch: txResult.branch,
    subscription: txResult.subscription,
    denial: txResult.denial,
  };
}

export async function confirmSelfCheckOut(params: {
  organizationId: string;
  memberId: string;
  actorUserId: string;
  attendanceId: string;
  requestMeta?: { ipAddress?: string | null; userAgent?: string | null; requestId?: string | null };
}): Promise<{ attendanceId: string; checkOutAt: string; branchName: string }> {
  const prisma = getPrisma();
  const now = new Date();

  const updated = await prisma.$transaction(async (tx) => {
    const rec = await tx.attendance_records.findFirst({
      where: {
        id: params.attendanceId,
        organization_id: params.organizationId,
        member_id: params.memberId,
        status: "open",
        check_out_at: null,
      },
      include: { branches: { select: { name: true } } },
    });
    if (!rec) {
      throw AppError.notFound("Open attendance session");
    }

    const saved = await tx.attendance_records.update({
      where: { id: rec.id },
      data: {
        status: "completed",
        check_out_at: now,
        check_out_method: "member_self_check_out",
        checked_out_by: params.actorUserId,
      },
    });

    await logAuditEvent(
      {
        organizationId: params.organizationId,
        branchId: rec.branch_id,
        actorUserId: params.actorUserId,
        action: "attendance.member_self_check_out",
        entityType: "attendance_record",
        entityId: rec.id,
        ...params.requestMeta,
      },
      tx,
    );

    return {
      attendanceId: saved.id,
      branchId: rec.branch_id,
      branchName: rec.branches.name,
      checkOutAt: (saved.check_out_at ?? now).toISOString(),
    };
  });

  void publishAttendanceEvent({
    event: "attendance.checked_out",
    organizationId: params.organizationId,
    branchId: updated.branchId,
    entityId: updated.attendanceId,
    decision: "ALLOWED",
    serverTimestamp: now.toISOString(),
  });

  return {
    attendanceId: updated.attendanceId,
    checkOutAt: updated.checkOutAt,
    branchName: updated.branchName,
  };
}

export async function reviewSelfCheckinRequest(params: {
  organizationId: string;
  requestId: string;
  reviewerUserId: string;
  decision: "approve" | "reject";
  notes?: string | null;
  requestMeta?: { ipAddress?: string | null; userAgent?: string | null; requestId?: string | null };
}): Promise<{ id: string; status: "approved" | "rejected"; attendanceId: string | null; branchId: string }> {
  const prisma = getPrisma();
  const now = new Date();

  const result = await prisma.$transaction(async (tx) => {
    const req = await tx.self_checkin_requests.findFirst({
      where: { id: params.requestId, organization_id: params.organizationId },
      include: {
        branches: { select: { name: true, timezone: true } },
        members: { select: { user_id: true, first_name: true, last_name: true } },
      },
    });
    if (!req) throw AppError.notFound("Self check-in request");
    if (req.status !== "pending") {
      throw AppError.conflict(`Request has already been ${req.status}.`);
    }
    if (req.expires_at.getTime() < now.getTime()) {
      await tx.self_checkin_requests.update({
        where: { id: req.id },
        data: { status: "expired" },
      });
      throw AppError.conflict("This check-in request has expired.");
    }

    if (params.decision === "reject") {
      await tx.self_checkin_requests.update({
        where: { id: req.id },
        data: {
          status: "rejected",
          reviewed_by: params.reviewerUserId,
          reviewed_at: now,
          review_notes: params.notes?.trim() || null,
        },
      });
      await tx.notifications.create({
        data: {
          organization_id: params.organizationId,
          branch_id: req.branch_id,
          definition_code: "self_checkin.rejected",
          member_id: req.member_id,
          recipient_user_id: req.members.user_id,
          entity_type: "self_checkin_request",
          entity_id: req.id,
          channel: "in_app",
          dedupe_key: `self_checkin.rejected:${req.id}`,
          status: "queued",
          payload: { branch_name: req.branches.name },
        },
      });
      await logAuditEvent(
        {
          organizationId: params.organizationId,
          branchId: req.branch_id,
          actorUserId: params.reviewerUserId,
          action: "attendance.self_check_in_rejected",
          entityType: "self_checkin_request",
          entityId: req.id,
          ...params.requestMeta,
        },
        tx,
      );
      return { id: req.id, status: "rejected" as const, attendanceId: null, branchId: req.branch_id };
    }

    // Approve: lock member and promote atomically to confirmed attendance_records
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${params.organizationId + ":" + req.member_id}))`;
    const openSession = await tx.attendance_records.findFirst({
      where: {
        organization_id: params.organizationId,
        member_id: req.member_id,
        status: "open",
        check_out_at: null,
      },
      select: { id: true },
    });
    if (openSession) {
      throw AppError.conflict("Member already has an active open attendance session.");
    }

    const attempt = await tx.membership_access_attempts.create({
      data: {
        organization_id: params.organizationId,
        branch_id: req.branch_id,
        member_id: req.member_id,
        subscription_id: req.subscription_id,
        entry_method: "member_self_check_in",
        action: "check_in",
        access_result: "allowed",
        decision: "ALLOWED",
        override_reason: params.notes?.trim() || "Approved from reception self check-in queue",
        recorded_by: params.reviewerUserId,
        request_id: params.requestMeta?.requestId ?? randomUUID(),
      },
    });

    const branchToday = todayInTimezone(req.branches.timezone || "UTC", now);
    const attendance = await tx.attendance_records.create({
      data: {
        organization_id: params.organizationId,
        branch_id: req.branch_id,
        member_id: req.member_id,
        subscription_id: req.subscription_id,
        access_attempt_id: attempt.id,
        entry_method: "member_self_check_in",
        status: "open",
        attendance_date: isoDateToUtcDate(branchToday),
        check_in_at: now,
        recorded_by: params.reviewerUserId,
        notes: params.notes?.trim() || "Approved from GPS fallback review queue",
      },
    });

    await tx.self_checkin_attempts.create({
      data: {
        organization_id: params.organizationId,
        branch_id: req.branch_id,
        member_id: req.member_id,
        challenge_id: req.challenge_id,
        access_attempt_id: attempt.id,
        verification_method: "reception_approved",
        verification_result: "verified",
        distance_meters: req.distance_meters,
        accuracy_meters: req.accuracy_meters,
        risk_flags: (Array.isArray(req.risk_flags) ? req.risk_flags : []) as PresenceRiskFlag[],
      },
    });

    await tx.self_checkin_requests.update({
      where: { id: req.id },
      data: {
        status: "approved",
        attendance_record_id: attendance.id,
        reviewed_by: params.reviewerUserId,
        reviewed_at: now,
        review_notes: params.notes?.trim() || null,
      },
    });

    await tx.notifications.create({
      data: {
        organization_id: params.organizationId,
        branch_id: req.branch_id,
        definition_code: "self_checkin.approved",
        member_id: req.member_id,
        recipient_user_id: req.members.user_id,
        entity_type: "attendance_record",
        entity_id: attendance.id,
        channel: "in_app",
        dedupe_key: `self_checkin.approved:${req.id}`,
        status: "queued",
        payload: { branch_name: req.branches.name },
      },
    });

    await logAuditEvent(
      {
        organizationId: params.organizationId,
        branchId: req.branch_id,
        actorUserId: params.reviewerUserId,
        action: "attendance.self_check_in_approved",
        entityType: "attendance_record",
        entityId: attendance.id,
        ...params.requestMeta,
      },
      tx,
    );

    return {
      id: req.id,
      status: "approved" as const,
      attendanceId: attendance.id,
      branchId: req.branch_id,
    };
  });

  void publishAttendanceEvent({
    event: result.status === "approved" ? "attendance.checked_in" : "self_checkin.review_resolved",
    organizationId: params.organizationId,
    branchId: result.branchId,
    entityId: result.attendanceId ?? result.id,
    decision: result.status === "approved" ? "ALLOWED" : "DENIED",
    serverTimestamp: now.toISOString(),
  });

  return result;
}
