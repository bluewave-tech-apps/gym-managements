import { createFileRoute } from "@tanstack/react-router";
import { requireActiveSession } from "@/server/auth/authorization";
import { resolveActiveOrgId } from "@/server/auth/context";
import {
  extractRequestMeta,
  handleApiError,
  jsonResponse,
  parseJsonBody,
} from "@/server/attendance/api-http";
import { enforceRateLimit } from "@/server/lib/rate-limit";
import { syncPushBatchSchema } from "@/server/sync/schemas";
import { processSyncPushBatch } from "@/server/sync/sync-service";

export const Route = createFileRoute("/api/sync/push")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const session = await requireActiveSession();
          const orgId = await resolveActiveOrgId(session);
          enforceRateLimit(`sync_push:${session.userId}:${orgId}`, {
            windowMs: 60_000,
            capacity: 60,
          });
          const body = syncPushBatchSchema.parse(await parseJsonBody(request));
          const result = await processSyncPushBatch({
            session,
            organizationId: orgId,
            body,
            requestMeta: extractRequestMeta(request),
          });
          return jsonResponse({ success: true, ...result }, 200);
        } catch (err) {
          return handleApiError(err);
        }
      },
    },
  },
});
