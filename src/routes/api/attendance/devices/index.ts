import { createFileRoute } from "@tanstack/react-router";
import { accessDeviceCreateSchema } from "@/features/access/schemas";
import { requireActiveSession } from "@/server/auth/authorization";
import { resolveActiveOrgId } from "@/server/auth/context";
import {
  extractRequestMeta,
  handleApiError,
  jsonResponse,
  parseJsonBody,
} from "@/server/attendance/api-http";
import { createAccessDevice, listAccessDevices } from "@/server/attendance/device-service";
import {
  ATTENDANCE_PERM_GROUPS,
  requireAnyAttendancePermission,
  resolveAttendanceBranchFilter,
} from "@/server/attendance/permissions";

export const Route = createFileRoute("/api/attendance/devices/")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        try {
          const session = await requireActiveSession();
          const orgId = resolveActiveOrgId(session, undefined);
          const url = new URL(request.url);
          const branchFilter = await resolveAttendanceBranchFilter(
            session,
            orgId,
            url.searchParams.get("branch_id"),
            ATTENDANCE_PERM_GROUPS.manageDevices,
            [...ATTENDANCE_PERM_GROUPS.manageDevices, ...ATTENDANCE_PERM_GROUPS.scanQr],
          );
          const devices = await listAccessDevices(orgId, branchFilter);
          return jsonResponse({ success: true, items: devices });
        } catch (err) {
          return handleApiError(err);
        }
      },
      POST: async ({ request }) => {
        try {
          const session = await requireActiveSession();
          const orgId = resolveActiveOrgId(session, undefined);
          const data = accessDeviceCreateSchema.parse(await parseJsonBody(request));
          await requireAnyAttendancePermission(
            session,
            orgId,
            ATTENDANCE_PERM_GROUPS.manageDevices,
            data.branchId,
          );
          const created = await createAccessDevice({
            organizationId: orgId,
            branchId: data.branchId,
            accessPointId: data.accessPointId,
            deviceCode: data.deviceCode,
            name: data.name,
            deviceType: data.deviceType,
            status: data.status,
            generateApiKey: data.generateApiKey,
            actorUserId: session.userId,
            requestMeta: extractRequestMeta(request),
          });
          return jsonResponse({ success: true, device: created }, 201);
        } catch (err) {
          return handleApiError(err);
        }
      },
    },
  },
});
