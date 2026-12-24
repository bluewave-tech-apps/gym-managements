import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { AppError } from "@/lib/errors";
import { requireActiveSession } from "@/server/auth/authorization";
import { resolveActiveOrgId } from "@/server/auth/context";
import { getPrisma } from "@/server/db/client";
import { handleApiError, jsonResponse } from "@/server/attendance/api-http";
import { getMemberAttendanceSummary } from "@/server/attendance/attendance-engine";
import { ATTENDANCE_PERM_GROUPS, requireAnyAttendancePermission } from "@/server/attendance/permissions";

export const Route = createFileRoute("/api/members/$id/attendance")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        try {
          const session = await requireActiveSession();
          const orgId = resolveActiveOrgId(session, undefined);
          const memberId = z.string().uuid().parse(params.id);
          const member = await getPrisma().members.findFirst({
            where: { id: memberId, organization_id: orgId },
            select: { id: true, registration_branch_id: true },
          });
          if (!member) throw AppError.notFound("Member");
          await requireAnyAttendancePermission(
            session,
            orgId,
            ATTENDANCE_PERM_GROUPS.view,
            member.registration_branch_id ?? null,
          );
          const url = new URL(request.url);
          const page = Math.max(1, Number(url.searchParams.get("page") ?? 1) || 1);
          const pageSize = Math.min(100, Math.max(1, Number(url.searchParams.get("page_size") ?? 25) || 25));
          const summary = await getMemberAttendanceSummary(orgId, member.id, page, pageSize);
          return jsonResponse({ success: true, ...summary });
        } catch (err) {
          return handleApiError(err);
        }
      },
    },
  },
});
