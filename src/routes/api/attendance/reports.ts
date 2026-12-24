import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { requireActiveSession } from "@/server/auth/authorization";
import { resolveActiveOrgId } from "@/server/auth/context";
import { enforceRateLimitAsync, RATE_LIMITS } from "@/server/lib/rate-limit";
import { handleApiError, jsonResponse } from "@/server/attendance/api-http";
import {
  getAttendanceAnalytics,
  getDailyAttendanceSummary,
} from "@/server/attendance/attendance-reporting-service";
import { ATTENDANCE_PERM_GROUPS, resolveAttendanceBranchFilter } from "@/server/attendance/permissions";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const reportQuerySchema = z.object({
  branch_id: z.string().uuid().optional(),
  date: isoDate.optional(),
  date_from: isoDate.optional(),
  date_to: isoDate.optional(),
});

export const Route = createFileRoute("/api/attendance/reports")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        try {
          const session = await requireActiveSession();
          const orgId = resolveActiveOrgId(session, undefined);
          await enforceRateLimitAsync(`att_report:${session.userId}`, RATE_LIMITS.attendanceReport);
          const url = new URL(request.url);
          const query = reportQuerySchema.parse({
            branch_id: url.searchParams.get("branch_id") ?? undefined,
            date: url.searchParams.get("date") ?? undefined,
            date_from: url.searchParams.get("date_from") ?? undefined,
            date_to: url.searchParams.get("date_to") ?? undefined,
          });
          const branchFilter = await resolveAttendanceBranchFilter(
            session,
            orgId,
            query.branch_id ?? null,
            ATTENDANCE_PERM_GROUPS.reports,
            ATTENDANCE_PERM_GROUPS.reports,
          );

          const [daily, analytics] = await Promise.all([
            getDailyAttendanceSummary(orgId, branchFilter, query.date),
            getAttendanceAnalytics(orgId, branchFilter, { dateFrom: query.date_from, dateTo: query.date_to }),
          ]);
          return jsonResponse({ success: true, daily, analytics });
        } catch (err) {
          return handleApiError(err);
        }
      },
    },
  },
});
