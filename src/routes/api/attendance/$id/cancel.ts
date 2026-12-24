import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { AppError } from "@/lib/errors";
import { requireActiveSession } from "@/server/auth/authorization";
import { resolveActiveOrgId } from "@/server/auth/context";
import { getPrisma } from "@/server/db/client";
import {
  extractRequestMeta,
  handleApiError,
  jsonResponse,
  parseJsonBody,
} from "@/server/attendance/api-http";
import { cancelAttendanceRecord } from "@/server/attendance/attendance-engine";
import { ATTENDANCE_PERM_GROUPS, requireAnyAttendancePermission } from "@/server/attendance/permissions";

const bodySchema = z.object({ reason: z.string().trim().min(5).max(500) }).strict();

export const Route = createFileRoute("/api/attendance/$id/cancel")({
  server: {
    handlers: {
      POST: async ({ request, params }) => {
        try {
          const session = await requireActiveSession();
          const orgId = resolveActiveOrgId(session, undefined);
          const attendanceId = z.string().uuid().parse(params.id);
          const body = bodySchema.parse(await parseJsonBody(request));
          const existing = await getPrisma().attendance_records.findFirst({
            where: { id: attendanceId, organization_id: orgId },
            select: { branch_id: true },
          });
          if (!existing) throw AppError.notFound("Attendance record");
          await requireAnyAttendancePermission(session, orgId, ATTENDANCE_PERM_GROUPS.cancel, existing.branch_id);

          const res = await cancelAttendanceRecord({
            organizationId: orgId,
            attendanceId: params.id,
            reason: body.reason,
            actorUserId: session.userId,
            requestMeta: extractRequestMeta(request),
          });
          return jsonResponse({ success: true, attendance: res });
        } catch (err) {
          return handleApiError(err);
        }
      },
    },
  },
});
