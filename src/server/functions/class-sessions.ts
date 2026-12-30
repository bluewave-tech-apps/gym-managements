import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { AppError } from "@/lib/errors";
import { getPrisma } from "@/server/db/client";
import { requireActiveSession } from "@/server/auth/authorization";
import { resolveActiveOrgId } from "@/server/auth/context";
import { getRequestMeta } from "@/server/auth/cookies";
import { logSecurityEvent } from "@/server/lib/audit";
import {
  cancelSessionSchema,
  createSessionSchema,
  listSessionsSchema,
  rescheduleSessionSchema,
  updateSessionSchema,
} from "@/features/scheduling/schemas";
import {
  hasAnySchedulingPermission,
  requireAnySchedulingPermission,
  resolveSchedulingReadScope,
  SCHEDULING_PERM_GROUPS,
} from "@/server/scheduling/permissions";
import { loadEffectiveSchedulingSettings } from "@/server/scheduling/settings-repo";
import {
  acquireSchedulingLocks,
  checkSingleSlotConflicts,
  mapPgSchedulingError,
  persistConflicts,
} from "@/server/scheduling/conflict-repo";
import {
  assertValidSessionTransition,
  resolveBookingAvailability,
} from "@/server/scheduling/lifecycle";
import { resolveModificationScope } from "@/server/scheduling/modification-scope";
import { diffObjects, recordScheduleChange } from "@/server/scheduling/audit";
import {
  buildBookingImpactMetadata,
  getSessionBookingSummary,
} from "@/server/scheduling/booking-integration";
import { queueSchedulingDomainEvent } from "@/server/scheduling/notifications";
import { insertClassSession, insertClassSessionTrainer } from "@/server/scheduling/db-inserts";
import {
  dateToIsoDate,
  getLocalPartsInTimezone,
  localDateTimeToUtc,
  todayIsoInTimezone,
} from "@/server/scheduling/timezone";
import { submitApprovalRequestFn } from "@/server/functions/approvals";
import type {
  BookingImpactPolicy,
  SessionLifecycleStatus,
  TrainerAssignmentRole,
} from "@/server/scheduling/types";

export const getSchedulingDashboardFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid().optional(),
        branchId: z.string().uuid().nullable().optional(),
      })
      .strict()
      .parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const scope = await resolveSchedulingReadScope(session, orgId, data.branchId);
    const prisma = getPrisma();

    const now = new Date();
    const todayIso = todayIsoInTimezone("UTC", now);
    const todayStart = new Date(`${todayIso}T00:00:00Z`);
    const todayEnd = new Date(`${todayIso}T23:59:59Z`);
    const weekEnd = new Date(now.getTime() + 7 * 86_400_000);

    const baseWhere = {
      organization_id: orgId,
      ...(scope.branchIds ? { branch_id: { in: scope.branchIds } } : {}),
      ...(scope.trainerIdOnly
        ? { class_session_trainers: { some: { trainer_id: scope.trainerIdOnly } } }
        : {}),
    };

    const [
      todayCount,
      upcomingCount,
      inProgressCount,
      cancelledCount,
      trainerConflicts,
      facilityConflicts,
      sessionsForStats,
    ] = await Promise.all([
      prisma.class_sessions.count({
        where: { ...baseWhere, starts_at: { gte: todayStart, lte: todayEnd } },
      }),
      prisma.class_sessions.count({
        where: { ...baseWhere, status: "scheduled", starts_at: { gte: now, lte: weekEnd } },
      }),
      prisma.class_sessions.count({
        where: { ...baseWhere, status: "in_progress" },
      }),
      prisma.class_sessions.count({
        where: { ...baseWhere, status: "cancelled", starts_at: { gte: todayStart } },
      }),
      prisma.class_schedule_conflicts.count({
        where: {
          organization_id: orgId,
          ...(scope.branchIds ? { branch_id: { in: scope.branchIds } } : {}),
          status: { in: ["open", "acknowledged"] },
          resource_type: "trainer",
        },
      }),
      prisma.class_schedule_conflicts.count({
        where: {
          organization_id: orgId,
          ...(scope.branchIds ? { branch_id: { in: scope.branchIds } } : {}),
          status: { in: ["open", "acknowledged"] },
          resource_type: "facility",
        },
      }),
      prisma.class_sessions.findMany({
        where: { ...baseWhere, starts_at: { gte: todayStart, lte: weekEnd }, status: { not: "cancelled" } },
        select: {
          capacity: true,
          booked_count: true,
          status: true,
          branches: { select: { name: true } },
          classes: { select: { name: true } },
          class_session_trainers: {
            where: { role: { in: ["lead", "substitute"] } },
            select: {
              trainers: { select: { employees: { select: { employee_number: true, app_users: { select: { full_name: true } } } } } },
            },
          },
        },
      }),
    ]);

    let totalCap = 0;
    let totalBooked = 0;
    const byBranchMap = new Map<string, number>();
    const byClassMap = new Map<string, number>();
    const byTrainerMap = new Map<string, number>();

    for (const s of sessionsForStats) {
      totalCap += s.capacity;
      totalBooked += s.booked_count;
      byBranchMap.set(s.branches.name, (byBranchMap.get(s.branches.name) ?? 0) + 1);
      byClassMap.set(s.classes.name, (byClassMap.get(s.classes.name) ?? 0) + 1);
      for (const t of s.class_session_trainers) {
        const tn = t.trainers.employees.app_users?.full_name ?? t.trainers.employees.employee_number;
        byTrainerMap.set(tn, (byTrainerMap.get(tn) ?? 0) + 1);
      }
    }

    const toSortedList = (m: Map<string, number>) =>
      Array.from(m.entries())
        .map(([label, count]) => ({ label, count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 8);

    return {
      kpis: {
        todaySessions: todayCount,
        upcomingWeekSessions: upcomingCount,
        inProgressSessions: inProgressCount,
        cancelledSessions: cancelledCount,
        trainerConflicts,
        facilityConflicts,
        requiringAttention: trainerConflicts + facilityConflicts,
        capacityUtilizationPercent: totalCap > 0 ? Math.round((totalBooked / totalCap) * 100) : 0,
      },
      byBranch: toSortedList(byBranchMap),
      byClass: toSortedList(byClassMap),
      byTrainer: toSortedList(byTrainerMap),
    };
  });

