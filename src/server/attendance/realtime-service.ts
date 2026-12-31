import { getSupabaseAdmin } from "@/server/supabase/admin";
import { createLogger } from "@/server/lib/logger";

const logger = createLogger("attendance-realtime");

export type AttendanceRealtimeEventType =
  | "attendance.checked_in"
  | "attendance.checked_out"
  | "attendance.access_denied"
  | "attendance.record_corrected"
  | "attendance.record_cancelled"
  | "qr_credential.revoked"
  | "attendance.device_status_changed"
  | "self_checkin.review_requested"
  | "self_checkin.review_resolved";

export interface AttendanceRealtimePayload {
  event: AttendanceRealtimeEventType;
  organizationId: string;
  branchId: string;
  entityId?: string | null;
  decision?: string | null;
  reasonCode?: string | null;
  serverTimestamp: string;
}

/**
 * Publishes minimal, non-PII attendance events to Supabase Realtime Broadcast
 * scoped to `org:<orgId>:branch:<branchId>`.
 *
 * Fire-and-forget: DB records remain the single authoritative source of truth.
 */
export async function publishAttendanceEvent(payload: AttendanceRealtimePayload): Promise<void> {
  try {
    const supabase = getSupabaseAdmin();
    const channelName = `org:${payload.organizationId}:branch:${payload.branchId}`;
    const channel = supabase.channel(channelName);
    await channel.httpSend(payload.event, {
      event: payload.event,
      branchId: payload.branchId,
      entityId: payload.entityId ?? null,
      decision: payload.decision ?? null,
      reasonCode: payload.reasonCode ?? null,
      serverTimestamp: payload.serverTimestamp,
    });
    await supabase.removeChannel(channel);
  } catch (err) {
    logger.warn("Failed to publish realtime attendance event", {
      event: payload.event,
      branchId: payload.branchId,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}
