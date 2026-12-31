import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { AppError } from "@/lib/errors";
import { getPrisma } from "@/server/db/client";
import { requireActiveSession } from "@/server/auth/authorization";
import { resolveActiveOrgId } from "@/server/auth/context";
import { getRequestMeta } from "@/server/auth/cookies";
import { logAuditEvent } from "@/server/lib/audit";
import {
  ATTENDANCE_PERM_GROUPS,
  requireAnyAttendancePermission,
  resolveAttendanceBranchFilter,
} from "@/server/attendance/permissions";
import {
  generateOrRegenerateBranchQr,
  listBranchQrOverview,
  revokeBranchQr,
  type BranchQrCodeDto,
} from "@/server/member-portal/branch-qr-service";
import { reviewSelfCheckinRequest } from "@/server/member-portal/self-checkin-service";

export const listBranchQrCodesFn = createServerFn({ method: "GET" }).handler(
  async (): Promise<{
    items: BranchQrCodeDto[];
    branches: Array<{
      id: string;
      name: string;
      branchCode: string;
      status: string;
      latitude: number | null;
      longitude: number | null;
      geofenceRadiusMeters: number;
    }>;
  }> => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, undefined);
    const branchFilter = await resolveAttendanceBranchFilter(
      session,
      orgId,
      null,
      ATTENDANCE_PERM_GROUPS.branchQrView,
      ATTENDANCE_PERM_GROUPS.branchQrView,
    );
    const prisma = getPrisma();
    const [items, branches] = await Promise.all([
      listBranchQrOverview(orgId, branchFilter),
      prisma.branches.findMany({
        where: {
          organization_id: orgId,
          archived_at: null,
          ...(branchFilter ? { id: { in: branchFilter } } : {}),
        },
        orderBy: [{ is_main_branch: "desc" }, { name: "asc" }],
        select: {
          id: true,
          name: true,
          branch_code: true,
          status: true,
          latitude: true,
          longitude: true,
          geofence_radius_meters: true,
        },
      }),
    ]);

    return {
      items,
      branches: branches.map((b) => ({
        id: b.id,
        name: b.name,
        branchCode: b.branch_code,
        status: b.status,
        latitude: b.latitude !== null ? Number(b.latitude) : null,
        longitude: b.longitude !== null ? Number(b.longitude) : null,
        geofenceRadiusMeters: b.geofence_radius_meters,
      })),
    };
  },
);

export const generateBranchQrFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        branchId: z.string().uuid(),
        label: z.string().trim().max(120).optional(),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, undefined);
    await requireAnyAttendancePermission(
      session,
      orgId,
      ATTENDANCE_PERM_GROUPS.branchQrGenerate,
      data.branchId,
    );
    return generateOrRegenerateBranchQr({
      organizationId: orgId,
      branchId: data.branchId,
      actorUserId: session.userId,
      label: data.label ?? null,
      regenerate: false,
      requestMeta: getRequestMeta(),
    });
  });

export const regenerateBranchQrFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        branchId: z.string().uuid(),
        reason: z.string().trim().min(3).max(300).optional(),
        label: z.string().trim().max(120).optional(),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, undefined);
    await requireAnyAttendancePermission(
      session,
      orgId,
      ATTENDANCE_PERM_GROUPS.branchQrRegenerate,
      data.branchId,
    );
    return generateOrRegenerateBranchQr({
      organizationId: orgId,
      branchId: data.branchId,
      actorUserId: session.userId,
      label: data.label ?? null,
      reason: data.reason ?? null,
      regenerate: true,
      requestMeta: getRequestMeta(),
    });
  });

export const revokeBranchQrFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        qrId: z.string().uuid(),
        reason: z.string().trim().min(3).max(300),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, undefined);
    const qr = await getPrisma().branch_qr_codes.findFirst({
      where: { id: data.qrId, organization_id: orgId },
      select: { branch_id: true },
    });
    if (!qr) throw AppError.notFound("Branch QR code");
    await requireAnyAttendancePermission(
      session,
      orgId,
      ATTENDANCE_PERM_GROUPS.branchQrRegenerate,
      qr.branch_id,
    );
    return revokeBranchQr({
      organizationId: orgId,
      qrId: data.qrId,
      actorUserId: session.userId,
      reason: data.reason,
      requestMeta: getRequestMeta(),
    });
  });