export const listClassSessionsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => listSessionsSchema.parse(input ?? {}))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const scope = await resolveSchedulingReadScope(session, orgId, data.branchId);

    const effectiveTrainerFilter = scope.trainerIdOnly ?? data.trainerId ?? undefined;

    const where = {
      organization_id: orgId,
      ...(scope.branchIds ? { branch_id: { in: scope.branchIds } } : {}),
      ...(data.classId ? { class_id: data.classId } : {}),
      ...(data.facilityId ? { facility_id: data.facilityId } : {}),
      ...(data.scheduleId ? { schedule_id: data.scheduleId } : {}),
      ...(data.status ? { status: data.status } : {}),
      ...(data.sessionType ? { session_type: data.sessionType } : {}),
      ...(effectiveTrainerFilter
        ? { class_session_trainers: { some: { trainer_id: effectiveTrainerFilter } } }
        : {}),
      ...(data.dateFrom || data.dateTo
        ? {
            starts_at: {
              ...(data.dateFrom ? { gte: new Date(`${data.dateFrom}T00:00:00Z`) } : {}),
              ...(data.dateTo ? { lte: new Date(`${data.dateTo}T23:59:59Z`) } : {}),
            },
          }
        : {}),
      ...(data.search
        ? {
            classes: { name: { contains: data.search, mode: "insensitive" as const } },
          }
        : {}),
    };

    const prisma = getPrisma();
    const [totalItems, rows] = await Promise.all([
      prisma.class_sessions.count({ where }),
      prisma.class_sessions.findMany({
        where,
        include: {
          branches: { select: { name: true, branch_code: true, timezone: true } },
          classes: { select: { name: true, code: true, class_categories: { select: { name: true } } } },
          facilities: { select: { name: true, code: true } },
          facility_areas: { select: { name: true } },
          class_schedules: { select: { id: true, title: true, series_code: true } },
          class_session_trainers: {
            include: {
              trainers: {
                include: { employees: { include: { app_users: { select: { full_name: true } } } } },
              },
            },
          },
        },
        orderBy: { [data.sortBy]: data.sortDir },
        skip: (data.page - 1) * data.pageSize,
        take: data.pageSize,
      }),
    ]);

    const sessionIds = rows.map((s) => s.id);
    const conflictCounts =
      sessionIds.length > 0
        ? await prisma.class_schedule_conflicts.groupBy({
            by: ["session_id"],
            where: {
              organization_id: orgId,
              session_id: { in: sessionIds },
              status: { in: ["open", "acknowledged"] },
            },
            _count: { id: true },
          })
        : [];
    const openConflictCountBySession = new Map<string, number>();
    for (const c of conflictCounts) {
      if (c.session_id) {
        openConflictCountBySession.set(c.session_id, c._count.id);
      }
    }

    const totalPages = Math.max(1, Math.ceil(totalItems / data.pageSize));
    return {
      items: rows.map((s) => ({
        id: s.id,
        scheduleId: s.schedule_id,
        seriesCode: s.class_schedules?.series_code ?? null,
        seriesTitle: s.class_schedules?.title ?? null,
        branchId: s.branch_id,
        branchName: s.branches.name,
        classId: s.class_id,
        className: s.classes.name,
        categoryName: s.classes.class_categories.name,
        facilityId: s.facility_id,
        facilityName: s.facilities?.name ?? null,
        areaName: s.facility_areas?.name ?? null,
        occurrenceDate: dateToIsoDate(s.occurrence_date),
        startsAt: s.starts_at.toISOString(),
        endsAt: s.ends_at.toISOString(),
        timezone: s.timezone,
        durationMinutes: s.duration_minutes,
        capacity: s.capacity,
        minCapacity: s.min_capacity,
        bookedCount: s.booked_count,
        waitlistCount: s.waitlist_count,
        sessionType: s.session_type,
        status: s.status,
        bookingAvailability: s.booking_availability,
        isException: s.is_exception,
        openConflictCount: openConflictCountBySession.get(s.id) ?? 0,
        trainers: s.class_session_trainers.map((t) => ({
          trainerId: t.trainer_id,
          role: t.role,
          name: t.trainers.employees.app_users?.full_name ?? t.trainers.employees.employee_number,
        })),
      })),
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

export const getClassSessionFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid().optional(),
        sessionId: z.string().uuid(),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();

    const s = await prisma.class_sessions.findFirst({
      where: { organization_id: orgId, id: data.sessionId },
      include: {
        branches: { select: { id: true, name: true, branch_code: true, timezone: true } },
        classes: {
          select: {
            id: true,
            name: true,
            code: true,
            max_capacity: true,
            min_capacity: true,
            duration_minutes: true,
            requires_facility: true,
            class_categories: { select: { name: true } },
            class_types: { select: { name: true } },
          },
        },
        facilities: { select: { id: true, name: true, code: true, capacity: true, status: true } },
        facility_areas: { select: { id: true, name: true, capacity: true } },
        class_schedules: { select: { id: true, title: true, series_code: true, recurrence_type: true } },
        class_session_trainers: {
          include: {
            trainers: {
              include: { employees: { include: { app_users: { select: { full_name: true, email: true } } } } },
            },
          },
        },
        session_status_history: {
          orderBy: { created_at: "desc" },
          include: { app_users: { select: { full_name: true } } },
        },
        class_schedule_change_logs: {
          orderBy: { created_at: "desc" },
          take: 30,
          include: { app_users: { select: { full_name: true } } },
        },
        class_schedule_exceptions: { orderBy: { created_at: "desc" } },
        class_schedule_conflicts_class_schedule_conflicts_organization_id_session_idToclass_sessions: {
          orderBy: { detected_at: "desc" },
        },
        app_users_class_sessions_cancelled_byToapp_users: { select: { full_name: true } },
      },
    });

    if (!s) throw AppError.notFound("Class session");

    const canViewBranch = await hasAnySchedulingPermission(
      session,
      orgId,
      SCHEDULING_PERM_GROUPS.viewDetails,
      s.branch_id,
    );
    if (!canViewBranch) {
      const ownTrainer = s.class_session_trainers.some(
        (t) => t.trainers.employees.user_id === session.userId,
      );
      if (!ownTrainer) throw AppError.forbidden("You do not have access to this class session.");
    }

    const [bookingSummary, outboxEvents, notifications] = await Promise.all([
      prisma.$transaction((tx) => getSessionBookingSummary(tx, orgId, s.id)),
      prisma.integration_outbox_events.findMany({
        where: { organization_id: orgId, aggregate_type: "class_session", aggregate_id: s.id },
        orderBy: { created_at: "desc" },
        take: 10,
        select: { id: true, event_type: true, status: true, created_at: true, delivered_at: true },
      }),
      prisma.notifications.findMany({
        where: { organization_id: orgId, entity_type: "class_session", entity_id: s.id },
        orderBy: { created_at: "desc" },
        take: 20,
        select: { id: true, definition_code: true, status: true, channel: true, created_at: true, sent_at: true },
      }),
    ]);

    const localStart = getLocalPartsInTimezone(s.starts_at, s.timezone);

    return {
      id: s.id,
      scheduleId: s.schedule_id,
      series: s.class_schedules
        ? {
            id: s.class_schedules.id,
            title: s.class_schedules.title,
            seriesCode: s.class_schedules.series_code,
            recurrenceType: s.class_schedules.recurrence_type,
          }
        : null,
      branch: s.branches,
      cls: {
        id: s.classes.id,
        name: s.classes.name,
        code: s.classes.code,
        categoryName: s.classes.class_categories.name,
        typeName: s.classes.class_types.name,
        maxCapacity: s.classes.max_capacity,
        minCapacity: s.classes.min_capacity,
        requiresFacility: s.classes.requires_facility,
      },
      facility: s.facilities,
      area: s.facility_areas,
      occurrenceDate: dateToIsoDate(s.occurrence_date),
      localStartDate: localStart.dateIso,
      localStartTime: localStart.timeHm,
      startsAt: s.starts_at.toISOString(),
      endsAt: s.ends_at.toISOString(),
      timezone: s.timezone,
      durationMinutes: s.duration_minutes,
      setupBufferMinutes: s.setup_buffer_minutes,
      cleanupBufferMinutes: s.cleanup_buffer_minutes,
      capacity: s.capacity,
      minCapacity: s.min_capacity,
      bookedCount: s.booked_count,
      waitlistCount: s.waitlist_count,
      sessionType: s.session_type,
      status: s.status,
      bookingAvailability: s.booking_availability,
      isException: s.is_exception,
      notes: s.notes,
      cancelReason: s.cancel_reason,
      cancelledAt: s.cancelled_at?.toISOString() ?? null,
      cancelledByName: s.app_users_class_sessions_cancelled_byToapp_users?.full_name ?? null,
      trainers: s.class_session_trainers.map((t) => ({
        trainerId: t.trainer_id,
        role: t.role,
        name: t.trainers.employees.app_users?.full_name ?? t.trainers.employees.employee_number,
        email: t.trainers.employees.app_users?.email ?? null,
        trainerBufferMinutes: t.trainer_buffer_minutes,
      })),
      bookingSummary: {
        confirmedCount: bookingSummary.confirmedCount,
        pendingCount: bookingSummary.pendingCount,
        waitlistCount: bookingSummary.waitlistCount,
      },
      statusHistory: s.session_status_history.map((h) => ({
        id: h.id,
        fromStatus: h.from_status,
        toStatus: h.to_status,
        reason: h.reason,
        changeScope: h.change_scope,
        actorName: h.app_users?.full_name ?? "System",
        createdAt: h.created_at.toISOString(),
      })),
      changeLogs: s.class_schedule_change_logs.map((c) => ({
        id: c.id,
        action: c.action,
        changeScope: c.change_scope,
        fieldChanges: c.field_changes,
        reason: c.reason,
        actorName: c.app_users?.full_name ?? "System",
        approvalRequestId: c.approval_request_id,
        createdAt: c.created_at.toISOString(),
      })),
      exceptions: s.class_schedule_exceptions.map((e) => ({
        id: e.id,
        exceptionType: e.exception_type,
        reason: e.reason,
        status: e.status,
        createdAt: e.created_at.toISOString(),
      })),
      conflicts: s.class_schedule_conflicts_class_schedule_conflicts_organization_id_session_idToclass_sessions.map(
        (c) => ({
          id: c.id,
          code: c.conflict_code,
          severity: c.severity,
          status: c.status,
          message: c.message,
          suggestedResolution: c.suggested_resolution,
        }),
      ),
      outboxEvents: outboxEvents.map((e) => ({
        id: e.id,
        eventType: e.event_type,
        status: e.status,
        createdAt: e.created_at.toISOString(),
        deliveredAt: e.delivered_at?.toISOString() ?? null,
      })),
      notifications: notifications.map((n) => ({
        id: n.id,
        code: n.definition_code,
        status: n.status,
        channel: n.channel,
        createdAt: n.created_at.toISOString(),
        sentAt: n.sent_at?.toISOString() ?? null,
      })),
    };
  });

