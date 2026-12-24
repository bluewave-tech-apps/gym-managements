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
import { getEffectiveAccessPolicy } from "@/server/attendance/policy-service";
import { issueMemberQr, listMemberQrCredentials } from "@/server/attendance/qr-credential-service";

const postBodySchema = z
  .object({
    credential_mode: z.enum(["static", "dynamic"]).default("dynamic"),
    ttl_seconds: z.number().int().min(15).max(600).optional(),
    expires_at: z.string().datetime({ offset: true }).nullable().optional(),
    reason: z.string().trim().max(300).optional(),
  })
  .strict();

export const Route = createFileRoute("/api/members/$id/qr-credentials")({
  server: {
    handlers: {
      GET: async ({ params }) => {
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
            ATTENDANCE_PERM_GROUPS.qrView,
            member.registration_branch_id ?? null,
          );
          const items = await listMemberQrCredentials(orgId, member.id);
          return jsonResponse({ success: true, items });
        } catch (err) {
          return handleApiError(err);
        }
      },
      POST: async ({ request, params }) => {
        try {
          const session = await requireActiveSession();
          enforceRateLimit(`qr_issue:${session.userId}`, RATE_LIMITS.qrIssue);
          const orgId = resolveActiveOrgId(session, undefined);
          const memberId = z.string().uuid().parse(params.id);
          const body = postBodySchema.parse(await parseJsonBody(request));
          const member = await getPrisma().members.findFirst({
            where: { id: memberId, organization_id: orgId },
            select: { id: true, registration_branch_id: true },
          });
          if (!member) throw AppError.notFound("Member");
          await requireAnyAttendancePermission(
            session,
            orgId,
            ATTENDANCE_PERM_GROUPS.qrGenerate,
            member.registration_branch_id ?? null,
          );
          const policy = await getEffectiveAccessPolicy(orgId, member.registration_branch_id ?? null);
          const issued = await issueMemberQr({
            organizationId: orgId,
            memberId: member.id,
            credentialMode: body.credential_mode,
            actorUserId: session.userId,
            ttlSeconds: body.ttl_seconds,
            defaultDynamicTtlSeconds: policy.dynamicQrTtlSeconds,
            expiresAt: body.expires_at ?? null,
            reason: body.reason,
            requestMeta: extractRequestMeta(request),
          });
          return jsonResponse({ success: true, credential: issued }, 201);
        } catch (err) {
          return handleApiError(err);
        }
      },
    },
  },
});