export const updateBranchGeofenceFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        branchId: z.string().uuid(),
        latitude: z.number().min(-90).max(90).nullable(),
        longitude: z.number().min(-180).max(180).nullable(),
        geofenceRadiusMeters: z.number().int().min(25).max(2000),
        publicDescription: z.string().trim().max(500).nullable().optional(),
        publicDescriptionAr: z.string().trim().max(500).nullable().optional(),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, undefined);
    await requireAnyAttendancePermission(
      session,
      orgId,
      ATTENDANCE_PERM_GROUPS.branchCheckinSettingsUpdate,
      data.branchId,
    );

    const prisma = getPrisma();
    const saved = await prisma.$transaction(async (tx) => {
      const existing = await tx.branches.findFirst({
        where: { id: data.branchId, organization_id: orgId },
        select: { id: true },
      });
      if (!existing) throw AppError.notFound("Branch");

      const updated = await tx.branches.update({
        where: { id: data.branchId },
        data: {
          latitude: data.latitude,
          longitude: data.longitude,
          geofence_radius_meters: data.geofenceRadiusMeters,
          ...(data.publicDescription !== undefined
            ? { public_description: data.publicDescription }
            : {}),
          ...(data.publicDescriptionAr !== undefined
            ? { public_description_ar: data.publicDescriptionAr }
            : {}),
        },
        select: {
          id: true,
          latitude: true,
          longitude: true,
          geofence_radius_meters: true,
        },
      });

      await logAuditEvent(
        {
          organizationId: orgId,
          branchId: data.branchId,
          actorUserId: session.userId,
          action: "branch.geofence_updated",
          entityType: "branch",
          entityId: data.branchId,
          ...getRequestMeta(),
        },
        tx,
      );
      return updated;
    });

    return {
      branchId: saved.id,
      latitude: saved.latitude !== null ? Number(saved.latitude) : null,
      longitude: saved.longitude !== null ? Number(saved.longitude) : null,
      geofenceRadiusMeters: saved.geofence_radius_meters,
    };
  });

export const listSelfCheckinRequestsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z
      .object({
        branchId: z.string().uuid().optional(),
        status: z.enum(["pending", "approved", "rejected", "expired", "all"]).default("pending"),
      })
      .strict()
      .optional()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, undefined);
    const branchFilter = await resolveAttendanceBranchFilter(
      session,
      orgId,
      data?.branchId ?? null,
      ATTENDANCE_PERM_GROUPS.selfCheckinView,
      ATTENDANCE_PERM_GROUPS.selfCheckinView,
    );
    const prisma = getPrisma();
    const status = data?.status ?? "pending";

    const [requests, summaryCounts] = await Promise.all([
      prisma.self_checkin_requests.findMany({
        where: {
          organization_id: orgId,
          ...(branchFilter ? { branch_id: { in: branchFilter } } : {}),
          ...(status !== "all" ? { status } : {}),
        },
        include: {
          branches: { select: { name: true } },
          members: { select: { member_number: true, first_name: true, last_name: true } },
          app_users_reviewed_by: { select: { full_name: true } },
        },
        orderBy: { created_at: "desc" },
        take: 100,
      }),
      prisma.self_checkin_attempts.groupBy({
        by: ["verification_result"],
        where: {
          organization_id: orgId,
          ...(branchFilter ? { branch_id: { in: branchFilter } } : {}),
          created_at: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) },
        },
        _count: { _all: true },
      }),
    ]);

    const counts = { verified: 0, soft_fallback: 0, pending_review: 0, rejected: 0 };
    for (const row of summaryCounts) {
      if (row.verification_result in counts) {
        counts[row.verification_result as keyof typeof counts] = row._count._all;
      }
    }

    return {
      summary24h: counts,
      items: requests.map((r) => ({
        id: r.id,
        branchId: r.branch_id,
        branchName: r.branches.name,
        memberId: r.member_id,
        memberNumber: r.members.member_number,
        memberName: `${r.members.first_name} ${r.members.last_name}`.trim(),
        status: r.status,
        reasonCode: r.reason_code,
        reasonMessage: r.reason_message,
        distanceMeters: r.distance_meters !== null ? Number(r.distance_meters) : null,
        accuracyMeters: r.accuracy_meters !== null ? Number(r.accuracy_meters) : null,
        riskFlags: Array.isArray(r.risk_flags) ? (r.risk_flags as string[]) : [],
        expiresAt: r.expires_at.toISOString(),
        reviewedByName: r.app_users_reviewed_by?.full_name ?? null,
        reviewedAt: r.reviewed_at?.toISOString() ?? null,
        reviewNotes: r.review_notes,
        createdAt: r.created_at.toISOString(),
      })),
    };
  });

export const reviewSelfCheckinRequestFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        requestId: z.string().uuid(),
        decision: z.enum(["approve", "reject"]),
        notes: z.string().trim().max(400).optional(),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, undefined);
    const req = await getPrisma().self_checkin_requests.findFirst({
      where: { id: data.requestId, organization_id: orgId },
      select: { branch_id: true },
    });
    if (!req) throw AppError.notFound("Self check-in request");
    await requireAnyAttendancePermission(
      session,
      orgId,
      ATTENDANCE_PERM_GROUPS.selfCheckinReview,
      req.branch_id,
    );
    return reviewSelfCheckinRequest({
      organizationId: orgId,
      requestId: data.requestId,
      reviewerUserId: session.userId,
      decision: data.decision,
      notes: data.notes ?? null,
      requestMeta: getRequestMeta(),
    });
  });

export const listSelfCheckinAttemptsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z
      .object({
        branchId: z.string().uuid().optional(),
        result: z.enum(["verified", "soft_fallback", "pending_review", "rejected", "all"]).default("all"),
        page: z.number().int().min(1).default(1),
        pageSize: z.number().int().min(1).max(100).default(25),
      })
      .strict()
      .optional()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, undefined);
    const branchFilter = await resolveAttendanceBranchFilter(
      session,
      orgId,
      data?.branchId ?? null,
      ATTENDANCE_PERM_GROUPS.selfCheckinAudit,
      ATTENDANCE_PERM_GROUPS.selfCheckinView,
    );
    const page = data?.page ?? 1;
    const pageSize = data?.pageSize ?? 25;
    const result = data?.result ?? "all";
    const where = {
      organization_id: orgId,
      ...(branchFilter ? { branch_id: { in: branchFilter } } : {}),
      ...(result !== "all" ? { verification_result: result } : {}),
    };
    const prisma = getPrisma();
    const [total, rows] = await Promise.all([
      prisma.self_checkin_attempts.count({ where }),
      prisma.self_checkin_attempts.findMany({
        where,
        include: {
          branches: { select: { name: true } },
          members: { select: { member_number: true, first_name: true, last_name: true } },
        },
        orderBy: { created_at: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    return {
      items: rows.map((r) => ({
        id: r.id,
        branchName: r.branches.name,
        memberNumber: r.members.member_number,
        memberName: `${r.members.first_name} ${r.members.last_name}`.trim(),
        verificationMethod: r.verification_method,
        verificationResult: r.verification_result,
        withinGeofence: r.within_geofence,
        distanceMeters: r.distance_meters !== null ? Number(r.distance_meters) : null,
        accuracyMeters: r.accuracy_meters !== null ? Number(r.accuracy_meters) : null,
        riskFlags: Array.isArray(r.risk_flags) ? (r.risk_flags as string[]) : [],
        denialReasonCode: r.denial_reason_code,
        createdAt: r.created_at.toISOString(),
      })),
      total,
      page,
      pageSize,
    };
  });

export const listAttendanceAuditFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z
      .object({
        branchId: z.string().uuid().optional(),
        page: z.number().int().min(1).default(1),
        pageSize: z.number().int().min(1).max(100).default(25),
      })
      .strict()
      .optional()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, undefined);
    const branchFilter = await resolveAttendanceBranchFilter(
      session,
      orgId,
      data?.branchId ?? null,
      ATTENDANCE_PERM_GROUPS.selfCheckinAudit,
      ATTENDANCE_PERM_GROUPS.selfCheckinAudit,
    );
    const page = data?.page ?? 1;
    const pageSize = data?.pageSize ?? 25;
    const where = {
      organization_id: orgId,
      entity_type: { in: ["attendance_record", "self_checkin_request", "branch_qr_code", "access_policy"] },
      ...(branchFilter ? { branch_id: { in: branchFilter } } : {}),
    };
    const prisma = getPrisma();
    const [total, logs, branches] = await Promise.all([
      prisma.audit_logs.count({ where }),
      prisma.audit_logs.findMany({
        where,
        include: {
          app_users: { select: { full_name: true, email: true } },
        },
        orderBy: { created_at: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      prisma.branches.findMany({
        where: { organization_id: orgId },
        select: { id: true, name: true },
      }),
    ]);
    const branchNameMap = new Map(branches.map((b) => [b.id, b.name]));

    return {
      items: logs.map((l) => ({
        id: l.id,
        action: l.action,
        entityType: l.entity_type,
        entityId: l.entity_id,
        branchName: l.branch_id ? (branchNameMap.get(l.branch_id) ?? null) : null,
        actorName: l.app_users?.full_name ?? l.app_users?.email ?? "System",
        ipAddress: l.ip_address ?? null,
        createdAt: l.created_at.toISOString(),
      })),
      total,
      page,
      pageSize,
    };
  });
