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
import { correctAttendanceRecord } from "@/server/attendance/attendance-engine";
import { ATTENDANCE_PERM_GROUPS, requireAnyAttendancePermission } from "@/server/attendance/permissions";
import { toIsoDateString } from "@/server/memberships/dates";

const patchBodySchema = z
  .object({
    check_in_at: z.string().datetime({ offset: true }),
    check_out_at: z.string().datetime({ offset: true }).nullable().optional(),
    reason: z.string().trim().min(5).max(500),
  })
  .strict();

export const Route = createFileRoute("/api/attendance/$id")({
  server: {
    handlers: {
      GET: async ({ params }) => {
        try {
          const session = await requireActiveSession();
          const orgId = resolveActiveOrgId(session, undefined);
          const attendanceId = z.string().uuid().parse(params.id);
          const row = await getPrisma().attendance_records.findFirst({
            where: { id: attendanceId, organization_id: orgId },
            include: {
              branches: { select: { name: true, timezone: true } },
              members: { select: { member_number: true, first_name: true, last_name: true } },
              attendance_corrections: { orderBy: { created_at: "desc" } },
            },
          });
          if (!row) throw AppError.notFound("Attendance record");
          await requireAnyAttendancePermission(session, orgId, ATTENDANCE_PERM_GROUPS.view, row.branch_id);

          return jsonResponse({
            success: true,
            attendance: {
              id: row.id,
              branch_id: row.branch_id,
              branch_name: row.branches.name,
              member_id: row.member_id,
              member_number: row.members.member_number,
              member_name: `${row.members.first_name} ${row.members.last_name}`.trim(),
              status: row.status,
              attendance_date: toIsoDateString(row.attendance_date),
              entry_method: row.entry_method,
              check_out_method: row.check_out_method,
              check_in_at: row.check_in_at.toISOString(),
              check_out_at: row.check_out_at?.toISOString() ?? null,
              notes: row.notes,
              cancellation_reason: row.cancellation_reason,
              corrections: row.attendance_corrections.map((c) => ({
                id: c.id,
                previous_check_in_at: c.previous_check_in_at.toISOString(),
                previous_check_out_at: c.previous_check_out_at?.toISOString() ?? null,
                new_check_in_at: c.new_check_in_at.toISOString(),
                new_check_out_at: c.new_check_out_at?.toISOString() ?? null,
                reason: c.reason,
                created_at: c.created_at.toISOString(),
              })),
            },
          });
        } catch (err) {
          return handleApiError(err);
        }
      },
      PATCH: async ({ request, params }) => {
        try {
          const session = await requireActiveSession();
          const orgId = resolveActiveOrgId(session, undefined);
          const attendanceId = z.string().uuid().parse(params.id);
          const body = patchBodySchema.parse(await parseJsonBody(request));
          const existing = await getPrisma().attendance_records.findFirst({
            where: { id: attendanceId, organization_id: orgId },
            select: { branch_id: true },
          });
          if (!existing) throw AppError.notFound("Attendance record");
          await requireAnyAttendancePermission(session, orgId, ATTENDANCE_PERM_GROUPS.edit, existing.branch_id);

          const res = await correctAttendanceRecord({
            organizationId: orgId,
            attendanceId: params.id,
            newCheckInAt: body.check_in_at,
            newCheckOutAt: body.check_out_at ?? null,
            reason: body.reason,
            actorUserId: session.userId,
            requestMeta: extractRequestMeta(request),
          });
          return jsonResponse({ success: true, correction: res });
        } catch (err) {
          return handleApiError(err);
        }
      },
    },
  },
});
