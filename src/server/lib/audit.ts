import type { Prisma, PrismaClient } from "@/server/db/generated/prisma/client";
import { getPrisma } from "@/server/db/client";
import { createLogger, redactSensitiveValue } from "@/server/lib/logger";
import { evaluateSecuritySignal } from "@/server/security/alert-evaluator";

const logger = createLogger("audit");

export type SecurityEventType =
  | "login_failed"
  | "login_succeeded"
  | "suspicious_auth"
  | "unauthorized_access"
  | "permission_denied"
  | "account_suspended"
  | "account_reactivated"
  | "org_suspended"
  | "invitation_created"
  | "invitation_accepted"
  | "invitation_resent"
  | "invitation_expired"
  | "invitation_revoked"
  | "invitation_abuse"
  | "employee_approved"
  | "employee_password_reset_initiated"
  | "temp_password_issued"
  | "temp_password_expired"
  | "mfa_reset_by_admin"
  | "role_assigned"
  | "role_revoked"
  | "role_modified"
  | "override_changed"
  | "privilege_escalation_attempt"
  | "self_approval_attempt"
  | "mfa_enrolled"
  | "mfa_disabled"
  | "mfa_challenge_failed"
  | "password_changed"
  | "password_reset"
  | "admin_security_op"
  | "qr_credential_revoked"
  | "qr_credential_issued"
  | "forged_qr_attempt"
  | "access_override_used"
  | "payment_tamper_attempt"
  | "discount_threshold_exceeded"
  | "medical_profile_viewed"
  | "medical_profile_updated"
  | "member_duplicate_overridden"
  | "member_merged"
  | "member_exported"
  | "member_imported"
  | "member_document_downloaded"
  | "entitlement_adjusted"
  | "entitlement_reversed"
  | "guest_pass_invalid_attempt"
  | "guest_pass_replay_attempt"
  | "branch_access_overridden"
  | "branch_access_recalculated"
  | "cancellation_approved"
  | "freeze_approved"
  | "qr_replay_attempt"
  | "qr_credential_regenerated"
  | "unauthorized_device_attempt"
  | "attendance_device_registered"
  | "attendance_device_updated"
  | "attendance_cancelled"
  | "attendance_corrected"
  | "attendance_auto_closed"
  | "bank_transfer_sod_violation"
  | "cash_shift_unauthorized_use"
  | "cash_reconciliation_discrepancy"
  | "cash_adjustment_created"
  | "refund_policy_violation"
  | "duplicate_transfer_reference"
  | "invoice_voided"
  | "financial_export"
  | "scheduling_warning_overridden"
  | "scheduling_capacity_overridden"
  | "scheduling_late_cancel_approved"
  | "scheduling_critical_change_approved"
  | "scheduling_cross_branch_denied"
  | "scheduling_conflict_resolved"
  | "training_assessment_approved"
  | "training_assessment_rejected"
  | "training_program_assigned"
  | "training_program_primary_trainer_changed"
  | "training_workout_corrected"
  | "training_cross_org_denied"
  | "account_lockout"
  | "rate_limit_exceeded"
  | "rate_limit_backend_degraded"
  | "csrf_violation"
  | "critical_app_error";

export type SecuritySeverity = "info" | "low" | "medium" | "high" | "critical";

export interface AuditChangeInput {
  fieldName: string;
  oldValue?: unknown;
  newValue?: unknown;
}

export interface AuditEventInput {
  organizationId?: string | null;
  branchId?: string | null;
  actorUserId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  source?: "backend" | "database_trigger" | "supabase_auth" | "system_job";
  approvalRequestId?: string | null;
  requestId?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  changes?: AuditChangeInput[];
}

export interface SecurityEventInput {
  organizationId?: string | null;
  branchId?: string | null;
  actorUserId?: string | null;
  targetUserId?: string | null;
  eventType: SecurityEventType;
  severity?: SecuritySeverity;
  metadata?: Record<string, unknown>;
  requestId?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
}

function toJsonValue(val: unknown): Prisma.InputJsonValue | undefined {
  if (val === undefined) return undefined;
  return redactSensitiveValue(val) as Prisma.InputJsonValue;
}

/**
 * Write an immutable business audit record (and optional redacted field diffs).
 * Pass a transaction client (`tx`) to guarantee atomicity with business writes.
 */
export async function logAuditEvent(
  input: AuditEventInput,
  db: PrismaClient | Prisma.TransactionClient = getPrisma(),
): Promise<string> {
  const created = await db.audit_logs.create({
    data: {
      organization_id: input.organizationId ?? null,
      branch_id: input.branchId ?? null,
      actor_user_id: input.actorUserId ?? null,
      action: input.action,
      entity_type: input.entityType,
      entity_id: input.entityId ?? null,
      source: input.source ?? "backend",
      approval_request_id: input.approvalRequestId ?? null,
      request_id: input.requestId ?? null,
      ip_address: input.ipAddress ?? null,
      user_agent: input.userAgent?.slice(0, 500) ?? null,
      ...(input.changes && input.changes.length > 0
        ? {
            audit_log_changes: {
              create: input.changes.map((c) => ({
                field_name: c.fieldName,
                old_value: toJsonValue(c.oldValue),
                new_value: toJsonValue(c.newValue),
              })),
            },
          }
        : {}),
    },
    select: { id: true },
  });
  return created.id;
}

/**
 * Write an immutable security event record. Never throws for best-effort
 * logging paths (e.g. failed login), logging structured errors instead.
 */
export async function logSecurityEvent(
  input: SecurityEventInput,
  options?: { db?: PrismaClient | Prisma.TransactionClient; throwOnError?: boolean },
): Promise<void> {
  const db = options?.db ?? getPrisma();
  try {
    await db.security_events.create({
      data: {
        organization_id: input.organizationId ?? null,
        branch_id: input.branchId ?? null,
        actor_user_id: input.actorUserId ?? null,
        target_user_id: input.targetUserId ?? null,
        event_type: input.eventType,
        severity: input.severity ?? "info",
        metadata: (redactSensitiveValue(input.metadata ?? {}) as Prisma.InputJsonValue) ?? {},
        request_id: input.requestId ?? null,
        ip_address: input.ipAddress ?? null,
        user_agent: input.userAgent?.slice(0, 500) ?? null,
      },
    });
    evaluateSecuritySignal({
      eventType: input.eventType,
      severity: input.severity ?? "info",
      organizationId: input.organizationId ?? null,
      branchId: input.branchId ?? null,
      actorUserId: input.actorUserId ?? input.targetUserId ?? null,
      requestId: input.requestId ?? null,
      metadata: input.metadata,
    });
  } catch (err) {
    logger.error("Failed to record security event", {
      eventType: input.eventType,
      error: err instanceof Error ? err.message : "unknown",
    });
    if (options?.throwOnError) throw err;
  }
}