export const createClassSessionFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => createSessionSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requireAnySchedulingPermission(session, orgId, SCHEDULING_PERM_GROUPS.createSession, data.branchId);
    const meta = getRequestMeta();
    const prisma = getPrisma();

    const settings = await loadEffectiveSchedulingSettings(prisma, orgId, data.branchId);
    if (!settings.isEnabled) throw AppError.validation("Class scheduling is disabled.");
    if (data.sessionType === "one_time" && !settings.allowOneTimeSessions) {
      throw AppError.validation("One-time sessions are disabled by settings.");
    }
    if (data.sessionType === "manual" && !settings.allowManualSessions) {
      throw AppError.validation("Manual sessions are disabled by settings.");
    }
    if (data.sessionType === "replacement" && !settings.allowReplacementSessions) {
      throw AppError.validation("Replacement sessions are disabled by settings.");
    }

    const branch = await prisma.branches.findFirst({
      where: { organization_id: orgId, id: data.branchId },
      select: { id: true, name: true, timezone: true },
    });
    if (!branch) throw AppError.notFound("Branch");

    const tz = branch.timezone || "UTC";
    const { utcDate: startsAt, dstIssue } = localDateTimeToUtc(
      data.sessionDate,
      data.localStartTime,
      tz,
    );
    const endsAt = new Date(startsAt.getTime() + data.durationMinutes * 60_000);

    const check = await checkSingleSlotConflicts(prisma, {
      organizationId: orgId,
      branchId: data.branchId,
      classId: data.classId,
      facilityId: data.facilityId ?? null,
      areaId: data.areaId ?? null,
      trainers: data.trainers,
      startsAt,
      endsAt,
      capacity: data.capacity,
      minCapacity: data.minCapacity,
      dstIssue,
      settings,
    });

    if (check.hasBlocking) {
      throw AppError.conflict(
        check.conflicts.filter((c) => c.severity === "blocking").map((c) => c.message).join(" | "),
      );
    }
    if (check.hasWarning && !data.acknowledgeWarnings) {
      throw AppError.conflict(
        `Warning conflicts detected: ${check.conflicts.filter((c) => c.severity === "warning").map((c) => c.message).join(" | ")}`,
      );
    }
    if (check.hasWarning && data.acknowledgeWarnings) {
      await requireAnySchedulingPermission(session, orgId, SCHEDULING_PERM_GROUPS.overrideWarnings, data.branchId);
    }

    const targetStatus: SessionLifecycleStatus = data.publishImmediately ? "scheduled" : "draft";
    const bookingAvailability = resolveBookingAvailability({
      sessionStatus: targetStatus,
      startsAt,
      capacity: data.capacity,
      bookedCount: 0,
      bookingOpenMinutesBefore: settings.defaultBookingOpenMinutesBefore,
      bookingCloseMinutesBefore: settings.defaultBookingCloseMinutesBefore,
    });

    try {
      const created = await prisma.$transaction(async (tx) => {
        await acquireSchedulingLocks(
          tx,
          orgId,
          data.facilityId ?? null,
          data.trainers.map((t) => t.trainerId),
        );

        const s = await insertClassSession(tx, {
          organizationId: orgId,
          branchId: data.branchId,
          classId: data.classId,
          scheduleId: null,
          occurrenceDate: data.sessionDate,
          originalOccurrenceKey: null,
          facilityId: data.facilityId ?? null,
          areaId: data.areaId ?? null,
          startsAt,
          endsAt,
          timezone: tz,
          durationMinutes: data.durationMinutes,
          capacity: data.capacity,
          minCapacity: data.minCapacity,
          sessionType: data.sessionType,
          replacedSessionId: data.replacedSessionId ?? null,
          status: targetStatus,
          bookingAvailability,
          setupBufferMinutes: settings.setupBufferMinutes,
          cleanupBufferMinutes: settings.cleanupBufferMinutes,
          notes: data.notes ?? null,
          createdBy: session.userId,
          updatedBy: session.userId,
        });

        for (const t of data.trainers) {
          await insertClassSessionTrainer(tx, {
            organizationId: orgId,
            sessionId: s.id,
            trainerId: t.trainerId,
            role: t.role,
            startsAt,
            endsAt,
            sessionStatus: targetStatus,
            trainerBufferMinutes: settings.trainerBufferMinutes,
            assignedBy: session.userId,
          });
        }

        await tx.session_status_history.create({
          data: {
            organization_id: orgId,
            session_id: s.id,
            from_status: null,
            to_status: targetStatus,
            reason: `Created ${data.sessionType} session`,
            actor_user_id: session.userId,
          },
        });

        if (check.conflicts.length > 0) {
          await persistConflicts(tx, {
            organizationId: orgId,
            branchId: data.branchId,
            sessionId: s.id,
            conflicts: check.conflicts,
            responsibleUserId: session.userId,
          });
        }

        await recordScheduleChange(tx, {
          organizationId: orgId,
          branchId: data.branchId,
          sessionId: s.id,
          entityType: "session",
          action: "class_session.created",
          reason: data.notes ?? `Created ${data.sessionType} session`,
          actorUserId: session.userId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        });

        if (check.hasWarning && data.acknowledgeWarnings) {
          await logSecurityEvent(
            {
              organizationId: orgId,
              branchId: data.branchId,
              actorUserId: session.userId,
              eventType: "scheduling_warning_overridden" as never,
              severity: "low",
              metadata: { sessionId: s.id, reason: data.overrideReason },
              ...meta,
            },
            { db: tx },
          );
        }

        return s;
      });

      return { id: created.id, status: created.status };
    } catch (err) {
      const mapped = mapPgSchedulingError(err);
      if (mapped) throw AppError.conflict(mapped.message);
      throw err;
    }
  });

