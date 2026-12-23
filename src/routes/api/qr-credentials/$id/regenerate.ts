import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { AppError } from "@/lib/errors";
import { requireActiveSession } from "@/server/auth/authorization";
import { resolveActiveOrgId } from "@/server/auth/context";
import { getPrisma } from "@/server/db/client";
import { enforceRateLimit, RATE_LIMITS } from "@/server/lib/rate-limit";
import {
  extractRequestMeta,
  handleApiError,
  jsonResponse,
  parseJsonBody,
} from "@/server/attendance/api-http";
import { ATTENDANCE_PERM_GROUPS, requireAnyAttendancePermission } from "@/server/attendance/permissions";
import { regenerateQrCredentialById } from "@/server/attendance/qr-credential-service";

const bodySchema = z
  .object({
    ttl_seconds: z.number().int().min(15).max(600).optional(),
    reason: z.string().trim().max(300).optional(),
  })
  .strict();

export const Route = createFileRoute("/api/qr-credentials/$id/regenerate")({
  server: {
    handlers: {
      POST: async ({ request, params }) => {
        try {
          const session = await requireActiveSession();
          enforceRateLimit(`qr_issue:${session.userId}`, RATE_LIMITS.qrIssue);
          const orgId = resolveActiveOrgId(session, undefined);
          const existing = await getPrisma().member_credentials.findFirst({
            where: { id: params.id, organization_id: orgId },
            include: { members: { select: { registration_branch_id: true } } },
          });
          if (!existing) throw AppError.notFound("QR credential");
          await requireAnyAttendancePermission(
            session,
            orgId,
            ATTENDANCE_PERM_GROUPS.qrRegenerate,
            existing.members.registration_branch_id ?? null,
          );
          let raw: unknown = {};
          try {
            raw = await parseJsonBody(request);
          } catch {
            raw = {};
          }
          const body = bodySchema.parse(raw);
          const issued = await regenerateQrCredentialById({
            organizationId: orgId,
            credentialId: existing.id,
            actorUserId: session.userId,
            ttlSeconds: body.ttl_seconds,
            reason: body.reason,
            requestMeta: extractRequestMeta(request),
          });
          return jsonResponse({ success: true, credential: issued });
        } catch (err) {
          return handleApiError(err);
        }
      },
    },
  },
});
