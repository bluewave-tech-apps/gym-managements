import { AppError } from "@/lib/errors";
import { getPrisma } from "@/server/db/client";
import { logAuditEvent } from "@/server/lib/audit";
import type { Prisma } from "@/server/db/generated/prisma/client";

export type SelfCheckinVerificationMode = "frictionless" | "balanced" | "strict";

export interface EffectiveAccessPolicy {
  organizationId: string;
  branchId: string | null;
  isBranchOverride: boolean;
  attendanceEnabled: boolean;
  qrCheckinEnabled: boolean;
  allowStaticQr: boolean;
  allowDynamicQr: boolean;
  dynamicQrTtlSeconds: number;
  requireActiveSubscription: boolean;
  blockFrozenSubscriptions: boolean;
  blockExpiredSubscriptions: boolean;
  duplicateEntryPolicy: "block_open_session" | "warn" | "allow";
  duplicateWindowMinutes: number;
  qrTtlMinutes: number | null;
  manualCheckinEnabled: boolean;
  manualCheckoutEnabled: boolean;
  requireCheckout: boolean;
  autoCheckoutEnabled: boolean;
  autoCheckoutAfterHours: number;
  enforceDeviceAuth: boolean;
  allowMultipleOpenSessions: boolean;
  staleSessionWarningHours: number;
  attendanceTimezone: string | null;
  failedAttemptAlertThreshold: number;
  failedAttemptWindowMinutes: number;
  selfCheckinEnabled: boolean;
  selfCheckinVerificationMode: SelfCheckinVerificationMode;
  selfCheckinChallengeTtlSeconds: number;
  selfCheckinMaxGpsAccuracyM: number;
  selfCheckinCooldownMinutes: number;
  selfCheckinAllowCheckoutToggle: boolean;
  selfCheckinPendingExpiryMinutes: number;
  allowedPublicCidrs: string[];
  orgMultiBranchMode: "all_branches" | "home_branch_only" | "selected_branches";
  updatedAt: string | null;
}

export const DEFAULT_ACCESS_POLICY: Omit<EffectiveAccessPolicy, "organizationId" | "branchId" | "isBranchOverride" | "updatedAt"> = {
  attendanceEnabled: true,
  qrCheckinEnabled: true,
  allowStaticQr: true,
  allowDynamicQr: true,
  dynamicQrTtlSeconds: 60,
  requireActiveSubscription: true,
  blockFrozenSubscriptions: true,
  blockExpiredSubscriptions: true,
  duplicateEntryPolicy: "block_open_session",
  duplicateWindowMinutes: 5,
  qrTtlMinutes: null,
  manualCheckinEnabled: true,
  manualCheckoutEnabled: true,
  requireCheckout: false,
  autoCheckoutEnabled: false,
  autoCheckoutAfterHours: 12,
  enforceDeviceAuth: false,
  allowMultipleOpenSessions: false,
  staleSessionWarningHours: 6,
  attendanceTimezone: null,
  failedAttemptAlertThreshold: 5,
  failedAttemptWindowMinutes: 15,
  selfCheckinEnabled: true,
  selfCheckinVerificationMode: "balanced",
  selfCheckinChallengeTtlSeconds: 120,
  selfCheckinMaxGpsAccuracyM: 100,
  selfCheckinCooldownMinutes: 120,
  selfCheckinAllowCheckoutToggle: true,
  selfCheckinPendingExpiryMinutes: 30,
  allowedPublicCidrs: [],
  orgMultiBranchMode: "all_branches",
};

const REQUIRED_POLICY_BOOL_COLUMNS = [
  "attendance_enabled",
  "qr_checkin_enabled",
  "allow_static_qr",
  "allow_dynamic_qr",
  "require_active_subscription",
  "block_frozen_subscriptions",
  "block_expired_subscriptions",
  "manual_checkin_enabled",
  "manual_checkout_enabled",
  "require_checkout",
  "auto_checkout_enabled",
  "enforce_device_auth",
  "allow_multiple_open_sessions",
] as const;

const REQUIRED_POLICY_NUMBER_COLUMNS = [
  "dynamic_qr_ttl_seconds",
  "duplicate_window_minutes",
  "auto_checkout_after_hours",
  "stale_session_warning_hours",
  "failed_attempt_alert_threshold",
  "failed_attempt_window_minutes",
] as const;

const VALID_DUPLICATE_POLICIES = new Set(["block_open_session", "warn", "allow"]);

