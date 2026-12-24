import type { Prisma } from "@/server/db/generated/prisma/client";
import { getSupabaseAdmin } from "@/server/supabase/admin";
import { createLogger } from "@/server/lib/logger";

const logger = createLogger("training-notifications");

export interface TrainingNotificationEvent {
  organizationId: string;
  branchId?: string | null;
  definitionCode: string;
  entityType: string;
  entityId: string;
  recipientUserId?: string | null;
  memberId?: string | null;
  dedupeKey: string;
  payload?: Record<string, unknown>;
}

/**
 * Queues a deduplicated training notification in public.notifications and
 * records an integration_outbox_events row atomically inside the caller's tx.
 * Non-PII realtime broadcast fires best-effort after commit.
 */
export async function queueTrainingNotification(
  tx: Prisma.TransactionClient,
  event: TrainingNotificationEvent,
): Promise<void> {
  const safePayload = (event.payload ?? {}) as Prisma.InputJsonValue;

  await tx.notifications.createMany({
    data: [
      {
        organization_id: event.organizationId,
        branch_id: event.branchId ?? null,
        definition_code: event.definitionCode,
        member_id: event.memberId ?? null,
        recipient_user_id: event.recipientUserId ?? null,
        entity_type: event.entityType,
        entity_id: event.entityId,
        channel: "in_app",
        payload: safePayload,
        dedupe_key: event.dedupeKey,
        status: "queued",
      },
    ],
    skipDuplicates: true,
  });

  await tx.integration_outbox_events.create({
    data: {
      organization_id: event.organizationId,
      event_type: event.definitionCode,
      aggregate_type: event.entityType,
      aggregate_id: event.entityId,
      idempotency_key: event.dedupeKey,
      payload: safePayload,
      status: "pending",
    },
  });
}

export async function broadcastTrainingRealtime(
  organizationId: string,
  branchId: string | null,
  event: string,
  payload: Record<string, string | number | boolean | null>,
): Promise<void> {
  try {
    const channelName = branchId
      ? `org:${organizationId}:branch:${branchId}:training`
      : `org:${organizationId}:training`;
    const supabase = getSupabaseAdmin();
    await supabase.channel(channelName).httpSend(event, payload);
  } catch (err) {
    logger.debug("Realtime broadcast skipped", {
      event,
      reason: err instanceof Error ? err.message : "unknown",
    });
  }
}
