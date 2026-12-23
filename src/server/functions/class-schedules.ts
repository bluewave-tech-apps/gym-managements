import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { AppError } from "@/lib/errors";
import { getPrisma } from "@/server/db/client";
import { requireActiveSession } from "@/server/auth/authorization";
import { resolveActiveOrgId } from "@/server/auth/context";
import { getRequestMeta } from "@/server/auth/cookies";
import { logSecurityEvent } from "@/server/lib/audit";
import {
  createExceptionSchema,
  createScheduleSeriesSchema,
  updateScheduleSeriesSchema,
} from "@/features/scheduling/schemas";
import {
  requireAnySchedulingPermission,
  resolveSchedulingReadScope,
  SCHEDULING_PERM_GROUPS,
} from "@/server/scheduling/permissions";
import { loadEffectiveSchedulingSettings } from "@/server/scheduling/settings-repo";
import { expandOccurrences, serializeRRuleString } from "@/server/scheduling/recurrence";
import { buildHorizonWindow } from "@/server/scheduling/conflicts";
import {
  checkSingleSlotConflicts,
  persistConflicts,
} from "@/server/scheduling/conflict-repo";
import { generateSessionsForSeries } from "@/server/scheduling/generation";
import { recordScheduleChange } from "@/server/scheduling/audit";
import { buildShortRandomSeriesCode } from "@/server/scheduling/codes";
import { assertValidSeriesTransition } from "@/server/scheduling/lifecycle";
import { dateToIsoDate, dbTimeToHm, minutesToTimeString, timeStringToMinutes, todayIsoInTimezone } from "@/server/scheduling/timezone";
import { queueSchedulingDomainEvent } from "@/server/scheduling/notifications";
import type {
  MonthlyPattern,
  RecurrenceEndCondition,
  RecurrenceType,
  SeriesStatus,
  TrainerAssignmentRole,
} from "@/server/scheduling/types";