export const updateClassSessionFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => updateSessionSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const meta = getRequestMeta();
    const prisma = getPrisma();

    const anchor = await prisma.class_sessions.findFirst({
      where: { organization_id: orgId, id: data.sessionId },
      include: { class_session_trainers: true, classes: { select: { name: true } } },
    });
    if (!anchor) throw AppError.notFound("Class session");

    await requireAnySchedulingPermission(session, orgId, SCHEDULING_PERM_GROUPS.updateSession, anchor.branch_id);

    if (anchor.status === "completed") {
      throw AppError.conflict("Completed sessions are immutable historical records and cannot be edited.");
    }
    if (anchor.status === "cancelled") {
      throw AppError.conflict("Cancelled sessions cannot be edited.");
    }

    const settings = await loadEffectiveSchedulingSettings(prisma, orgId, anchor.branch_id);
    const seriesSessions =
      anchor.schedule_id && data.changeScope !== "this_session_only"
        ? await prisma.class_sessions.findMany({
            where: { organization_id: orgId, schedule_id: anchor.schedule_id },
            include: { class_session_trainers: true },
          })
        : [anchor];

    const scopeRes = resolveModificationScope({
      scope: anchor.schedule_id ? data.changeScope : "this_session_only",
      anchorSession: {
        id: anchor.id,
        occurrenceDate: dateToIsoDate(anchor.occurrence_date),
        startsAt: anchor.starts_at,
        endsAt: anchor.ends_at,
        status: anchor.status as SessionLifecycleStatus,
        isException: anchor.is_exception,
      },
      seriesSessions: seriesSessions.map((s) => ({
        id: s.id,
        occurrenceDate: dateToIsoDate(s.occurrence_date),
        startsAt: s.starts_at,
        endsAt: s.ends_at,
        status: s.status as SessionLifecycleStatus,
        isException: s.is_exception,
      })),
      respectExceptions: data.respectExceptions,
    });

    if (scopeRes.included.length === 0) {
      throw AppError.conflict("No editable sessions match the selected modification scope.");
    }

    const targetIds = scopeRes.included.map((s) => s.id);
    const targets = seriesSessions.filter((s) => targetIds.includes(s.id));

    try {
      const result = await prisma.$transaction(async (tx) => {
        const affectedSessionIds: string[] = [];
        let totalAffectedBookings = 0;

        for (const t of targets) {
          const tz = t.timezone || "UTC";
          const localParts = getLocalPartsInTimezone(t.starts_at, tz);
          const nextDate = data.changeScope === "this_session_only" ? (data.sessionDate ?? localParts.dateIso) : localParts.dateIso;
          const nextTime = data.localStartTime ?? localParts.timeHm;
          const nextDuration = data.durationMinutes ?? t.duration_minutes ?? 60;
          const nextStartsAt =
            data.sessionDate || data.localStartTime
              ? localDateTimeToUtc(nextDate, nextTime, tz).utcDate
              : t.starts_at;
          const nextEndsAt = new Date(nextStartsAt.getTime() + nextDuration * 60_000);
          const nextFacId = data.facilityId !== undefined ? data.facilityId : t.facility_id;
          const nextAreaId = data.areaId !== undefined ? data.areaId : t.area_id;
          const nextCap = data.capacity ?? t.capacity;
          const nextMinCap = data.minCapacity ?? t.min_capacity;

          const bk = await getSessionBookingSummary(tx, orgId, t.id);
          if (settings.preventCapacityBelowBookings && nextCap < bk.confirmedCount) {
            throw AppError.conflict(
              `Cannot reduce session capacity to ${nextCap} below ${bk.confirmedCount} confirmed booking(s).`,
            );
          }

          await acquireSchedulingLocks(
            tx,
            orgId,
            nextFacId,
            (data.trainers ?? t.class_session_trainers.map((tr) => ({ trainerId: tr.trainer_id }))).map(
              (x) => x.trainerId,
            ),
            t.id,
          );

          const beforeSnap = {
            starts_at: t.starts_at.toISOString(),
            ends_at: t.ends_at.toISOString(),
            facility_id: t.facility_id,
            area_id: t.area_id,
            capacity: t.capacity,
            booking_availability: t.booking_availability,
            notes: t.notes,
          };

          const updated = await tx.class_sessions.update({
            where: { id: t.id },
            data: {
              occurrence_date: new Date(`${nextDate}T00:00:00Z`),
              starts_at: nextStartsAt,
              ends_at: nextEndsAt,
              duration_minutes: nextDuration,
              facility_id: nextFacId,
              area_id: nextAreaId,
              capacity: nextCap,
              min_capacity: nextMinCap,
              ...(data.bookingAvailability !== undefined ? { booking_availability: data.bookingAvailability } : {}),
              ...(data.notes !== undefined ? { notes: data.notes } : {}),
              is_exception:
                anchor.schedule_id && data.changeScope === "this_session_only"
                  ? true
                  : t.is_exception,
              updated_by: session.userId,
            },
          });

          if (data.trainers) {
            await tx.class_session_trainers.deleteMany({
              where: { organization_id: orgId, session_id: t.id },
            });
            for (const tr of data.trainers) {
              await insertClassSessionTrainer(tx, {
                organizationId: orgId,
                sessionId: t.id,
                trainerId: tr.trainerId,
                role: tr.role,
                startsAt: nextStartsAt,
                endsAt: nextEndsAt,
                sessionStatus: updated.status as SessionLifecycleStatus,
                trainerBufferMinutes: settings.trainerBufferMinutes,
                assignedBy: session.userId,
              });
            }
          }

          const afterSnap = {
            starts_at: updated.starts_at.toISOString(),
            ends_at: updated.ends_at.toISOString(),
            facility_id: updated.facility_id,
            area_id: updated.area_id,
            capacity: updated.capacity,
            booking_availability: updated.booking_availability,
            notes: updated.notes,
          };
          const changes = diffObjects(beforeSnap, afterSnap, Object.keys(beforeSnap));
          const policy: BookingImpactPolicy =
            data.bookingImpactPolicy ?? settings.defaultBookingImpactPolicy;
          const impact = buildBookingImpactMetadata(
            bk,
            policy,
            settings.notifyWaitlistOnCancelOrCapacity,
          );
          totalAffectedBookings += impact.affectedBookingCount;
          affectedSessionIds.push(t.id);

          await recordScheduleChange(tx, {
            organizationId: orgId,
            branchId: t.branch_id,
            scheduleId: t.schedule_id,
            sessionId: t.id,
            entityType: "session",
            action: "class_session.updated",
            changeScope: anchor.schedule_id ? data.changeScope : "this_session_only",
            fieldChanges: changes,
            affectedSessionIds: [t.id],
            bookingImpactPolicy: impact.policy,
            affectedBookingCount: impact.affectedBookingCount,
            reason: data.reason,
            actorUserId: session.userId,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
          });

          if (settings.notifyMembersOnChange && impact.notifyMemberIds.length > 0) {
            const eventType = data.trainers
              ? "class_session.trainer_changed"
              : data.facilityId !== undefined && data.facilityId !== t.facility_id
                ? "class_session.facility_changed"
                : data.capacity !== undefined && data.capacity !== t.capacity
                  ? "class_session.capacity_changed"
                  : "class_session.time_changed";
            await queueSchedulingDomainEvent(tx, {
              organizationId: orgId,
              branchId: t.branch_id,
              eventType,
              aggregateType: "class_session",
              aggregateId: t.id,
              idempotencyKey: `session_upd:${t.id}:${Date.now()}`,
              payload: {
                session_id: t.id,
                class_name: anchor.classes.name,
                new_starts_at: updated.starts_at.toISOString(),
                old_capacity: t.capacity,
                new_capacity: updated.capacity,
                booking_impact_policy: impact.policy,
              },
              affectedMemberIds: impact.notifyMemberIds,
            });
          }
        }

        return {
          updatedCount: affectedSessionIds.length,
          skippedHistorical: scopeRes.skippedHistorical.length,
          skippedTerminal: scopeRes.skippedTerminal.length,
          skippedExceptions: scopeRes.skippedExceptions.length,
          totalAffectedBookings,
        };
      });

      return result;
    } catch (err) {
      const mapped = mapPgSchedulingError(err);
      if (mapped) throw AppError.conflict(mapped.message);
      throw err;
    }
  });

