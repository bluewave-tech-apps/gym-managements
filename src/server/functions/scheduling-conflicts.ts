import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { AppError } from "@/lib/errors";
import { getPrisma } from "@/server/db/client";
import { requireActiveSession } from "@/server/auth/authorization";
import { resolveActiveOrgId } from "@/server/auth/context";
import { getRequestMeta } from "@/server/auth/cookies";
import { logSecurityEvent } from "@/server/lib/audit";
import { resolveConflictSchema } from "@/features/scheduling/schemas";
import {
  requireAnySchedulingPermission,
  resolveSchedulingReadScope,
  SCHEDULING_PERM_GROUPS,
} from "@/server/scheduling/permissions";
import { recordScheduleChange } from "@/server/scheduling/audit";
import { checkSingleSlotConflicts, persistConflicts } from "@/server/scheduling/conflict-repo";
import { loadEffectiveSchedulingSettings } from "@/server/scheduling/settings-repo";
import type { TrainerAssignmentRole } from "@/server/scheduling/types";

export const listSchedulingConflictsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid().optional(),
        branchId: z.string().uuid().nullable().optional(),
        status: z.enum(["open", "acknowledged", "resolved", "dismissed"]).nullable().optional(),
        severity: z.enum(["blocking", "warning", "informational"]).nullable().optional(),
        resourceType: z.enum(["trainer", "facility", "branch", "capacity", "equipment", "timezone"]).nullable().optional(),
        page: z.number().int().min(1).default(1),
        pageSize: z.number().int().min(1).max(100).default(25),
      })
      .strict()
      .parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requireAnySchedulingPermission(session, orgId, SCHEDULING_PERM_GROUPS.viewConflicts, data.branchId ?? null);
    const scope = await resolveSchedulingReadScope(session, orgId, data.branchId);

    const where = {
      organization_id: orgId,
      ...(scope.branchIds ? { branch_id: { in: scope.branchIds } } : {}),
      ...(data.status ? { status: data.status } : {}),
      ...(data.severity ? { severity: data.severity } : {}),
      ...(data.resourceType ? { resource_type: data.resourceType } : {}),
    };

    const prisma = getPrisma();
    const [totalItems, rows] = await Promise.all([
      prisma.class_schedule_conflicts.count({ where }),
      prisma.class_schedule_conflicts.findMany({
        where,
        include: {
          branches: { select: { name: true, branch_code: true } },
          class_schedules: { select: { title: true, series_code: true } },
          class_sessions_class_schedule_conflicts_organization_id_session_idToclass_sessions: {
            select: { starts_at: true, ends_at: true, classes: { select: { name: true } } },
          },
          app_users_class_schedule_conflicts_resolved_byToapp_users: { select: { full_name: true } },
          app_users_class_schedule_conflicts_responsible_user_idToapp_users: { select: { full_name: true } },
        },
        orderBy: [{ detected_at: "desc" }],
        skip: (data.page - 1) * data.pageSize,
        take: data.pageSize,
      }),
    ]);

    const totalPages = Math.max(1, Math.ceil(totalItems / data.pageSize));
    return {
      items: rows.map((r) => {
        const sess = r.class_sessions_class_schedule_conflicts_organization_id_session_idToclass_sessions;
        return {
          id: r.id,
          branchId: r.branch_id,
          branchName: r.branches.name,
          scheduleId: r.schedule_id,
          seriesTitle: r.class_schedules?.title ?? null,
          sessionId: r.session_id,
          sessionClassName: sess?.classes.name ?? null,
          conflictingSessionId: r.conflicting_session_id,
          resourceType: r.resource_type,
          resourceId: r.resource_id,
          conflictCode: r.conflict_code,
          severity: r.severity,
          status: r.status,
          message: r.message,
          suggestedResolution: r.suggested_resolution,
          conflictStartsAt: r.conflict_starts_at?.toISOString() ?? null,
          conflictEndsAt: r.conflict_ends_at?.toISOString() ?? null,
          responsibleName: r.app_users_class_schedule_conflicts_responsible_user_idToapp_users?.full_name ?? null,
          resolutionNote: r.resolution_note,
          resolvedByName: r.app_users_class_schedule_conflicts_resolved_byToapp_users?.full_name ?? null,
          resolvedAt: r.resolved_at?.toISOString() ?? null,
          detectedAt: r.detected_at.toISOString(),
        };
      }),
      pagination: {
        page: data.page,
        pageSize: data.pageSize,
        totalItems,
        totalPages,
        hasNextPage: data.page < totalPages,
        hasPreviousPage: data.page > 1,
      },
    };
  });