export const listScheduleSeriesFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid().optional(),
        branchId: z.string().uuid().nullable().optional(),
        classId: z.string().uuid().nullable().optional(),
        status: z.enum(["draft", "active", "paused", "cancelled"]).nullable().optional(),
        page: z.number().int().min(1).default(1),
        pageSize: z.number().int().min(1).max(100).default(20),
        query: z.string().max(100).optional(),
      })
      .strict()
      .parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const scope = await resolveSchedulingReadScope(session, orgId, data.branchId);

    const where = {
      organization_id: orgId,
      ...(scope.branchIds ? { branch_id: { in: scope.branchIds } } : {}),
      ...(data.classId ? { class_id: data.classId } : {}),
      ...(data.status ? { status: data.status } : {}),
      ...(data.query
        ? {
            OR: [
              { title: { contains: data.query, mode: "insensitive" as const } },
              { series_code: { contains: data.query, mode: "insensitive" as const } },
            ],
          }
        : {}),
    };

    const prisma = getPrisma();
    const [totalItems, rows] = await Promise.all([
      prisma.class_schedules.count({ where }),
      prisma.class_schedules.findMany({
        where,
        include: {
          branches: { select: { name: true, branch_code: true, timezone: true } },
          classes: { select: { name: true, code: true } },
          facilities: { select: { name: true, code: true } },
          class_schedule_trainers: {
            include: {
              trainers: {
                include: { employees: { include: { app_users: { select: { full_name: true } } } } },
              },
            },
          },
          _count: {
            select: { class_sessions: true, class_schedule_exceptions: true },
          },
        },
        orderBy: { created_at: "desc" },
        skip: (data.page - 1) * data.pageSize,
        take: data.pageSize,
      }),
    ]);

    const totalPages = Math.max(1, Math.ceil(totalItems / data.pageSize));
    return {
      items: rows.map((s) => ({
        id: s.id,
        seriesCode: s.series_code,
        title: s.title ?? s.classes.name,
        branchId: s.branch_id,
        branchName: s.branches.name,
        timezone: s.timezone,
        classId: s.class_id,
        className: s.classes.name,
        facilityId: s.facility_id,
        facilityName: s.facilities?.name ?? null,
        recurrenceType: s.recurrence_type,
        recurrenceInterval: s.recurrence_interval,
        weekdays: s.weekdays,
        startDate: dateToIsoDate(s.start_date),
        endDate: s.end_date ? dateToIsoDate(s.end_date) : null,
        endCondition: s.end_condition,
        maxOccurrences: s.max_occurrences,
        localStartTime: dbTimeToHm(s.local_start_time),
        localEndTime: dbTimeToHm(s.local_end_time),
        durationMinutes: s.duration_minutes,
        defaultCapacity: s.default_capacity,
        status: s.status,
        lastGeneratedUntil: s.last_generated_until ? dateToIsoDate(s.last_generated_until) : null,
        generationDueAt: s.generation_due_at?.toISOString() ?? null,
        sessionCount: s._count.class_sessions,
        exceptionCount: s._count.class_schedule_exceptions,
        trainers: s.class_schedule_trainers.map((t) => ({
          trainerId: t.trainer_id,
          role: t.is_primary ? "lead" : t.role,
          name:
            t.trainers.employees.app_users?.full_name ?? t.trainers.employees.employee_number,
        })),
        createdAt: s.created_at.toISOString(),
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

export const getScheduleSeriesFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid().optional(),
        seriesId: z.string().uuid(),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();

    const s = await prisma.class_schedules.findFirst({
      where: { organization_id: orgId, id: data.seriesId },
      include: {
        branches: { select: { id: true, name: true, branch_code: true, timezone: true } },
        classes: { select: { id: true, name: true, code: true, max_capacity: true, duration_minutes: true, requires_facility: true } },
        facilities: { select: { id: true, name: true, code: true, capacity: true } },
        facility_areas: { select: { id: true, name: true, capacity: true } },
        class_schedule_trainers: {
          include: {
            trainers: {
              include: { employees: { include: { app_users: { select: { full_name: true } } } } },
            },
          },
        },
        class_sessions: {
          orderBy: { starts_at: "asc" },
          take: 100,
          select: {
            id: true,
            occurrence_date: true,
            starts_at: true,
            ends_at: true,
            capacity: true,
            booked_count: true,
            status: true,
            booking_availability: true,
            is_exception: true,
          },
        },
        class_schedule_exceptions: {
          orderBy: { created_at: "desc" },
        },
        class_schedule_generation_logs: {
          orderBy: { started_at: "desc" },
          take: 20,
        },
        class_schedule_change_logs: {
          orderBy: { created_at: "desc" },
          take: 30,
          include: { app_users: { select: { full_name: true } } },
        },
      },
    });

    if (!s) throw AppError.notFound("Schedule series");
    await requireAnySchedulingPermission(session, orgId, SCHEDULING_PERM_GROUPS.viewSeries, s.branch_id);

    return {
      id: s.id,
      seriesCode: s.series_code,
      title: s.title ?? s.classes.name,
      branchId: s.branch_id,
      branchName: s.branches.name,
      timezone: s.timezone,
      classId: s.class_id,
      className: s.classes.name,
      classMaxCapacity: s.classes.max_capacity,
      facilityId: s.facility_id,
      facilityName: s.facilities?.name ?? null,
      areaId: s.area_id,
      areaName: s.facility_areas?.name ?? null,
      recurrenceType: s.recurrence_type,
      recurrenceInterval: s.recurrence_interval,
      weekdays: s.weekdays,
      monthlyPattern: s.monthly_pattern,
      rruleString: s.rrule_string,
      startDate: dateToIsoDate(s.start_date),
      endDate: s.end_date ? dateToIsoDate(s.end_date) : null,
      endCondition: s.end_condition,
      maxOccurrences: s.max_occurrences,
      localStartTime: dbTimeToHm(s.local_start_time),
      localEndTime: dbTimeToHm(s.local_end_time),
      durationMinutes: s.duration_minutes,
      defaultCapacity: s.default_capacity,
      generationHorizonDays: s.generation_horizon_days,
      lastGeneratedUntil: s.last_generated_until ? dateToIsoDate(s.last_generated_until) : null,
      generationDueAt: s.generation_due_at?.toISOString() ?? null,
      status: s.status,
      notes: s.notes,
      trainers: s.class_schedule_trainers.map((t) => ({
        trainerId: t.trainer_id,
        role: t.is_primary ? "lead" : t.role,
        name: t.trainers.employees.app_users?.full_name ?? t.trainers.employees.employee_number,
      })),
      sessions: s.class_sessions.map((cs) => ({
        id: cs.id,
        occurrenceDate: dateToIsoDate(cs.occurrence_date),
        startsAt: cs.starts_at.toISOString(),
        endsAt: cs.ends_at.toISOString(),
        capacity: cs.capacity,
        bookedCount: cs.booked_count,
        status: cs.status,
        bookingAvailability: cs.booking_availability,
        isException: cs.is_exception,
      })),
      exceptions: s.class_schedule_exceptions.map((e) => ({
        id: e.id,
        occurrenceKey: e.occurrence_key,
        occurrenceDate: dateToIsoDate(e.occurrence_date),
        exceptionType: e.exception_type,
        overridePayload: e.override_payload,
        reason: e.reason,
        status: e.status,
        createdAt: e.created_at.toISOString(),
      })),
      generationLogs: s.class_schedule_generation_logs.map((g) => ({
        id: g.id,
        triggerSource: g.trigger_source,
        windowStart: dateToIsoDate(g.window_start),
        windowEnd: dateToIsoDate(g.window_end),
        status: g.status,
        generatedCount: g.generated_count,
        skippedCount: g.skipped_count,
        conflictCount: g.conflict_count,
        failedCount: g.failed_count,
        errorDetails: g.error_details,
        startedAt: g.started_at.toISOString(),
        finishedAt: g.finished_at?.toISOString() ?? null,
      })),
      changeLogs: s.class_schedule_change_logs.map((c) => ({
        id: c.id,
        entityType: c.entity_type,
        action: c.action,
        changeScope: c.change_scope,
        fieldChanges: c.field_changes,
        reason: c.reason,
        actorName: c.app_users?.full_name ?? "System",
        createdAt: c.created_at.toISOString(),
      })),
    };
  });

export const previewScheduleValidationFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => createScheduleSeriesSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requireAnySchedulingPermission(session, orgId, SCHEDULING_PERM_GROUPS.view, data.branchId);

    const prisma = getPrisma();
    const branch = await prisma.branches.findFirst({
      where: { organization_id: orgId, id: data.branchId },
      select: { id: true, timezone: true },
    });
    if (!branch) throw AppError.notFound("Branch");

    const settings = await loadEffectiveSchedulingSettings(prisma, orgId, data.branchId);
    const tz = branch.timezone || "UTC";
    const horizon = Math.min(
      data.generationHorizonDays ?? settings.defaultGenerationHorizonDays,
      settings.maxRecurrenceHorizonDays,
    );
    const todayIso = todayIsoInTimezone(tz);
    const win = buildHorizonWindow(todayIso, data.startDate, data.endDate ?? null, horizon);

    const occurrences = expandOccurrences(
      {
        recurrenceType: data.recurrenceType,
        recurrenceInterval: data.recurrenceInterval,
        startDate: data.startDate,
        endCondition: data.endCondition,
        endDate: data.endDate ?? null,
        maxOccurrences: data.maxOccurrences ?? null,
        weekdays: data.weekdays,
        monthlyPattern: data.monthlyPattern ?? null,
        localStartTime: data.localStartTime,
        durationMinutes: data.durationMinutes,
        timezone: tz,
      },
      win.windowStart,
      win.windowEnd,
      settings.maxOccurrencesPerRequest,
    );

    const previews = [];
    for (const occ of occurrences.slice(0, 50)) {
      const check = await checkSingleSlotConflicts(prisma, {
        organizationId: orgId,
        branchId: data.branchId,
        classId: data.classId,
        facilityId: data.facilityId ?? null,
        areaId: data.areaId ?? null,
        trainers: data.trainers,
        startsAt: occ.startsAt,
        endsAt: occ.endsAt,
        capacity: data.defaultCapacity,
        dstIssue: occ.dstIssue,
        settings,
      });
      previews.push({
        occurrenceDate: occ.occurrenceDate,
        occurrenceKey: occ.occurrenceKey,
        startsAt: occ.startsAt.toISOString(),
        endsAt: occ.endsAt.toISOString(),
        timezone: occ.timezone,
        dstIssue: occ.dstIssue,
        hasBlocking: check.hasBlocking,
        hasWarning: check.hasWarning,
        conflicts: check.conflicts,
      });
    }

    return {
      timezone: tz,
      windowStart: win.windowStart,
      windowEnd: win.windowEnd,
      totalOccurrencesInWindow: occurrences.length,
      previewedCount: previews.length,
      hasBlocking: previews.some((p) => p.hasBlocking),
      hasWarning: previews.some((p) => p.hasWarning),
      previews,
    };
  });