export const transitionClassSessionStatusFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid().optional(),
        sessionId: z.string().uuid(),
        action: z.enum(["publish", "start", "complete"]),
        reason: z.string().max(500).optional(),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const meta = getRequestMeta();
    const prisma = getPrisma();

    const s = await prisma.class_sessions.findFirst({
      where: { organization_id: orgId, id: data.sessionId },
      include: { classes: { select: { name: true } }, branches: { select: { name: true } } },
    });
    if (!s) throw AppError.notFound("Class session");

    const permGroup =
      data.action === "publish"
        ? SCHEDULING_PERM_GROUPS.publish
        : SCHEDULING_PERM_GROUPS.completeSession;
    await requireAnySchedulingPermission(session, orgId, permGroup, s.branch_id);

    const nextStatus: SessionLifecycleStatus =
      data.action === "publish" ? "scheduled" : data.action === "start" ? "in_progress" : "completed";

    try {
      assertValidSessionTransition(s.status as SessionLifecycleStatus, nextStatus);
    } catch (err) {
      throw AppError.conflict(err instanceof Error ? err.message : "Invalid transition.");
    }

    const settings = await loadEffectiveSchedulingSettings(prisma, orgId, s.branch_id);
    const nextBookingAvail = resolveBookingAvailability({
      sessionStatus: nextStatus,
      startsAt: s.starts_at,
      capacity: s.capacity,
      bookedCount: s.booked_count,
      bookingOpenMinutesBefore: settings.defaultBookingOpenMinutesBefore,
      bookingCloseMinutesBefore: settings.defaultBookingCloseMinutesBefore,
    });

    try {
      return await prisma.$transaction(async (tx) => {
        await tx.class_sessions.update({
          where: { id: s.id },
          data: {
            status: nextStatus,
            booking_availability: nextBookingAvail,
            updated_by: session.userId,
          },
        });
        await tx.session_status_history.create({
          data: {
            organization_id: orgId,
            session_id: s.id,
            from_status: s.status,
            to_status: nextStatus,
            reason: data.reason ?? `Transitioned to ${nextStatus}`,
            actor_user_id: session.userId,
          },
        });
        await recordScheduleChange(tx, {
          organizationId: orgId,
          branchId: s.branch_id,
          scheduleId: s.schedule_id,
          sessionId: s.id,
          entityType: "session",
          action: `class_session.${nextStatus}`,
          fieldChanges: [{ field: "status", oldValue: s.status, newValue: nextStatus }],
          reason: data.reason ?? null,
          actorUserId: session.userId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        });
        if (nextStatus === "scheduled") {
          await queueSchedulingDomainEvent(tx, {
            organizationId: orgId,
            branchId: s.branch_id,
            eventType: "class_session.published",
            aggregateType: "class_session",
            aggregateId: s.id,
            idempotencyKey: `session_pub:${s.id}`,
            payload: {
              session_id: s.id,
              class_name: s.classes.name,
              branch_name: s.branches.name,
              starts_at: s.starts_at.toISOString(),
            },
          });
        }
        return { id: s.id, status: nextStatus, bookingAvailability: nextBookingAvail };
      });
    } catch (err) {
      const mapped = mapPgSchedulingError(err);
      if (mapped) throw AppError.conflict(mapped.message);
      throw err;
    }
  });

