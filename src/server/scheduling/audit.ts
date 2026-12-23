import type { Prisma } from "@/server/db/generated/prisma/client";
import { logAuditEvent } from "@/server/lib/audit";
import type { BookingImpactPolicy, FieldChangeEntry, ModificationScope } from "./types";

export interface ScheduleChangeLogInput {
  organizationId: string;
  branchId?: string | null;
  scheduleId?: string | null;
  sessionId?: string | null;
  entityType:
    | "series"
    | "session"
    | "exception"
    | "trainer_assignment"
    | "facility_assignment"
    | "conflict"
    | "settings";
  action: string;
  changeScope?: ModificationScope | null;
  fieldChanges?: FieldChangeEntry[];
  affectedSessionIds?: string[];
  bookingImpactPolicy?: BookingImpactPolicy | null;
  affectedBookingCount?: number;
  reason?: string | null;
  approvalRequestId?: string | null;
  actorUserId?: string | null;
  requestId?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
}

/**
 * Dual-writes schedule mutations to:
 *  1) immutable `public.class_schedule_change_logs` (rich series/scope/booking-impact history)
 *  2) global immutable `public.audit_logs` + `public.audit_log_changes`
 */
export async function recordScheduleChange(
  tx: Prisma.TransactionClient,
  input: ScheduleChangeLogInput,
): Promise<void> {
  const changes = input.fieldChanges ?? [];

  await tx.class_schedule_change_logs.create({
    data: {
      organization_id: input.organizationId,
      branch_id: input.branchId ?? null,
      schedule_id: input.scheduleId ?? null,
      session_id: input.sessionId ?? null,
      entity_type: input.entityType,
      action: input.action,
      change_scope: input.changeScope ?? null,
      field_changes: changes as unknown as Prisma.InputJsonValue,
      affected_session_ids: input.affectedSessionIds ?? [],
      booking_impact_policy: input.bookingImpactPolicy ?? null,
      affected_booking_count: input.affectedBookingCount ?? 0,
      reason: input.reason ?? null,
      approval_request_id: input.approvalRequestId ?? null,
      actor_user_id: input.actorUserId ?? null,
      request_id: input.requestId ?? null,
    },
  });

  await logAuditEvent(
    {
      organizationId: input.organizationId,
      branchId: input.branchId ?? null,
      actorUserId: input.actorUserId ?? null,
      action: input.action,
      entityType: `class_schedule_${input.entityType}`,
      entityId: input.sessionId ?? input.scheduleId ?? null,
      approvalRequestId: input.approvalRequestId ?? null,
      requestId: input.requestId ?? null,
      ipAddress: input.ipAddress ?? null,
      userAgent: input.userAgent ?? null,
      changes: changes.map((c) => ({
        fieldName: c.field,
        oldValue: c.oldValue,
        newValue: c.newValue,
      })),
    },
    tx,
  );
}

export function diffObjects(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
  keys: readonly string[],
): FieldChangeEntry[] {
  const entries: FieldChangeEntry[] = [];
  for (const key of keys) {
    const oldVal = before[key] ?? null;
    const newVal = after[key] ?? null;
    if (JSON.stringify(oldVal) !== JSON.stringify(newVal)) {
      entries.push({ field: key, oldValue: oldVal, newValue: newVal });
    }
  }
  return entries;
}