export const createScheduleSeriesFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => createScheduleSeriesSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requireAnySchedulingPermission(session, orgId, SCHEDULING_PERM_GROUPS.createSeries, data.branchId);
    if (data.recurrenceType !== "one_time") {
      await requireAnySchedulingPermission(session, orgId, SCHEDULING_PERM_GROUPS.createRecurring, data.branchId);
    }

    const prisma = getPrisma();
    const meta = getRequestMeta();
    const settings = await loadEffectiveSchedulingSettings(prisma, orgId, data.branchId);

    if (!settings.isEnabled) {
      throw AppError.validation("Class scheduling is disabled in organization settings.");
    }
    if (data.recurrenceType === "one_time" && !settings.allowOneTimeSessions) {
      throw AppError.validation("One-time sessions are disabled by settings.");
    }
    if (data.recurrenceType !== "one_time" && !settings.allowRecurringSchedules) {
      throw AppError.validation("Recurring schedules are disabled by settings.");
    }
    if (!settings.allowedRecurrenceTypes.includes(data.recurrenceType)) {
      throw AppError.validation(`Recurrence type '${data.recurrenceType}' is not allowed by settings.`);
    }

    const branch = await prisma.branches.findFirst({
      where: { organization_id: orgId, id: data.branchId },
      select: { id: true, name: true, timezone: true },
    });
    if (!branch) throw AppError.notFound("Branch");

    const tz = branch.timezone || "UTC";
    const startMin = timeStringToMinutes(data.localStartTime);
    const localEndTimeStr = minutesToTimeString(startMin + data.durationMinutes);
    if (startMin + data.durationMinutes >= 1440) {
      throw AppError.validation("Series session cannot cross midnight in local branch time.");
    }

    const rruleStr = serializeRRuleString({
      recurrenceType: data.recurrenceType,
      recurrenceInterval: data.recurrenceInterval,
      startDate: data.startDate,
      endCondition: data.endCondition,
      endDate: data.endDate ?? null,
      maxOccurrences: data.maxOccurrences ?? null,
      weekdays: data.weekdays,
      monthlyPattern: data.monthlyPattern ?? null,
      localStartTime: data.localStartTime,
      durationMinutes: data.durationMinutes,
      timezone: tz,
    });

    if (data.acknowledgeWarnings) {
      await requireAnySchedulingPermission(session, orgId, SCHEDULING_PERM_GROUPS.overrideWarnings, data.branchId);
    }

    const seriesCode = data.seriesCode ?? buildShortRandomSeriesCode("SCH");
    const status: SeriesStatus = data.publishImmediately ? "active" : "draft";

    const created = await prisma.$transaction(async (tx) => {
      const series = await tx.class_schedules.create({
        data: {
          organization_id: orgId,
          branch_id: data.branchId,
          class_id: data.classId,
          facility_id: data.facilityId ?? null,
          area_id: data.areaId ?? null,
          title: data.title,
          series_code: seriesCode,
          recurrence_type: data.recurrenceType,
          recurrence_interval: data.recurrenceInterval,
          weekdays: data.weekdays,
          monthly_pattern: (data.monthlyPattern ?? undefined) as never,
          rrule_string: rruleStr,
          start_date: new Date(`${data.startDate}T00:00:00Z`),
          end_date: data.endDate ? new Date(`${data.endDate}T00:00:00Z`) : null,
          end_condition: data.endCondition,
          max_occurrences: data.maxOccurrences ?? null,
          local_start_time: new Date(`1970-01-01T${data.localStartTime}:00Z`),
          local_end_time: new Date(`1970-01-01T${localEndTimeStr}:00Z`),
          duration_minutes: data.durationMinutes,
          timezone: tz,
          default_capacity: data.defaultCapacity,
          booking_open_offset_minutes: data.bookingOpenOffsetMinutes ?? null,
          booking_close_offset_minutes: data.bookingCloseOffsetMinutes ?? null,
          generation_horizon_days: data.generationHorizonDays ?? settings.defaultGenerationHorizonDays,
          status,
          notes: data.notes ?? null,
          created_by: session.userId,
          updated_by: session.userId,
        },
      });

      for (const t of data.trainers) {
        await tx.class_schedule_trainers.create({
          data: {
            organization_id: orgId,
            schedule_id: series.id,
            trainer_id: t.trainerId,
            is_primary: t.role === "lead",
            role: t.role === "assistant" ? "assistant" : "lead",
          },
        });
      }

      await recordScheduleChange(tx, {
        organizationId: orgId,
        branchId: data.branchId,
        scheduleId: series.id,
        entityType: "series",
        action: "schedule_series.created",
        reason: `Created ${data.recurrenceType} series ${seriesCode}`,
        actorUserId: session.userId,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });

      if (data.acknowledgeWarnings && data.overrideReason) {
        await logSecurityEvent(
          {
            organizationId: orgId,
            branchId: data.branchId,
            actorUserId: session.userId,
            eventType: "scheduling_warning_overridden" as never,
            severity: "low",
            metadata: { scheduleId: series.id, reason: data.overrideReason },
            ...meta,
          },
          { db: tx },
        );
      }

      return series;
    });

    let generation = null;
    if (data.generateNow) {
      generation = await generateSessionsForSeries(prisma, {
        organizationId: orgId,
        scheduleId: created.id,
        actorUserId: session.userId,
        triggerSource: data.publishImmediately ? "publish" : "manual",
        allowWarningOverride: data.acknowledgeWarnings,
        publishAsDraft: !data.publishImmediately,
        requestMeta: meta,
      });
    }

    return {
      id: created.id,
      seriesCode: created.series_code,
      status: created.status,
      generation,
    };
  });