function assertCompletePolicyRow(row: Record<string, unknown>): void {
  const invalidFields: string[] = [];

  for (const col of REQUIRED_POLICY_BOOL_COLUMNS) {
    if (typeof row[col] !== "boolean") invalidFields.push(col);
  }
  for (const col of REQUIRED_POLICY_NUMBER_COLUMNS) {
    const v = row[col];
    if (typeof v !== "number" || !Number.isFinite(v)) invalidFields.push(col);
  }
  if (typeof row.duplicate_entry_policy !== "string" || !VALID_DUPLICATE_POLICIES.has(row.duplicate_entry_policy)) {
    invalidFields.push("duplicate_entry_policy");
  }
  if (row.attendance_timezone !== null && typeof row.attendance_timezone !== "string") {
    invalidFields.push("attendance_timezone");
  }
  if (row.qr_ttl_minutes !== null && (typeof row.qr_ttl_minutes !== "number" || !Number.isFinite(row.qr_ttl_minutes))) {
    invalidFields.push("qr_ttl_minutes");
  }

  if (invalidFields.length > 0) {
    throw AppError.internal(
      `Access policy schema is out of sync (missing or invalid: ${invalidFields.join(", ")}). Ensure database migrations are applied, Prisma client is regenerated, and the server is restarted.`,
    );
  }
}

export function mapPolicyRow(
  orgId: string,
  row: {
    branch_id: string | null;
    attendance_enabled: boolean;
    qr_checkin_enabled: boolean;
    allow_static_qr: boolean;
    allow_dynamic_qr: boolean;
    dynamic_qr_ttl_seconds: number;
    require_active_subscription: boolean;
    block_frozen_subscriptions: boolean;
    block_expired_subscriptions: boolean;
    duplicate_entry_policy: string;
    duplicate_window_minutes: number;
    qr_ttl_minutes: number | null;
    manual_checkin_enabled: boolean;
    manual_checkout_enabled: boolean;
    require_checkout: boolean;
    auto_checkout_enabled: boolean;
    auto_checkout_after_hours: number;
    enforce_device_auth: boolean;
    allow_multiple_open_sessions: boolean;
    stale_session_warning_hours: number;
    attendance_timezone: string | null;
    failed_attempt_alert_threshold: number;
    failed_attempt_window_minutes: number;
    self_checkin_enabled?: boolean;
    self_checkin_verification_mode?: string;
    self_checkin_challenge_ttl_seconds?: number;
    self_checkin_max_gps_accuracy_m?: number;
    self_checkin_cooldown_minutes?: number;
    self_checkin_allow_checkout_toggle?: boolean;
    self_checkin_pending_expiry_minutes?: number;
    allowed_public_cidrs?: string[];
    updated_at: Date;
  } | null,
  orgMultiBranchMode: "all_branches" | "home_branch_only" | "selected_branches",
  isBranchOverride: boolean,
): EffectiveAccessPolicy {
  if (!row) {
    return {
      organizationId: orgId,
      branchId: null,
      isBranchOverride: false,
      ...DEFAULT_ACCESS_POLICY,
      orgMultiBranchMode,
      updatedAt: null,
    };
  }
  assertCompletePolicyRow(row as unknown as Record<string, unknown>);
  return {
    organizationId: orgId,
    branchId: row.branch_id,
    isBranchOverride,
    attendanceEnabled: row.attendance_enabled,
    qrCheckinEnabled: row.qr_checkin_enabled,
    allowStaticQr: row.allow_static_qr,
    allowDynamicQr: row.allow_dynamic_qr,
    dynamicQrTtlSeconds: row.dynamic_qr_ttl_seconds,
    requireActiveSubscription: row.require_active_subscription,
    blockFrozenSubscriptions: row.block_frozen_subscriptions,
    blockExpiredSubscriptions: row.block_expired_subscriptions,
    duplicateEntryPolicy: row.duplicate_entry_policy as "block_open_session" | "warn" | "allow",
    duplicateWindowMinutes: row.duplicate_window_minutes,
    qrTtlMinutes: row.qr_ttl_minutes,
    manualCheckinEnabled: row.manual_checkin_enabled,
    manualCheckoutEnabled: row.manual_checkout_enabled,
    requireCheckout: row.require_checkout,
    autoCheckoutEnabled: row.auto_checkout_enabled,
    autoCheckoutAfterHours: row.auto_checkout_after_hours,
    enforceDeviceAuth: row.enforce_device_auth,
    allowMultipleOpenSessions: row.allow_multiple_open_sessions,
    staleSessionWarningHours: row.stale_session_warning_hours,
    attendanceTimezone: row.attendance_timezone,
    failedAttemptAlertThreshold: row.failed_attempt_alert_threshold,
    failedAttemptWindowMinutes: row.failed_attempt_window_minutes,
    selfCheckinEnabled: row.self_checkin_enabled ?? true,
    selfCheckinVerificationMode:
      row.self_checkin_verification_mode === "frictionless" ||
      row.self_checkin_verification_mode === "strict"
        ? row.self_checkin_verification_mode
        : "balanced",
    selfCheckinChallengeTtlSeconds: row.self_checkin_challenge_ttl_seconds ?? 120,
    selfCheckinMaxGpsAccuracyM: row.self_checkin_max_gps_accuracy_m ?? 100,
    selfCheckinCooldownMinutes: row.self_checkin_cooldown_minutes ?? 120,
    selfCheckinAllowCheckoutToggle: row.self_checkin_allow_checkout_toggle ?? true,
    selfCheckinPendingExpiryMinutes: row.self_checkin_pending_expiry_minutes ?? 30,
    allowedPublicCidrs: Array.isArray(row.allowed_public_cidrs) ? row.allowed_public_cidrs : [],
    orgMultiBranchMode,
    updatedAt: row.updated_at.toISOString(),
  };
}