export const cancelClassSessionFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => cancelSessionSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const meta = getRequestMeta();
    const prisma = getPrisma();

    const s = await prisma.class_sessions.findFirst({
      where: { organization_id: orgId, id: data.sessionId },
      include: { classes: { select: { name: true } }, class_session_trainers: { include: { trainers: { include: { employees: { select: { user_id: true } } } } } } },
    });
    if (!s) throw AppError.notFound("Class session");

    await requireAnySchedulingPermission(session, orgId, SCHEDULING_PERM_GROUPS.cancelSession, s.branch_id);

    try {
      assertValidSessionTransition(s.status as SessionLifecycleStatus, "cancelled");
    } catch (err) {
      throw AppError.conflict(err instanceof Error ? err.message : "Cannot cancel session.");
    }

    const settings = await loadEffectiveSchedulingSettings(prisma, orgId, s.branch_id);
    const minutesUntilStart = (s.starts_at.getTime() - Date.now()) / 60_000;
    const isLate = minutesUntilStart < settings.minCancellationNoticeMinutes;
    const policy: BookingImpactPolicy = data.bookingImpactPolicy ?? settings.defaultBookingImpactPolicy;

    if (isLate && settings.requireLateCancellationApproval && data.requestApprovalIfLate) {
      const canSelfApprove = await hasAnySchedulingPermission(
        session,
        orgId,
        SCHEDULING_PERM_GROUPS.approveChanges,
        s.branch_id,
      );
      if (!canSelfApprove) {
        const approval = await submitApprovalRequestFn({
          data: {
            organizationId: orgId,
            branchId: s.branch_id,
            requestType: "class_scheduling.late_cancel",
            entityType: "class_session",
            entityId: s.id,
            reason: data.reason,
            requestPayload: {
              sessionId: s.id,
              reason: data.reason,
              bookingImpactPolicy: policy,
              minutesUntilStart: Math.round(minutesUntilStart),
            },
          },
        });
        return {
          cancelled: false,
          approvalRequired: true,
          approvalRequestId: (approval as { id: string }).id,
          notificationsQueued: 0,
        };
      }
    }

    return prisma.$transaction(async (tx) => {
      const bk = await getSessionBookingSummary(tx, orgId, s.id);
      const impact = buildBookingImpactMetadata(
        bk,
        policy,
        settings.notifyWaitlistOnCancelOrCapacity,
      );

      await tx.class_sessions.update({
        where: { id: s.id },
        data: {
          status: "cancelled",
          booking_availability: "closed",
          cancel_reason: data.reason,
          cancelled_at: new Date(),
          cancelled_by: session.userId,
          updated_by: session.userId,
        },
      });

      await tx.session_status_history.create({
        data: {
          organization_id: orgId,
          session_id: s.id,
          from_status: s.status,
          to_status: "cancelled",
          reason: data.reason,
          actor_user_id: session.userId,
          metadata: { bookingImpactPolicy: impact.policy, affectedBookingCount: impact.affectedBookingCount },
        },
      });

      await recordScheduleChange(tx, {
        organizationId: orgId,
        branchId: s.branch_id,
        scheduleId: s.schedule_id,
        sessionId: s.id,
        entityType: "session",
        action: "class_session.cancelled",
        fieldChanges: [{ field: "status", oldValue: s.status, newValue: "cancelled" }],
        bookingImpactPolicy: impact.policy,
        affectedBookingCount: impact.affectedBookingCount,
        reason: data.reason,
        actorUserId: session.userId,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });

      const staffIds = settings.notifyStaffOnCancel
        ? s.class_session_trainers
            .map((t) => t.trainers.employees.user_id)
            .filter((u): u is string => Boolean(u))
        : [];

      const q = await queueSchedulingDomainEvent(tx, {
        organizationId: orgId,
        branchId: s.branch_id,
        eventType: "class_session.cancelled",
        aggregateType: "class_session",
        aggregateId: s.id,
        idempotencyKey: `session_cancel:${s.id}`,
        correlationId: meta.requestId,
        payload: {
          session_id: s.id,
          class_name: s.classes.name,
          starts_at: s.starts_at.toISOString(),
          reason: data.reason,
          booking_impact_policy: impact.policy,
          affected_booking_count: impact.affectedBookingCount,
        },
        affectedMemberIds: impact.notifyMemberIds,
        affectedUserIds: staffIds,
      });

      return {
        cancelled: true,
        approvalRequired: false,
        approvalRequestId: null,
        notificationsQueued: q.notificationsQueued,
        outboxQueued: q.outboxQueued,
        affectedBookingCount: impact.affectedBookingCount,
        bookingImpactPolicy: impact.policy,
      };
    });
  });