export const generateSeriesSessionsFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid().optional(),
        seriesId: z.string().uuid(),
        windowStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        windowEnd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        retryOfLogId: z.string().uuid().nullable().optional(),
        allowWarningOverride: z.boolean().default(false),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();

    const series = await prisma.class_schedules.findFirst({
      where: { organization_id: orgId, id: data.seriesId },
      select: { id: true, branch_id: true, status: true },
    });
    if (!series) throw AppError.notFound("Schedule series");

    await requireAnySchedulingPermission(session, orgId, SCHEDULING_PERM_GROUPS.generateSessions, series.branch_id);
    if (series.status === "cancelled") {
      throw AppError.conflict("Cannot generate sessions for a cancelled series.");
    }

    return generateSessionsForSeries(prisma, {
      organizationId: orgId,
      scheduleId: series.id,
      actorUserId: session.userId,
      triggerSource: data.retryOfLogId ? "retry" : "manual",
      windowStart: data.windowStart,
      windowEnd: data.windowEnd,
      retryOfLogId: data.retryOfLogId ?? null,
      allowWarningOverride: data.allowWarningOverride,
      requestMeta: getRequestMeta(),
    });
  });

export const transitionScheduleSeriesStatusFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid().optional(),
        seriesId: z.string().uuid(),
        action: z.enum(["activate", "pause", "resume", "cancel"]),
        cancelFutureSessions: z.boolean().default(false),
        reason: z.string().trim().min(2).max(500),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();
    const meta = getRequestMeta();

    const series = await prisma.class_schedules.findFirst({
      where: { organization_id: orgId, id: data.seriesId },
    });
    if (!series) throw AppError.notFound("Schedule series");

    const permGroup =
      data.action === "pause"
        ? SCHEDULING_PERM_GROUPS.deactivateSeries
        : data.action === "resume"
          ? SCHEDULING_PERM_GROUPS.resumeSeries
          : data.action === "cancel"
            ? SCHEDULING_PERM_GROUPS.cancelSeries
            : SCHEDULING_PERM_GROUPS.publish;

    await requireAnySchedulingPermission(session, orgId, permGroup, series.branch_id);

    const targetStatus: SeriesStatus =
      data.action === "activate" || data.action === "resume"
        ? "active"
        : data.action === "pause"
          ? "paused"
          : "cancelled";

    try {
      assertValidSeriesTransition(series.status as SeriesStatus, targetStatus);
    } catch (err) {
      throw AppError.conflict(err instanceof Error ? err.message : "Invalid status transition.");
    }

    return prisma.$transaction(async (tx) => {
      await tx.class_schedules.update({
        where: { id: series.id },
        data: { status: targetStatus, updated_by: session.userId },
      });

      let cancelledIds: string[] = [];
      if (targetStatus === "cancelled" && data.cancelFutureSessions) {
        const now = new Date();
        const futureSessions = await tx.class_sessions.findMany({
          where: {
            organization_id: orgId,
            schedule_id: series.id,
            starts_at: { gt: now },
            status: { in: ["draft", "scheduled"] },
          },
          select: { id: true, status: true },
        });
        cancelledIds = futureSessions.map((fs) => fs.id);
        if (cancelledIds.length > 0) {
          await tx.class_sessions.updateMany({
            where: { id: { in: cancelledIds } },
            data: {
              status: "cancelled",
              booking_availability: "closed",
              cancel_reason: data.reason,
              cancelled_at: now,
              cancelled_by: session.userId,
              updated_by: session.userId,
            },
          });
        }
      }

      await recordScheduleChange(tx, {
        organizationId: orgId,
        branchId: series.branch_id,
        scheduleId: series.id,
        entityType: "series",
        action: `schedule_series.${targetStatus}`,
        fieldChanges: [{ field: "status", oldValue: series.status, newValue: targetStatus }],
        affectedSessionIds: cancelledIds,
        reason: data.reason,
        actorUserId: session.userId,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });

      await queueSchedulingDomainEvent(tx, {
        organizationId: orgId,
        branchId: series.branch_id,
        eventType: "class_schedule.series_changed",
        aggregateType: "class_schedule",
        aggregateId: series.id,
        idempotencyKey: `series_status:${series.id}:${targetStatus}:${Date.now()}`,
        payload: {
          series_title: series.title ?? series.series_code,
          change_scope: targetStatus === "cancelled" && data.cancelFutureSessions ? "all_future_unexecuted" : "series_only",
          cancelled_sessions: cancelledIds.length,
        },
      });

      return { id: series.id, status: targetStatus, cancelledSessions: cancelledIds.length };
    });
  });

