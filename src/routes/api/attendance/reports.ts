import { createFileRoute } from "@tanstack/react-router";
import { requireActiveSession } from "@/server/auth/authorization";
import { resolveActiveOrgId } from "@/server/auth/context";
import { handleApiError, jsonResponse } from "@/server/attendance/api-http";
import {
  getAttendanceAnalytics,
  getDailyAttendanceSummary,
} from "@/server/attendance/attendance-reporting-service";
import { ATTENDANCE_PERM_GROUPS, resolveAttendanceBranchFilter } from "@/server/attendance/permissions";

export const Route = createFileRoute("/api/attendance/reports")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        try {
          const session = await requireActiveSession();
          const orgId = resolveActiveOrgId(session, undefined);
          const url = new URL(request.url);
          const branchId = url.searchParams.get("branch_id");
          const date = url.searchParams.get("date") ?? undefined;
          const dateFrom = url.searchParams.get("date_from") ?? undefined;
          const dateTo = url.searchParams.get("date_to") ?? undefined;
          const branchFilter = await resolveAttendanceBranchFilter(
            session,
            orgId,
            branchId,
            ATTENDANCE_PERM_GROUPS.reports,
            ATTENDANCE_PERM_GROUPS.reports,
          );

          const [daily, analytics] = await Promise.all([
            getDailyAttendanceSummary(orgId, branchFilter, date),
            getAttendanceAnalytics(orgId, branchFilter, { dateFrom, dateTo }),
          ]);
          return jsonResponse({ success: true, daily, analytics });
        } catch (err) {
          return handleApiError(err);
        }
      },
    },
  },
});
