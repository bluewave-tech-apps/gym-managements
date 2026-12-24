import { createFileRoute } from "@tanstack/react-router";
import { requireActiveSession } from "@/server/auth/authorization";
import { resolveActiveOrgId } from "@/server/auth/context";
import { handleApiError, jsonResponse } from "@/server/attendance/api-http";
import { pullIncrementalChanges } from "@/server/sync/sync-service";

export const Route = createFileRoute("/api/sync/pull")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        try {
          const session = await requireActiveSession();
          const orgId = await resolveActiveOrgId(session);
          const url = new URL(request.url);
          const branchId = url.searchParams.get("branchId");
          const since = url.searchParams.get("since");
          const result = await pullIncrementalChanges({
            session,
            organizationId: orgId,
            branchId: branchId && /^[0-9a-f-]{36}$/i.test(branchId) ? branchId : null,
            since,
          });
          return jsonResponse(result, 200);
        } catch (err) {
          return handleApiError(err);
        }
      },
    },
  },
});
