import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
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
import { ATTENDANCE_PERM_GROUPS, requireAnyAttendancePermission } from "@/server/attendance/permissions";
import { revokeQrCredentialById } from "@/server/attendance/qr-credential-service";

const bodySchema = z.object({ reason: z.string().trim().min(3).max(300).optional() }).strict();

export const Route = createFileRoute("/api/qr-credentials/$id/revoke")({
  server: {
    handlers: {
      POST: async ({ request, params }) => {
        try {
          const session = await requireActiveSession();
          const orgId = resolveActiveOrgId(session, undefined);
          await enforceRateLimitAsync(`qr_revoke:${session.userId}`, RATE_LIMITS.credentialRevoke);
          const credentialId = z.string().uuid().parse(params.id);
          const existing = await getPrisma().member_credentials.findFirst({
            where: { id: credentialId, organization_id: orgId },
            include: { members: { select: { registration_branch_id: true } } },
          });
          if (!existing) throw AppError.notFound("QR credential");
          await requireAnyAttendancePermission(
            session,
            orgId,
            ATTENDANCE_PERM_GROUPS.qrRevoke,
            existing.members.registration_branch_id ?? null,
          );
          let raw: unknown = {};
          try {
            raw = await parseJsonBody(request);
          } catch {
            raw = {};
          }
          const body = bodySchema.parse(raw);
          const res = await revokeQrCredentialById({
            organizationId: orgId,
            credentialId: existing.id,
            actorUserId: session.userId,
            reason: body.reason,
            requestMeta: extractRequestMeta(request),
          });
          return jsonResponse({ success: true, ...res });
        } catch (err) {
          return handleApiError(err);
        }
      },
    },
  },
});
