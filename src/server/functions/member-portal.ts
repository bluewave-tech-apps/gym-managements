import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { AppError } from "@/lib/errors";
import { getPrisma } from "@/server/db/client";
import { getRequestMeta } from "@/server/auth/cookies";
import { enforceRateLimitAsync, RATE_LIMITS } from "@/server/lib/rate-limit";
import { requireActiveMemberSession } from "@/server/member-portal/context";
import {
  resolvePublicBranchQr,
  type PublicBranchQrSummary,
} from "@/server/member-portal/branch-qr-service";
import {
  confirmSelfCheckin,
  confirmSelfCheckOut,
  issueSelfCheckinChallenge,
  type ConfirmSelfCheckinResult,
  type IssueChallengeResult,
} from "@/server/member-portal/self-checkin-service";
import {
  getMemberPortalHome,
  type MemberPortalHomeDto,
} from "@/server/member-portal/home-service";

const publicCodeSchema = z.object({
  publicCode: z.string().trim().min(1).max(64),
});

const gpsSchema = z
  .object({
    latitude: z.number().min(-90).max(90).nullable().optional(),
    longitude: z.number().min(-180).max(180).nullable().optional(),
    accuracyMeters: z.number().min(0).max(50_000).nullable().optional(),
    errorCode: z.enum(["permission_denied", "unavailable", "timeout"]).nullable().optional(),
  })
  .nullable()
  .optional();

export const getPublicBranchQrFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => publicCodeSchema.parse(input))
  .handler(async ({ data }): Promise<PublicBranchQrSummary> => {
    const meta = getRequestMeta();
    await enforceRateLimitAsync(`pub_bqr:${meta.ipAddress ?? "unknown"}`, RATE_LIMITS.generalApi);
    return resolvePublicBranchQr(data.publicCode);
  });

export const getMemberPortalHomeFn = createServerFn({ method: "GET" }).handler(
  async (): Promise<MemberPortalHomeDto> => {
    const ctx = await requireActiveMemberSession(null, "member_portal.view");
    return getMemberPortalHome(ctx);
  },
);

export const issueSelfCheckinChallengeFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => publicCodeSchema.parse(input))
  .handler(async ({ data }): Promise<IssueChallengeResult> => {
    const meta = getRequestMeta();
    const ctx = await requireActiveMemberSession(null, "member_portal.self_check_in");
    await enforceRateLimitAsync(`sci_challenge:${ctx.member.id}`, RATE_LIMITS.generalApi);
    return issueSelfCheckinChallenge({
      publicCode: data.publicCode,
      actorUserId: ctx.session.userId,
      organizationId: ctx.organizationId,
      memberId: ctx.member.id,
      clientIp: meta.ipAddress ?? null,
      requestMeta: meta,
    });
  });

export const confirmSelfCheckinFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        challengeToken: z.string().trim().min(10).max(2048),
        idempotencyKey: z.string().trim().min(8).max(128),
        gps: gpsSchema,
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }): Promise<ConfirmSelfCheckinResult> => {
    const meta = getRequestMeta();
    const ctx = await requireActiveMemberSession(null, "member_portal.self_check_in");
    await enforceRateLimitAsync(`sci_confirm:${ctx.member.id}`, RATE_LIMITS.generalApi);
    return confirmSelfCheckin({
      challengeToken: data.challengeToken,
      actorUserId: ctx.session.userId,
      organizationId: ctx.organizationId,
      memberId: ctx.member.id,
      idempotencyKey: data.idempotencyKey,
      gps: data.gps ?? null,
      clientIp: meta.ipAddress ?? null,
      requestMeta: meta,
    });
  });

export const confirmSelfCheckOutFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z.object({ attendanceId: z.string().uuid() }).strict().parse(input),
  )
  .handler(async ({ data }) => {
    const meta = getRequestMeta();
    const ctx = await requireActiveMemberSession(null, "member_portal.self_check_in");
    return confirmSelfCheckOut({
      organizationId: ctx.organizationId,
      memberId: ctx.member.id,
      actorUserId: ctx.session.userId,
      attendanceId: data.attendanceId,
      requestMeta: meta,
    });
  });

export const getSelfCheckinRequestStatusFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ requestId: z.string().uuid() }).strict().parse(input),
  )
  .handler(async ({ data }) => {
    const ctx = await requireActiveMemberSession(null, "member_portal.self_check_in");
    const row = await getPrisma().self_checkin_requests.findFirst({
      where: {
        id: data.requestId,
        organization_id: ctx.organizationId,
        member_id: ctx.member.id,
      },
      include: { branches: { select: { name: true } } },
    });
    if (!row) throw AppError.notFound("Check-in request");
    return {
      id: row.id,
      status: row.status,
      branchName: row.branches.name,
      attendanceRecordId: row.attendance_record_id,
      expiresAt: row.expires_at.toISOString(),
      reviewedAt: row.reviewed_at?.toISOString() ?? null,
    };
  });

export const getSelfCheckinSuccessRecordFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ recordId: z.string().uuid() }).strict().parse(input),
  )
  .handler(async ({ data }) => {
    const ctx = await requireActiveMemberSession(null, "member_portal.attendance.view");
    const row = await getPrisma().attendance_records.findFirst({
      where: {
        id: data.recordId,
        organization_id: ctx.organizationId,
        member_id: ctx.member.id,
      },
      include: {
        branches: { select: { name: true } },
        membership_subscriptions: {
          select: {
            status: true,
            end_date: true,
            membership_plans: { select: { name: true } },
          },
        },
      },
    });
    if (!row) throw AppError.notFound("Attendance record");
    return {
      id: row.id,
      memberName: ctx.member.fullName,
      memberNumber: ctx.member.memberNumber,
      branchName: row.branches.name,
      status: row.status,
      entryMethod: row.entry_method,
      checkInAt: row.check_in_at.toISOString(),
      checkOutAt: row.check_out_at?.toISOString() ?? null,
      subscription: row.membership_subscriptions
        ? {
            planName: row.membership_subscriptions.membership_plans.name,
            status: row.membership_subscriptions.status,
            endDate: row.membership_subscriptions.end_date.toISOString().slice(0, 10),
          }
        : null,
    };
  });
