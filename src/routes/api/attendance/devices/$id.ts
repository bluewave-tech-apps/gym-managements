import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { accessDeviceUpdateSchema } from "@/features/access/schemas";
import { AppError } from "@/lib/errors";
import { requireActiveSession } from "@/server/auth/authorization";
import { resolveActiveOrgId } from "@/server/auth/context";
import { getPrisma } from "@/server/db/client";
import { enforceRateLimitAsync, RATE_LIMITS } from "@/server/lib/rate-limit";
import {
  extractRequestMeta,
  handleApiError,
  jsonResponse,
  parseJsonBody,
} from "@/server/attendance/api-http";
import { updateAccessDevice } from "@/server/attendance/device-service";
import { ATTENDANCE_PERM_GROUPS, requireAnyAttendancePermission } from "@/server/attendance/permissions";

export const Route = createFileRoute("/api/attendance/devices/$id")({
  server: {
    handlers: {
      PATCH: async ({ request, params }) => {
        try {
          const session = await requireActiveSession();
          const orgId = resolveActiveOrgId(session, undefined);
          await enforceRateLimitAsync(`device_manage:${session.userId}`, RATE_LIMITS.deviceManage);
          const deviceId = z.string().uuid().parse(params.id);
          const existing = await getPrisma().access_devices.findFirst({
            where: { id: deviceId, organization_id: orgId },
            select: { branch_id: true },
          });
          if (!existing) throw AppError.notFound("Scanner device");
          await requireAnyAttendancePermission(
            session,
            orgId,
            ATTENDANCE_PERM_GROUPS.manageDevices,
            existing.branch_id,
          );
          const body = accessDeviceUpdateSchema.omit({ id: true }).parse(await parseJsonBody(request));
          const updated = await updateAccessDevice({
            organizationId: orgId,
            id: params.id,
            branchId: body.branchId,
            accessPointId: body.accessPointId,
            name: body.name,
            deviceType: body.deviceType,
            status: body.status,
            actorUserId: session.userId,
            requestMeta: extractRequestMeta(request),
          });
          return jsonResponse({ success: true, device: updated });
        } catch (err) {
          return handleApiError(err);
        }
      },
    },
  },
});