export const updateScheduleSeriesFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => updateScheduleSeriesSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();
    const meta = getRequestMeta();

    const series = await prisma.class_schedules.findFirst({
      where: { organization_id: orgId, id: data.seriesId },
    });
    if (!series) throw AppError.notFound("Schedule series");
    await requireAnySchedulingPermission(session, orgId, SCHEDULING_PERM_GROUPS.updateSeries, series.branch_id);

    return prisma.$transaction(async (tx) => {
      const nextDuration = data.durationMinutes ?? series.duration_minutes ?? 60;
      const nextStartStr = data.localStartTime ?? dbTimeToHm(series.local_start_time);
      const nextEndStr = minutesToTimeString(timeStringToMinutes(nextStartStr) + nextDuration);

      await tx.class_schedules.update({
        where: { id: series.id },
        data: {
          ...(data.title !== undefined ? { title: data.title } : {}),
          ...(data.facilityId !== undefined ? { facility_id: data.facilityId } : {}),
          ...(data.areaId !== undefined ? { area_id: data.areaId } : {}),
          ...(data.localStartTime !== undefined
            ? {
                local_start_time: new Date(`1970-01-01T${nextStartStr}:00Z`),
                local_end_time: new Date(`1970-01-01T${nextEndStr}:00Z`),
              }
            : {}),
          ...(data.durationMinutes !== undefined
            ? {
                duration_minutes: nextDuration,
                local_end_time: new Date(`1970-01-01T${nextEndStr}:00Z`),
              }
            : {}),
          ...(data.defaultCapacity !== undefined ? { default_capacity: data.defaultCapacity } : {}),
          ...(data.endDate !== undefined
            ? { end_date: data.endDate ? new Date(`${data.endDate}T00:00:00Z`) : null }
            : {}),
          ...(data.endCondition !== undefined ? { end_condition: data.endCondition } : {}),
          ...(data.maxOccurrences !== undefined ? { max_occurrences: data.maxOccurrences } : {}),
          ...(data.generationHorizonDays !== undefined ? { generation_horizon_days: data.generationHorizonDays } : {}),
          ...(data.notes !== undefined ? { notes: data.notes } : {}),
          updated_by: session.userId,
        },
      });

      if (data.trainers) {
        await tx.class_schedule_trainers.deleteMany({
          where: { organization_id: orgId, schedule_id: series.id },
        });
        for (const t of data.trainers) {
          await tx.class_schedule_trainers.create({
            data: {
              organization_id: orgId,
              schedule_id: series.id,
              trainer_id: t.trainerId,
              is_primary: t.role === "lead",
              role: t.role === "assistant" ? "assistant" : "lead",
            },
          });
        }
      }

      await recordScheduleChange(tx, {
        organizationId: orgId,
        branchId: series.branch_id,
        scheduleId: series.id,
        entityType: "series",
        action: "schedule_series.updated",
        changeScope: data.applyToFutureSessions ? "all_future_unexecuted" : null,
        reason: data.reason,
        actorUserId: session.userId,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });

      return { id: series.id };
    });
  });