export const rescheduleClassSessionFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => rescheduleSessionSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const meta = getRequestMeta();
    const prisma = getPrisma();

    const s = await prisma.class_sessions.findFirst({
      where: { organization_id: orgId, id: data.sessionId },
      include: { class_session_trainers: true, classes: { select: { name: true } } },
    });
    if (!s) throw AppError.notFound("Class session");

    await requireAnySchedulingPermission(session, orgId, SCHEDULING_PERM_GROUPS.rescheduleSession, s.branch_id);
    if (s.status === "completed" || s.status === "cancelled") {
      throw AppError.conflict(`Cannot reschedule a ${s.status} session.`);
    }

    const settings = await loadEffectiveSchedulingSettings(prisma, orgId, s.branch_id);
    const duration = data.newDurationMinutes ?? s.duration_minutes ?? 60;
    const { utcDate: newStartsAt, dstIssue } = localDateTimeToUtc(
      data.newSessionDate,
      data.newLocalStartTime,
      s.timezone || "UTC",
    );
    const newEndsAt = new Date(newStartsAt.getTime() + duration * 60_000);
    const newFacilityId = data.newFacilityId !== undefined ? data.newFacilityId : s.facility_id;
    const newAreaId = data.newAreaId !== undefined ? data.newAreaId : s.area_id;

    const check = await checkSingleSlotConflicts(prisma, {
      organizationId: orgId,
      branchId: s.branch_id,
      classId: s.class_id,
      facilityId: newFacilityId,
      areaId: newAreaId,
      trainers: s.class_session_trainers.map((t) => ({
        trainerId: t.trainer_id,
        role: t.role as TrainerAssignmentRole,
      })),
      startsAt: newStartsAt,
      endsAt: newEndsAt,
      capacity: s.capacity,
      minCapacity: s.min_capacity,
      confirmedBookingsCount: s.booked_count,
      sessionIdToIgnore: s.id,
      dstIssue,
      settings,
    });

    if (check.hasBlocking) {
      throw AppError.conflict(
        check.conflicts.filter((c) => c.severity === "blocking").map((c) => c.message).join(" | "),
      );
    }
    if (check.hasWarning && !data.acknowledgeWarnings) {
      throw AppError.conflict(
        `Warning conflicts detected: ${check.conflicts.filter((c) => c.severity === "warning").map((c) => c.message).join(" | ")}`,
      );
    }

    try {
      return await prisma.$transaction(async (tx) => {
        await acquireSchedulingLocks(
          tx,
          orgId,
          newFacilityId,
          s.class_session_trainers.map((t) => t.trainer_id),
          s.id,
        );
        const bk = await getSessionBookingSummary(tx, orgId, s.id);
        const policy: BookingImpactPolicy = data.bookingImpactPolicy ?? settings.defaultBookingImpactPolicy;
        const impact = buildBookingImpactMetadata(bk, policy, settings.notifyWaitlistOnCancelOrCapacity);

        const updated = await tx.class_sessions.update({
          where: { id: s.id },
          data: {
            occurrence_date: new Date(`${data.newSessionDate}T00:00:00Z`),
            starts_at: newStartsAt,
            ends_at: newEndsAt,
            duration_minutes: duration,
            facility_id: newFacilityId,
            area_id: newAreaId,
            is_exception: Boolean(s.schedule_id),
            updated_by: session.userId,
          },
        });

        await recordScheduleChange(tx, {
          organizationId: orgId,
          branchId: s.branch_id,
          scheduleId: s.schedule_id,
          sessionId: s.id,
          entityType: "session",
          action: "class_session.rescheduled",
          changeScope: "this_session_only",
          fieldChanges: [
            { field: "starts_at", oldValue: s.starts_at.toISOString(), newValue: newStartsAt.toISOString() },
            { field: "ends_at", oldValue: s.ends_at.toISOString(), newValue: newEndsAt.toISOString() },
            ...(newFacilityId !== s.facility_id
              ? [{ field: "facility_id", oldValue: s.facility_id, newValue: newFacilityId }]
              : []),
          ],
          bookingImpactPolicy: impact.policy,
          affectedBookingCount: impact.affectedBookingCount,
          reason: data.reason,
          actorUserId: session.userId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        });

        const q = await queueSchedulingDomainEvent(tx, {
          organizationId: orgId,
          branchId: s.branch_id,
          eventType: "class_session.rescheduled",
          aggregateType: "class_session",
          aggregateId: s.id,
          idempotencyKey: `session_resched:${s.id}:${newStartsAt.getTime()}`,
          payload: {
            session_id: s.id,
            class_name: s.classes.name,
            old_starts_at: s.starts_at.toISOString(),
            new_starts_at: newStartsAt.toISOString(),
            booking_impact_policy: impact.policy,
            reason: data.reason,
          },
          affectedMemberIds: impact.notifyMemberIds,
        });

        return {
          id: updated.id,
          startsAt: updated.starts_at.toISOString(),
          endsAt: updated.ends_at.toISOString(),
          notificationsQueued: q.notificationsQueued,
          affectedBookingCount: impact.affectedBookingCount,
        };
      });
    } catch (err) {
      const mapped = mapPgSchedulingError(err);
      if (mapped) throw AppError.conflict(mapped.message);
      throw err;
    }
  });