/**
 * Resolves the authoritative access policy for a branch (branch override > org default > safe defaults).
 */
export async function getEffectiveAccessPolicy(
  orgId: string,
  branchId: string | null = null,
  db: Prisma.TransactionClient | ReturnType<typeof getPrisma> = getPrisma(),
): Promise<EffectiveAccessPolicy> {
  const [rows, settings] = await Promise.all([
    db.access_policies.findMany({
      where: {
        organization_id: orgId,
        OR: branchId ? [{ branch_id: null }, { branch_id: branchId }] : [{ branch_id: null }],
      },
    }),
    db.membership_settings.findUnique({
      where: { organization_id: orgId },
      select: { multi_branch_access_mode: true },
    }),
  ]);

  const orgMultiBranchMode = (settings?.multi_branch_access_mode ?? "all_branches") as
    | "all_branches"
    | "home_branch_only"
    | "selected_branches";

  const branchRow = branchId ? rows.find((r) => r.branch_id === branchId) ?? null : null;
  const orgRow = rows.find((r) => r.branch_id === null) ?? null;

  if (branchRow) {
    return mapPolicyRow(orgId, branchRow, orgMultiBranchMode, true);
  }
  return mapPolicyRow(orgId, orgRow, orgMultiBranchMode, false);
}

export interface UpsertAccessPolicyInput {
  organizationId: string;
  branchId?: string | null;
  actorUserId: string;
  attendanceEnabled: boolean;
  qrCheckinEnabled: boolean;
  allowStaticQr: boolean;
  allowDynamicQr: boolean;
  dynamicQrTtlSeconds: number;
  requireActiveSubscription: boolean;
  blockFrozenSubscriptions: boolean;
  blockExpiredSubscriptions: boolean;
  duplicateEntryPolicy: "block_open_session" | "warn" | "allow";
  duplicateWindowMinutes: number;
  qrTtlMinutes?: number | null;
  manualCheckinEnabled: boolean;
  manualCheckoutEnabled: boolean;
  requireCheckout: boolean;
  autoCheckoutEnabled: boolean;
  autoCheckoutAfterHours: number;
  enforceDeviceAuth: boolean;
  allowMultipleOpenSessions: boolean;
  staleSessionWarningHours: number;
  attendanceTimezone?: string | null;
  failedAttemptAlertThreshold: number;
  failedAttemptWindowMinutes: number;
  selfCheckinEnabled?: boolean;
  selfCheckinVerificationMode?: SelfCheckinVerificationMode;
  selfCheckinChallengeTtlSeconds?: number;
  selfCheckinMaxGpsAccuracyM?: number;
  selfCheckinCooldownMinutes?: number;
  selfCheckinAllowCheckoutToggle?: boolean;
  selfCheckinPendingExpiryMinutes?: number;
  allowedPublicCidrs?: string[];
  requestMeta?: { ipAddress?: string | null; userAgent?: string | null; requestId?: string | null };
}