export const runDueGenerationsFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid().optional() }).strict().parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requireAnySchedulingPermission(session, orgId, SCHEDULING_PERM_GROUPS.generateSessions, null);

    const prisma = getPrisma();
    const dueSeries = await prisma.class_schedules.findMany({
      where: {
        organization_id: orgId,
        status: "active",
        recurrence_type: { not: "one_time" },
        OR: [{ generation_due_at: { not: null } }, { last_generated_until: null }],
      },
      select: { id: true },
      take: 25,
    });

    const summaries = [];
    for (const s of dueSeries) {
      const sum = await generateSessionsForSeries(prisma, {
        organizationId: orgId,
        scheduleId: s.id,
        actorUserId: session.userId,
        triggerSource: "cron",
        requestMeta: getRequestMeta(),
      });
      summaries.push(sum);
    }

    return { processedSeries: summaries.length, summaries };
  });

export const listScheduleExceptionsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid().optional(),
        branchId: z.string().uuid().nullable().optional(),
        scheduleId: z.string().uuid().nullable().optional(),
      })
      .strict()
      .parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const scope = await resolveSchedulingReadScope(session, orgId, data.branchId);

    const rows = await getPrisma().class_schedule_exceptions.findMany({
      where: {
        organization_id: orgId,
        ...(scope.branchIds ? { branch_id: { in: scope.branchIds } } : {}),
        ...(data.scheduleId ? { schedule_id: data.scheduleId } : {}),
      },
      include: {
        branches: { select: { name: true } },
        class_schedules: { select: { title: true, series_code: true } },
      },
      orderBy: { created_at: "desc" },
      take: 100,
    });

    return rows.map((r) => ({
      id: r.id,
      branchId: r.branch_id,
      branchName: r.branches.name,
      scheduleId: r.schedule_id,
      seriesTitle: r.class_schedules.title ?? r.class_schedules.series_code,
      sessionId: r.session_id,
      occurrenceKey: r.occurrence_key,
      occurrenceDate: dateToIsoDate(r.occurrence_date),
      exceptionType: r.exception_type,
      overridePayload: r.override_payload,
      reason: r.reason,
      status: r.status,
      createdAt: r.created_at.toISOString(),
    }));
  });

