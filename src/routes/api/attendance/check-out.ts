import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import {
  extractRequestMeta,
  handleApiError,
  jsonResponse,
  parseJsonBody,
  resolveScanActor,
} from "@/server/attendance/api-http";
import { performCheckOut } from "@/server/attendance/attendance-engine";
import { ATTENDANCE_PERM_GROUPS, requireAnyAttendancePermission } from "@/server/attendance/permissions";
import { getEffectiveAccessPolicy } from "@/server/attendance/policy-service";
import { getPrisma } from "@/server/db/client";
import { AppError } from "@/lib/errors";

const bodySchema = z
  .object({
    attendance_id: z.string().uuid().optional(),
    member_id: z.string().uuid().optional(),
    branch_id: z.string().uuid().optional(),
    method: z.enum(["qr", "manual"]).default("manual"),
    notes: z.string().trim().max(500).optional().nullable(),
  })
  .strict()
  .refine((v) => Boolean(v.attendance_id) || Boolean(v.member_id), {
    message: "Provide attendance_id or member_id.",
  });

export const Route = createFileRoute("/api/attendance/check-out")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const body = bodySchema.parse(await parseJsonBody(request));
          const resolved = await resolveScanActor(request, undefined, body.branch_id ?? null);
          let branchId = resolved.actor.deviceBoundBranchId ?? body.branch_id ?? null;

          if (body.attendance_id) {
            const rec = await getPrisma().attendance_records.findFirst({
              where: { id: body.attendance_id, organization_id: resolved.actor.organizationId },
              select: { branch_id: true },
            });
            if (!rec) throw AppError.notFound("Attendance record");
            branchId = rec.branch_id;
          }

          if (resolved.mode === "staff" && resolved.session) {
            await requireAnyAttendancePermission(
              resolved.session,
              resolved.actor.organizationId,
              body.method === "manual" ? ATTENDANCE_PERM_GROUPS.manualCheckOut : ATTENDANCE_PERM_GROUPS.checkOut,
              branchId,
            );
          }
          if (body.method === "manual") {
            const policy = await getEffectiveAccessPolicy(resolved.actor.organizationId, branchId);
            if (!policy.manualCheckoutEnabled) {
              throw AppError.forbidden("Manual check-out is disabled by policy.");
            }
          }

          const result = await performCheckOut({
            organizationId: resolved.actor.organizationId,
            actorUserId: resolved.actor.actorUserId,
            attendanceId: body.attendance_id,
            memberId: body.member_id,
            branchId,
            method: body.method,
            notes: body.notes,
            requestMeta: extractRequestMeta(request),
          });
          return jsonResponse({ success: true, attendance: result });
        } catch (err) {
          return handleApiError(err);
        }
      },
    },
  },
});
