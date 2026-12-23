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

const apiScanBodySchema = z
  .object({
    qr_token: z.string().trim().min(1).max(512),
    branch_id: z.string().uuid().optional(),
    access_point_id: z.string().uuid().optional().nullable(),
    device_id: z.string().uuid().optional().nullable(),
    scan_mode: z.enum(["auto", "check_in", "check_out"]).default("auto"),
    auto_check_in: z.boolean().default(true),
    request_id: z.string().trim().min(4).max(120).optional(),
    idempotency_key: z.string().trim().min(8).max(120).optional(),
  })
  .strict();

export const Route = createFileRoute("/api/attendance/scan")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const body = apiScanBodySchema.parse(await parseJsonBody(request));
          const resolved = await resolveScanActor(request, undefined, body.branch_id ?? null);
          const effectiveBranchId = resolved.actor.deviceBoundBranchId ?? body.branch_id;
          if (!effectiveBranchId) {
            throw AppError.validation("branch_id is required when scanning without a bound device key.");
          }

          if (resolved.mode === "staff" && resolved.session) {
            await requireAnyAttendancePermission(
              resolved.session,
              resolved.actor.organizationId,
              ATTENDANCE_PERM_GROUPS.scanQr,
              effectiveBranchId,
            );
            if (body.auto_check_in) {
              await requireAnyAttendancePermission(
                resolved.session,
                resolved.actor.organizationId,
                ATTENDANCE_PERM_GROUPS.checkIn,
                effectiveBranchId,
              );
            }
          }

          const result = await processAttendanceScan({
            actor: {
              ...resolved.actor,
              deviceId: resolved.actor.deviceId ?? body.device_id ?? null,
              requestMeta: extractRequestMeta(request),
            },
            branchId: effectiveBranchId,
            accessPointId: body.access_point_id ?? null,
            entryMethod: "qr",
            qrToken: body.qr_token,
            scanMode: body.scan_mode,
            autoCheckIn: body.auto_check_in,
            requestId: body.request_id,
            idempotencyKey: body.idempotency_key ?? body.request_id,
          });

          const status = result.success
            ? 200
            : result.access.decision === "ALREADY_CHECKED_IN" ||
                result.access.reason === "DUPLICATE_CHECKIN"
              ? 409
              : 403;
          return jsonResponse(result, status);
        } catch (err) {
          return handleApiError(err);
        }
      },
    },
  },
});