export async function upsertAccessPolicy(input: UpsertAccessPolicyInput): Promise<EffectiveAccessPolicy> {
  const prisma = getPrisma();
  const branchId = input.branchId ?? null;

  if (branchId) {
    const branch = await prisma.branches.findFirst({
      where: { id: branchId, organization_id: input.organizationId },
      select: { id: true },
    });
    if (!branch) throw AppError.notFound("Branch");
  }

  // Validate timezone if specified
  if (input.attendanceTimezone && input.attendanceTimezone.trim().length > 0) {
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: input.attendanceTimezone.trim() });
    } catch {
      throw AppError.validation(`Invalid IANA timezone: ${input.attendanceTimezone}`);
    }
  }

  const data = {
    attendance_enabled: input.attendanceEnabled,
    qr_checkin_enabled: input.qrCheckinEnabled,
    allow_static_qr: input.allowStaticQr,
    allow_dynamic_qr: input.allowDynamicQr,
    dynamic_qr_ttl_seconds: input.dynamicQrTtlSeconds,
    require_active_subscription: input.requireActiveSubscription,
    block_frozen_subscriptions: input.blockFrozenSubscriptions,
    block_expired_subscriptions: input.blockExpiredSubscriptions,
    duplicate_entry_policy: input.duplicateEntryPolicy,
    duplicate_window_minutes: input.duplicateWindowMinutes,
    qr_ttl_minutes: input.qrTtlMinutes ?? null,
    manual_checkin_enabled: input.manualCheckinEnabled,
    manual_checkout_enabled: input.manualCheckoutEnabled,
    require_checkout: input.requireCheckout,
    auto_checkout_enabled: input.autoCheckoutEnabled,
    auto_checkout_after_hours: input.autoCheckoutAfterHours,
    enforce_device_auth: input.enforceDeviceAuth,
    allow_multiple_open_sessions: input.allowMultipleOpenSessions,
    stale_session_warning_hours: input.staleSessionWarningHours,
    attendance_timezone: input.attendanceTimezone?.trim() || null,
    failed_attempt_alert_threshold: input.failedAttemptAlertThreshold,
    failed_attempt_window_minutes: input.failedAttemptWindowMinutes,
    ...(input.selfCheckinEnabled !== undefined
      ? { self_checkin_enabled: input.selfCheckinEnabled }
      : {}),
    ...(input.selfCheckinVerificationMode !== undefined
      ? { self_checkin_verification_mode: input.selfCheckinVerificationMode }
      : {}),
    ...(input.selfCheckinChallengeTtlSeconds !== undefined
      ? { self_checkin_challenge_ttl_seconds: input.selfCheckinChallengeTtlSeconds }
      : {}),
    ...(input.selfCheckinMaxGpsAccuracyM !== undefined
      ? { self_checkin_max_gps_accuracy_m: input.selfCheckinMaxGpsAccuracyM }
      : {}),
    ...(input.selfCheckinCooldownMinutes !== undefined
      ? { self_checkin_cooldown_minutes: input.selfCheckinCooldownMinutes }
      : {}),
    ...(input.selfCheckinAllowCheckoutToggle !== undefined
      ? { self_checkin_allow_checkout_toggle: input.selfCheckinAllowCheckoutToggle }
      : {}),
    ...(input.selfCheckinPendingExpiryMinutes !== undefined
      ? { self_checkin_pending_expiry_minutes: input.selfCheckinPendingExpiryMinutes }
      : {}),
    ...(input.allowedPublicCidrs !== undefined
      ? { allowed_public_cidrs: input.allowedPublicCidrs }
      : {}),
    updated_by: input.actorUserId,
  };

  return prisma.$transaction(async (tx) => {
    const existing = await tx.access_policies.findFirst({
      where: { organization_id: input.organizationId, branch_id: branchId },
    });

    const saved = existing
      ? await tx.access_policies.update({ where: { id: existing.id }, data })
      : await tx.access_policies.create({
          data: { organization_id: input.organizationId, branch_id: branchId, ...data },
        });

    await logAuditEvent(
      {
        organizationId: input.organizationId,
        branchId,
        actorUserId: input.actorUserId,
        action: "access_policies.updated",
        entityType: "access_policy",
        entityId: saved.id,
        ...input.requestMeta,
      },
      tx,
    );

    const settings = await tx.membership_settings.findUnique({
      where: { organization_id: input.organizationId },
      select: { multi_branch_access_mode: true },
    });

    return mapPolicyRow(
      input.organizationId,
      saved,
      (settings?.multi_branch_access_mode ?? "all_branches") as
        | "all_branches"
        | "home_branch_only"
        | "selected_branches",
      Boolean(branchId),
    );
  });
}

export async function deleteBranchAccessPolicyOverride(
  orgId: string,
  branchId: string,
  actorUserId: string,
  requestMeta?: { ipAddress?: string | null; userAgent?: string | null; requestId?: string | null },
): Promise<{ deleted: boolean }> {
  const prisma = getPrisma();
  return prisma.$transaction(async (tx) => {
    const existing = await tx.access_policies.findFirst({
      where: { organization_id: orgId, branch_id: branchId },
    });
    if (!existing) return { deleted: false };

    await tx.access_policies.delete({ where: { id: existing.id } });
    await logAuditEvent(
      {
        organizationId: orgId,
        branchId,
        actorUserId,
        action: "access_policies.override_removed",
        entityType: "access_policy",
        entityId: existing.id,
        ...requestMeta,
      },
      tx,
    );
    return { deleted: true };
  });
}