export const deleteDraftSessionFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid().optional(), sessionId: z.string().uuid() }).strict().parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const meta = getRequestMeta();

    return getPrisma().$transaction(async (tx) => {
      const s = await tx.class_sessions.findFirst({
        where: { organization_id: orgId, id: data.sessionId },
      });
      if (!s) throw AppError.notFound("Class session");
      await requireAnySchedulingPermission(session, orgId, SCHEDULING_PERM_GROUPS.deleteSession, s.branch_id);
      if (s.status !== "draft") {
        throw AppError.conflict("Only draft sessions can be deleted. Cancel published sessions instead.");
      }

      await tx.class_session_trainers.deleteMany({ where: { organization_id: orgId, session_id: s.id } });
      await tx.session_status_history.deleteMany({ where: { organization_id: orgId, session_id: s.id } });
      await tx.class_sessions.delete({ where: { id: s.id } });

      await recordScheduleChange(tx, {
        organizationId: orgId,
        branchId: s.branch_id,
        scheduleId: s.schedule_id,
        entityType: "session",
        action: "class_session.draft_deleted",
        reason: `Deleted draft session ${s.id}`,
        actorUserId: session.userId,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      return { ok: true };
    });
  });

export const exportSessionsCsvFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => listSessionsSchema.parse(input ?? {}))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requireAnySchedulingPermission(session, orgId, SCHEDULING_PERM_GROUPS.export, data.branchId ?? null);
    const scope = await resolveSchedulingReadScope(session, orgId, data.branchId);

    const rows = await getPrisma().class_sessions.findMany({
      where: {
        organization_id: orgId,
        ...(scope.branchIds ? { branch_id: { in: scope.branchIds } } : {}),
        ...(data.classId ? { class_id: data.classId } : {}),
        ...(data.facilityId ? { facility_id: data.facilityId } : {}),
        ...(data.status ? { status: data.status } : {}),
        ...(data.dateFrom || data.dateTo
          ? {
              starts_at: {
                ...(data.dateFrom ? { gte: new Date(`${data.dateFrom}T00:00:00Z`) } : {}),
                ...(data.dateTo ? { lte: new Date(`${data.dateTo}T23:59:59Z`) } : {}),
              },
            }
          : {}),
      },
      include: {
        branches: { select: { name: true } },
        classes: { select: { name: true } },
        facilities: { select: { name: true } },
        class_session_trainers: {
          include: { trainers: { include: { employees: { include: { app_users: { select: { full_name: true } } } } } } },
        },
      },
      orderBy: { starts_at: "asc" },
      take: 2000,
    });

    const sanitize = (v: unknown) => {
      const s = String(v ?? "");
      return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
    };
    const esc = (v: unknown) => `"${sanitize(v).replace(/"/g, '""')}"`;
    const header = ["Date", "Start (UTC)", "End (UTC)", "Timezone", "Branch", "Class", "Facility", "Trainers", "Capacity", "Booked", "Status", "Booking Availability"].join(",");
    const lines = rows.map((s) =>
      [
        dateToIsoDate(s.occurrence_date),
        s.starts_at.toISOString(),
        s.ends_at.toISOString(),
        s.timezone,
        s.branches.name,
        s.classes.name,
        s.facilities?.name ?? "",
        s.class_session_trainers.map((t) => t.trainers.employees.app_users?.full_name ?? t.trainers.employees.employee_number).join("; "),
        s.capacity,
        s.booked_count,
        s.status,
        s.booking_availability,
      ]
        .map(esc)
        .join(","),
    );
    return { csv: [header, ...lines].join("\n"), rowCount: rows.length };
  });
