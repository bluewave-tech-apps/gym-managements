import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { AppError } from "@/lib/errors";
import {
  extractRequestMeta,
  handleApiError,
  jsonResponse,
  parseJsonBody,
  resolveScanActor,
} from "@/server/attendance/api-http";
import { processAttendanceScan } from "@/server/attendance/attendance-engine";
import { ATTENDANCE_PERM_GROUPS, requireAnyAttendancePermission } from "@/server/attendance/permissions";
import { getEffectiveAccessPolicy } from "@/server/attendance/policy-service";

const bodySchema = z
  .object({
    branch_id: z.string().uuid().optional(),
    member_id: z.string().uuid(),
    access_point_id: z.string().uuid().optional().nullable(),
    notes: z.string().trim().max(500).optional().nullable(),
    request_id: z.string().trim().min(4).max(120).optional(),
    idempotency_key: z.string().trim().min(8).max(120).optional(),
  })
  .strict();

export const Route = createFileRoute("/api/attendance/check-in")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const body = bodySchema.parse(await parseJsonBody(request));
          const resolved = await resolveScanActor(request, undefined, body.branch_id ?? null);
          const branchId = resolved.actor.deviceBoundBranchId ?? body.branch_id;
          if (!branchId) throw AppError.validation("branch_id is required.");

          if (resolved.mode === "staff" && resolved.session) {
            await requireAnyAttendancePermission(
              resolved.session,
              resolved.actor.organizationId,
              ATTENDANCE_PERM_GROUPS.manualCheckIn,
              branchId,
            );
          }

          const policy = await getEffectiveAccessPolicy(resolved.actor.organizationId, branchId);
          if (!policy.manualCheckinEnabled) {
            throw AppError.forbidden("Manual check-in is disabled by attendance policy.");
          }

          const result = await processAttendanceScan({
            actor: { ...resolved.actor, requestMeta: extractRequestMeta(request) },
            branchId,
            accessPointId: body.access_point_id ?? null,
            entryMethod: "manual_search",
            memberId: body.member_id,
            scanMode: "check_in",
            autoCheckIn: true,
            requestId: body.request_id,
            idempotencyKey: body.idempotency_key ?? body.request_id,
            notes: body.notes ?? null,
          });
          return jsonResponse(result, result.success ? 200 : 403);
        } catch (err) {
          return handleApiError(err);
        }
      },
    },
  },
});
