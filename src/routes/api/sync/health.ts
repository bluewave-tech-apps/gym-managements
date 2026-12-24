import { createFileRoute } from "@tanstack/react-router";
import { jsonResponse } from "@/server/attendance/api-http";

/**
 * Lightweight server reachability probe for the Sync Engine.
 * Never cached by Service Worker (`Cache-Control: no-store`).
 */
export const Route = createFileRoute("/api/sync/health")({
  server: {
    handlers: {
      GET: async () =>
        jsonResponse({
          ok: true,
          serverTimestamp: new Date().toISOString(),
        }),
    },
  },
});
