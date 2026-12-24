import { createFileRoute } from "@tanstack/react-router";
import { requireActiveSession } from "@/server/auth/authorization";
import { resolveActiveOrgId } from "@/server/auth/context";
import { handleApiError, jsonResponse, parseJsonBody } from "@/server/attendance/api-http";
import { registerDeviceSchema } from "@/server/sync/schemas";
import { registerSyncDevice } from "@/server/sync/sync-service";

export const Route = createFileRoute("/api/sync/devices")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const session = await requireActiveSession();
          const orgId = await resolveActiveOrgId(session);
          const body = registerDeviceSchema.parse(await parseJsonBody(request));
          const result = await registerSyncDevice({
            session,
            organizationId: orgId,
            input: body,
          });
          return jsonResponse({ success: true, ...result }, 200);
        } catch (err) {
          return handleApiError(err);
        }
      },
    },
  },
});