export const createScheduleExceptionFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => createExceptionSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();
    const meta = getRequestMeta();

    const series = await prisma.class_schedules.findFirst({
      where: { organization_id: orgId, id: data.scheduleId },
    });
    if (!series) throw AppError.notFound("Schedule series");
    await requireAnySchedulingPermission(session, orgId, SCHEDULING_PERM_GROUPS.manageExceptions, series.branch_id);

    return prisma.$transaction(async (tx) => {
      const exc = await tx.class_schedule_exceptions.create({
        data: {
          organization_id: orgId,
          branch_id: series.branch_id,
          schedule_id: series.id,
          session_id: data.sessionId ?? null,
          occurrence_key: data.occurrenceKey,
          occurrence_date: new Date(`${data.occurrenceDate}T00:00:00Z`),
          exception_type: data.exceptionType,
          override_payload: data.overridePayload as never,
          reason: data.reason,
          status: "active",
          created_by: session.userId,
        },
      });

      if (data.sessionId && data.exceptionType === "skip") {
        await tx.class_sessions.update({
          where: { id: data.sessionId },
          data: {
            status: "cancelled",
            booking_availability: "closed",
            is_exception: true,
            cancel_reason: data.reason,
            cancelled_at: new Date(),
            cancelled_by: session.userId,
            updated_by: session.userId,
          },
        });
      } else if (data.sessionId) {
        await tx.class_sessions.update({
          where: { id: data.sessionId },
          data: { is_exception: true, updated_by: session.userId },
        });
      }

      await recordScheduleChange(tx, {
        organizationId: orgId,
        branchId: series.branch_id,
        scheduleId: series.id,
        sessionId: data.sessionId ?? null,
        entityType: "exception",
        action: `schedule_exception.${data.exceptionType}`,
        reason: data.reason,
        actorUserId: session.userId,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });

      return { id: exc.id };
    });
  });