export const resolveSchedulingConflictFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => resolveConflictSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const meta = getRequestMeta();
    const prisma = getPrisma();

    return prisma.$transaction(async (tx) => {
      const existing = await tx.class_schedule_conflicts.findFirst({
        where: { organization_id: orgId, id: data.conflictId },
      });
      if (!existing) throw AppError.notFound("Scheduling conflict");

      await requireAnySchedulingPermission(
        session,
        orgId,
        SCHEDULING_PERM_GROUPS.resolveConflicts,
        existing.branch_id,
      );

      if (data.action === "acknowledge" && existing.severity === "blocking") {
        throw AppError.conflict(
          "Blocking conflicts cannot be acknowledged away; resolve the underlying overlap or resource issue.",
        );
      }

      const nextStatus =
        data.action === "acknowledge"
          ? "acknowledged"
          : data.action === "resolve"
            ? "resolved"
            : "dismissed";

      const updated = await tx.class_schedule_conflicts.update({
        where: { id: existing.id },
        data: {
          status: nextStatus,
          resolution_note: data.note,
          resolved_by: session.userId,
          resolved_at: nextStatus === "acknowledged" ? null : new Date(),
        },
      });

      await recordScheduleChange(tx, {
        organizationId: orgId,
        branchId: existing.branch_id,
        scheduleId: existing.schedule_id,
        sessionId: existing.session_id,
        entityType: "conflict",
        action: `scheduling_conflict.${nextStatus}`,
        fieldChanges: [{ field: "status", oldValue: existing.status, newValue: nextStatus }],
        reason: data.note,
        actorUserId: session.userId,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });

      if (nextStatus === "resolved") {
        await logSecurityEvent(
          {
            organizationId: orgId,
            branchId: existing.branch_id,
            actorUserId: session.userId,
            eventType: "scheduling_conflict_resolved" as never,
            severity: "info",
            metadata: { conflictId: existing.id, conflictCode: existing.conflict_code, note: data.note },
            ...meta,
          },
          { db: tx },
        );
      }

      return { id: updated.id, status: updated.status };
    });
  });

export const rescanBranchConflictsFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid().optional(),
        branchId: z.string().uuid(),
        daysAhead: z.number().int().min(1).max(180).default(30),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requireAnySchedulingPermission(session, orgId, SCHEDULING_PERM_GROUPS.viewConflicts, data.branchId);

    const prisma = getPrisma();
    const settings = await loadEffectiveSchedulingSettings(prisma, orgId, data.branchId);
    const now = new Date();
    const end = new Date(now.getTime() + data.daysAhead * 86_400_000);

    const sessions = await prisma.class_sessions.findMany({
      where: {
        organization_id: orgId,
        branch_id: data.branchId,
        status: { in: ["draft", "scheduled"] },
        starts_at: { gte: now, lte: end },
      },
      include: { class_session_trainers: true },
    });

    let scanned = 0;
    let newConflicts = 0;

    for (const s of sessions) {
      scanned += 1;
      const evalRes = await checkSingleSlotConflicts(prisma, {
        organizationId: orgId,
        branchId: s.branch_id,
        classId: s.class_id,
        facilityId: s.facility_id,
        areaId: s.area_id,
        trainers: s.class_session_trainers.map((t) => ({
          trainerId: t.trainer_id,
          role: t.role as TrainerAssignmentRole,
        })),
        startsAt: s.starts_at,
        endsAt: s.ends_at,
        capacity: s.capacity,
        minCapacity: s.min_capacity,
        confirmedBookingsCount: s.booked_count,
        sessionIdToIgnore: s.id,
        settings,
      });

      if (evalRes.conflicts.length > 0) {
        newConflicts += await prisma.$transaction((tx) =>
          persistConflicts(tx, {
            organizationId: orgId,
            branchId: s.branch_id,
            scheduleId: s.schedule_id,
            sessionId: s.id,
            conflicts: evalRes.conflicts,
            responsibleUserId: session.userId,
          }),
        );
      }
    }

    return { scannedSessions: scanned, newConflictsCreated: newConflicts };
  });
