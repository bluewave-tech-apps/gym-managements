import type { Prisma } from "@/server/db/generated/prisma/client";

export type SchedulingNotificationCode =
  | "class_session.published"
  | "class_session.cancelled"
  | "class_session.rescheduled"
  | "class_session.trainer_changed"
  | "class_session.facility_changed"
  | "class_session.time_changed"
  | "class_session.capacity_changed"
  | "class_schedule.series_changed"
  | "class_schedule.generation_failed";

export interface QueueSchedulingEventInput {
  organizationId: string;
  branchId: string;
  eventType: SchedulingNotificationCode;
  aggregateType: "class_session" | "class_schedule";
  aggregateId: string;
  idempotencyKey: string;
  correlationId?: string | null;
  payload: Record<string, unknown>;
  affectedMemberIds?: string[];
  affectedUserIds?: string[];
}

/**
 * Transactionally writes:
 *  1) an `integration_outbox_events` row (`status = 'pending'`) for downstream Booking / external consumers
 *  2) deduplicated `notifications` rows (`status = 'queued'`) for affected members & staff
 *
 * Never claims a notification was delivered — external delivery belongs to the notification dispatcher.
 */
export async function queueSchedulingDomainEvent(
  tx: Prisma.TransactionClient,
  input: QueueSchedulingEventInput,
): Promise<{ outboxQueued: boolean; notificationsQueued: number }> {
  let outboxQueued = false;
  try {
    await tx.integration_outbox_events.createMany({
      data: [
        {
          organization_id: input.organizationId,
          branch_id: input.branchId,
          event_type: input.eventType,
          aggregate_type: input.aggregateType,
          aggregate_id: input.aggregateId,
          payload: input.payload as Prisma.InputJsonValue,
          status: "pending",
          idempotency_key: input.idempotencyKey,
          correlation_id: input.correlationId ?? null,
        },
      ],
      skipDuplicates: true,
    });
    outboxQueued = true;
  } catch {
    outboxQueued = false;
  }

  const notifRows: Prisma.notificationsCreateManyInput[] = [];
  const memberIds = Array.from(new Set(input.affectedMemberIds ?? []));
  for (const memberId of memberIds) {
    notifRows.push({
      organization_id: input.organizationId,
      branch_id: input.branchId,
      definition_code: input.eventType,
      member_id: memberId,
      recipient_user_id: null,
      entity_type: input.aggregateType,
      entity_id: input.aggregateId,
      channel: "in_app",
      payload: input.payload as Prisma.InputJsonValue,
      dedupe_key: `${input.idempotencyKey}:m:${memberId}`,
      status: "queued",
    });
  }

  const userIds = Array.from(new Set(input.affectedUserIds ?? []));
  for (const userId of userIds) {
    notifRows.push({
      organization_id: input.organizationId,
      branch_id: input.branchId,
      definition_code: input.eventType,
      member_id: null,
      recipient_user_id: userId,
      entity_type: input.aggregateType,
      entity_id: input.aggregateId,
      channel: "in_app",
      payload: input.payload as Prisma.InputJsonValue,
      dedupe_key: `${input.idempotencyKey}:u:${userId}`,
      status: "queued",
    });
  }

  if (notifRows.length === 0) {
    return { outboxQueued, notificationsQueued: 0 };
  }

  const res = await tx.notifications.createMany({
    data: notifRows,
    skipDuplicates: true,
  });

  return { outboxQueued, notificationsQueued: res.count };
}