export const revertScheduleExceptionFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid().optional(),
        exceptionId: z.string().uuid(),
        reason: z.string().trim().min(2).max(500),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const meta = getRequestMeta();

    return getPrisma().$transaction(async (tx) => {
      const exc = await tx.class_schedule_exceptions.findFirst({
        where: { organization_id: orgId, id: data.exceptionId },
      });
      if (!exc) throw AppError.notFound("Schedule exception");
      await requireAnySchedulingPermission(session, orgId, SCHEDULING_PERM_GROUPS.manageExceptions, exc.branch_id);

      await tx.class_schedule_exceptions.update({
        where: { id: exc.id },
        data: { status: "reverted" },
      });

      await recordScheduleChange(tx, {
        organizationId: orgId,
        branchId: exc.branch_id,
        scheduleId: exc.schedule_id,
        sessionId: exc.session_id,
        entityType: "exception",
        action: "schedule_exception.reverted",
        reason: data.reason,
        actorUserId: session.userId,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      return { ok: true };
    });
  });

export const listScheduleChangeLogsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid().optional(),
        branchId: z.string().uuid().nullable().optional(),
        entityType: z.string().max(40).nullable().optional(),
        page: z.number().int().min(1).default(1),
        pageSize: z.number().int().min(1).max(100).default(30),
      })
      .strict()
      .parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requireAnySchedulingPermission(session, orgId, SCHEDULING_PERM_GROUPS.viewAudit, data.branchId ?? null);

    const where = {
      organization_id: orgId,
      ...(data.branchId ? { branch_id: data.branchId } : {}),
      ...(data.entityType ? { entity_type: data.entityType } : {}),
    };

    const prisma = getPrisma();
    const [totalItems, rows] = await Promise.all([
      prisma.class_schedule_change_logs.count({ where }),
      prisma.class_schedule_change_logs.findMany({
        where,
        include: {
          branches: { select: { name: true } },
          app_users: { select: { full_name: true, email: true } },
          class_schedules: { select: { title: true, series_code: true } },
        },
        orderBy: { created_at: "desc" },
        skip: (data.page - 1) * data.pageSize,
        take: data.pageSize,
      }),
    ]);

    const totalPages = Math.max(1, Math.ceil(totalItems / data.pageSize));
    return {
      items: rows.map((r) => ({
        id: r.id,
        branchName: r.branches?.name ?? "Organization",
        scheduleId: r.schedule_id,
        seriesTitle: r.class_schedules?.title ?? r.class_schedules?.series_code ?? null,
        sessionId: r.session_id,
        entityType: r.entity_type,
        action: r.action,
        changeScope: r.change_scope,
        fieldChanges: r.field_changes,
        affectedSessionIds: r.affected_session_ids,
        bookingImpactPolicy: r.booking_impact_policy,
        affectedBookingCount: r.affected_booking_count,
        reason: r.reason,
        approvalRequestId: r.approval_request_id,
        actorName: r.app_users?.full_name ?? "System",
        createdAt: r.created_at.toISOString(),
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

// Suppress unused imports used as types
export type { MonthlyPattern, RecurrenceEndCondition, RecurrenceType, TrainerAssignmentRole };
void persistConflicts;
