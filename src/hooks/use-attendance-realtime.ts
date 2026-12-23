import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { getSupabaseBrowserClient } from "@/lib/supabase/browser";
import { membershipKeys } from "@/lib/query-keys";

const ATTENDANCE_EVENTS = [
  "attendance.checked_in",
  "attendance.checked_out",
  "attendance.access_denied",
  "attendance.record_corrected",
  "attendance.record_cancelled",
  "qr_credential.revoked",
  "attendance.device_status_changed",
] as const;

/**
 * Subscribes to branch-scoped Supabase Realtime Broadcast events (non-PII)
 * and invalidates matching TanStack Query caches so DB remains source of truth.
 */
export function useAttendanceRealtime(
  organizationId: string | null | undefined,
  branchId: string | null | undefined,
  enabled = true,
) {
  const queryClient = useQueryClient();

  React.useEffect(() => {
    if (!enabled || !organizationId || !branchId) return;
    if (typeof window === "undefined") return;

    let channel: ReturnType<ReturnType<typeof getSupabaseBrowserClient>["channel"]> | null = null;
    try {
      const supabase = getSupabaseBrowserClient();
      channel = supabase.channel(`org:${organizationId}:branch:${branchId}`);
      for (const evt of ATTENDANCE_EVENTS) {
        channel.on("broadcast", { event: evt }, () => {
          void queryClient.invalidateQueries({ queryKey: membershipKeys.attendance.all() });
          void queryClient.invalidateQueries({ queryKey: membershipKeys.access.attempts() });
          if (evt === "attendance.device_status_changed") {
            void queryClient.invalidateQueries({ queryKey: membershipKeys.access.devices() });
          }
        });
      }
      channel.subscribe();
    } catch {
      // Realtime optional; graceful degradation if browser client is unconfigured
    }

    return () => {
      if (channel) {
        try {
          void getSupabaseBrowserClient().removeChannel(channel);
        } catch {
          // ignore cleanup errors
        }
      }
    };
  }, [organizationId, branchId, enabled, queryClient]);
}
