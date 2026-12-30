import type { Prisma, PrismaClient } from "@/server/db/generated/prisma/client";
import { expandOccurrences } from "./recurrence";
import { buildHorizonWindow, evaluateSchedulingConflicts } from "./conflicts";
import {
  acquireSchedulingLocks,
  loadBranchSnapshot,
  loadClassSnapshot,
  loadFacilitySnapshot,
  loadTrainerSnapshots,
  mapPgSchedulingError,
  persistConflicts,
} from "./conflict-repo";
import { loadEffectiveSchedulingSettings } from "./settings-repo";
import { dateToIsoDate, dbTimeToHm, todayIsoInTimezone } from "./timezone";
import { resolveBookingAvailability } from "./lifecycle";
import { recordScheduleChange } from "./audit";
import { queueSchedulingDomainEvent } from "./notifications";
import { insertClassSession, insertClassSessionTrainer } from "./db-inserts";
import type {
  MonthlyPattern,
  RecurrenceEndCondition,
  RecurrenceType,
  SchedulingConflict,
  TrainerAssignmentRole,
} from "./types";

export interface GenerationRunSummary {
  logId: string;
  scheduleId: string;
  status: "completed" | "partial_failure" | "failed";
  windowStart: string;
  windowEnd: string;
  generatedCount: number;
  skippedCount: number;
  conflictCount: number;
  failedCount: number;
  conflicts: SchedulingConflict[];
  errors: Array<{ occurrenceKey: string; code: string; message: string }>;
}

/**
 * Idempotent recurring session generator for a single `class_schedules` series.
 * - Uses floating-local `rrule` + `@date-fns/tz` DST-safe UTC conversion.
 * - Skips occurrences already persisted (by `original_occurrence_key` OR `occurrence_date`)
 *   and skips active `skip` exceptions.
 * - Runs conflict checks and records persistent `class_schedule_conflicts` +
 *   `class_schedule_generation_logs` rows. Safe to retry at any time.
 */
export async function generateSessionsForSeries(
  prisma: PrismaClient,
  params: {
    organizationId: string;
    scheduleId: string;
    actorUserId: string | null;
    triggerSource: "manual" | "publish" | "cron" | "retry" | "series_update";
    windowStart?: string;
    windowEnd?: string;
    retryOfLogId?: string | null;
    allowWarningOverride?: boolean;
    publishAsDraft?: boolean;
    requestMeta?: { requestId?: string | null; ipAddress?: string | null; userAgent?: string | null };
  },
): Promise<GenerationRunSummary> {
  const series = await prisma.class_schedules.findFirst({
    where: {
      organization_id: params.organizationId,
      id: params.scheduleId,
    },
    include: {
      class_schedule_trainers: true,
      class_schedule_exceptions: {
        where: { status: "active" },
      },
    },
  });

  if (!series) {
    throw new Error("Schedule series not found.");
  }

  const settings = await loadEffectiveSchedulingSettings(prisma, params.organizationId, series.branch_id);
  const branchToday = todayIsoInTimezone(series.timezone || "UTC");
  const startIso = dateToIsoDate(series.start_date);
  const endIso = series.end_date ? dateToIsoDate(series.end_date) : null;
  const horizonDays = series.generation_horizon_days ?? settings.defaultGenerationHorizonDays;

  const defaults = buildHorizonWindow(branchToday, startIso, endIso, horizonDays);
  const windowStart = params.windowStart ?? defaults.windowStart;
  const windowEnd = params.windowEnd ?? defaults.windowEnd;

  // class_schedule_generation_logs is protected by an append-only immutability trigger
  // (UPDATE/DELETE forbidden). Capture startedAt now and insert the finalized row once.
  const startedAt = new Date();
  const baseLogData = {
    organization_id: params.organizationId,
    branch_id: series.branch_id,
    schedule_id: series.id,
    trigger_source: params.triggerSource,
    window_start: new Date(`${windowStart}T00:00:00Z`),
    window_end: new Date(`${windowEnd}T00:00:00Z`),
    retry_of_log_id: params.retryOfLogId ?? null,
    started_at: startedAt,
    triggered_by: params.actorUserId,
  };

  let generatedCount = 0;
  let skippedCount = 0;
  let conflictCount = 0;
  let failedCount = 0;
  const allConflicts: SchedulingConflict[] = [];
  const errors: Array<{ occurrenceKey: string; code: string; message: string }> = [];

  try {
    const durationMinutes =
      series.duration_minutes ??
      Math.max(
        1,
        Math.round(
          (series.local_end_time.getTime() - series.local_start_time.getTime()) / 60_000,
        ),
      );

    const skipDates = new Set<string>(
      series.exceptions_dates.map((d) => dateToIsoDate(d)),
    );
    const skipKeys = new Set<string>();
    for (const exc of series.class_schedule_exceptions) {
      if (exc.exception_type === "skip") {
        skipKeys.add(exc.occurrence_key);
        skipDates.add(dateToIsoDate(exc.occurrence_date));
      }
    }

    const occurrences = expandOccurrences(
      {
        recurrenceType: series.recurrence_type as RecurrenceType,
        recurrenceInterval: series.recurrence_interval,
        startDate: startIso,
        endCondition: series.end_condition as RecurrenceEndCondition,
        endDate: endIso,
        maxOccurrences: series.max_occurrences,
        weekdays: series.weekdays,
        monthlyPattern: (series.monthly_pattern ?? null) as MonthlyPattern | null,
        localStartTime: dbTimeToHm(series.local_start_time),
        durationMinutes,
        timezone: series.timezone || "UTC",
        excludedDates: Array.from(skipDates),
      },
      windowStart,
      windowEnd,
      settings.maxOccurrencesPerRequest,
    );

    const existing = await prisma.class_sessions.findMany({
      where: {
        organization_id: params.organizationId,
        schedule_id: series.id,
      },
      select: { original_occurrence_key: true, occurrence_date: true },
    });
    const existingKeys = new Set(
      existing.map((e) => e.original_occurrence_key).filter((k): k is string => Boolean(k)),
    );
    const existingDates = new Set(existing.map((e) => dateToIsoDate(e.occurrence_date)));

    const rangeStart = new Date(`${windowStart}T00:00:00Z`);
    const rangeEnd = new Date(`${windowEnd}T23:59:59Z`);

    const [branch, cls] = await Promise.all([
      loadBranchSnapshot(prisma, params.organizationId, series.branch_id, windowStart, windowEnd),
      loadClassSnapshot(prisma, params.organizationId, series.class_id),
    ]);

    if (!branch || !cls) {
      throw new Error("Referenced branch or class not found.");
    }

    const targetStatus =
      params.publishAsDraft ?? settings.defaultPublishAsDraft ? "draft" : "scheduled";

    for (const occ of occurrences) {
      if (skipKeys.has(occ.occurrenceKey) || existingKeys.has(occ.occurrenceKey) || existingDates.has(occ.occurrenceDate)) {
        skippedCount += 1;
        continue;
      }

      const [facility, trainerMap] = await Promise.all([
        series.facility_id
          ? loadFacilitySnapshot(prisma, params.organizationId, series.facility_id, series.area_id, occ.startsAt, occ.endsAt)
          : Promise.resolve(null),
        loadTrainerSnapshots(
          prisma,
          params.organizationId,
          series.class_schedule_trainers.map((t) => t.trainer_id),
          occ.startsAt,
          occ.endsAt,
        ),
      ]);

      const resolvedTrainers = series.class_schedule_trainers
        .map((t) => {
          const snap = trainerMap.get(t.trainer_id);
          return snap
            ? { snapshot: snap, role: (t.is_primary ? "lead" : t.role) as TrainerAssignmentRole }
            : null;
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);

      const evalRes = evaluateSchedulingConflicts({
        startsAt: occ.startsAt,
        endsAt: occ.endsAt,
        capacity: series.default_capacity,
        minCapacity: cls.minCapacity,
        dstIssue: occ.dstIssue,
        branch,
        cls,
        facility,
        trainers: resolvedTrainers,
        settings,
      });

      if (evalRes.hasBlocking || (evalRes.hasWarning && !params.allowWarningOverride && targetStatus === "scheduled" && !settings.allowWarningOverrides)) {
        conflictCount += 1;
        allConflicts.push(...evalRes.conflicts);
        await prisma.$transaction(async (tx) => {
          await persistConflicts(tx, {
            organizationId: params.organizationId,
            branchId: series.branch_id,
            scheduleId: series.id,
            conflicts: evalRes.conflicts,
            responsibleUserId: params.actorUserId,
          });
        });
        errors.push({
          occurrenceKey: occ.occurrenceKey,
          code: evalRes.conflicts[0]?.code ?? "CONFLICT",
          message: evalRes.conflicts.map((c) => c.message).join("; "),
        });
        continue;
      }

      try {
        await prisma.$transaction(async (tx) => {
          await acquireSchedulingLocks(
            tx,
            params.organizationId,
            series.facility_id,
            series.class_schedule_trainers.map((t) => t.trainer_id),
          );

          const bookingOpenMin = series.booking_open_offset_minutes ?? settings.defaultBookingOpenMinutesBefore;
          const bookingCloseMin = series.booking_close_offset_minutes ?? settings.defaultBookingCloseMinutesBefore;
          const bookingAvailability = resolveBookingAvailability({
            sessionStatus: targetStatus,
            startsAt: occ.startsAt,
            capacity: series.default_capacity,
            bookedCount: 0,
            bookingOpenMinutesBefore: bookingOpenMin,
            bookingCloseMinutesBefore: bookingCloseMin,
          });

          const createdSession = await insertClassSession(tx, {
            organizationId: params.organizationId,
            branchId: series.branch_id,
            classId: series.class_id,
            scheduleId: series.id,
            occurrenceDate: occ.occurrenceDate,
            originalOccurrenceKey: occ.occurrenceKey,
            facilityId: series.facility_id,
            areaId: series.area_id,
            startsAt: occ.startsAt,
            endsAt: occ.endsAt,
            timezone: occ.timezone,
            durationMinutes: occ.durationMinutes,
            capacity: series.default_capacity,
            minCapacity: cls.minCapacity,
            sessionType: series.recurrence_type === "one_time" ? "one_time" : "recurring",
            status: targetStatus,
            bookingAvailability,
            setupBufferMinutes: settings.setupBufferMinutes,
            cleanupBufferMinutes: settings.cleanupBufferMinutes,
            createdBy: params.actorUserId,
            updatedBy: params.actorUserId,
          });

          for (const t of series.class_schedule_trainers) {
            await insertClassSessionTrainer(tx, {
              organizationId: params.organizationId,
              sessionId: createdSession.id,
              trainerId: t.trainer_id,
              role: (t.is_primary ? "lead" : t.role) as TrainerAssignmentRole,
              startsAt: occ.startsAt,
              endsAt: occ.endsAt,
              sessionStatus: targetStatus,
              trainerBufferMinutes: settings.trainerBufferMinutes,
              assignedBy: params.actorUserId,
            });
          }

          await tx.session_status_history.create({
            data: {
              organization_id: params.organizationId,
              session_id: createdSession.id,
              from_status: null,
              to_status: targetStatus,
              reason: `Generated from series ${series.series_code ?? series.id.slice(0, 8)}`,
              actor_user_id: params.actorUserId,
            },
          });

          if (evalRes.conflicts.length > 0) {
            await persistConflicts(tx, {
              organizationId: params.organizationId,
              branchId: series.branch_id,
              scheduleId: series.id,
              sessionId: createdSession.id,
              conflicts: evalRes.conflicts,
              responsibleUserId: params.actorUserId,
            });
          }

          if (targetStatus === "scheduled" && settings.notifyMembersOnChange) {
            await queueSchedulingDomainEvent(tx, {
              organizationId: params.organizationId,
              branchId: series.branch_id,
              eventType: "class_session.published",
              aggregateType: "class_session",
              aggregateId: createdSession.id,
              idempotencyKey: `session_pub:${createdSession.id}`,
              correlationId: params.requestMeta?.requestId ?? null,
              payload: {
                session_id: createdSession.id,
                schedule_id: series.id,
                class_name: cls.name,
                branch_name: branch.name,
                starts_at: occ.startsAt.toISOString(),
              },
            });
          }
        });

        existingKeys.add(occ.occurrenceKey);
        existingDates.add(occ.occurrenceDate);
        generatedCount += 1;
      } catch (err) {
        const mapped = mapPgSchedulingError(err);
        if (mapped?.isUnique) {
          skippedCount += 1;
          continue;
        }
        failedCount += 1;
        errors.push({
          occurrenceKey: occ.occurrenceKey,
          code: mapped?.isOverlap ? "DB_CONCURRENCY_OVERLAP" : "GENERATION_ERROR",
          message: mapped?.message ?? (err instanceof Error ? err.message : "Unknown error"),
        });
      }
    }

    const finalStatus: "completed" | "partial_failure" | "failed" =
      failedCount > 0 && generatedCount === 0
        ? "failed"
        : failedCount > 0 || conflictCount > 0
          ? "partial_failure"
          : "completed";

    const log = await prisma.$transaction(async (tx) => {
      await tx.class_schedules.update({
        where: { id: series.id },
        data: {
          last_generated_until: new Date(`${windowEnd}T00:00:00Z`),
          generation_due_at: null,
          updated_by: params.actorUserId,
        },
      });

      const createdLog = await tx.class_schedule_generation_logs.create({
        data: {
          ...baseLogData,
          status: finalStatus,
          generated_count: generatedCount,
          skipped_count: skippedCount,
          conflict_count: conflictCount,
          failed_count: failedCount,
          error_details: errors as unknown as Prisma.InputJsonValue,
          finished_at: new Date(),
        },
      });

      if (finalStatus !== "completed") {
        await queueSchedulingDomainEvent(tx, {
          organizationId: params.organizationId,
          branchId: series.branch_id,
          eventType: "class_schedule.generation_failed",
          aggregateType: "class_schedule",
          aggregateId: series.id,
          idempotencyKey: `sched_gen_fail:${createdLog.id}`,
          payload: {
            series_title: series.title ?? cls.name,
            generated_count: generatedCount,
            conflict_count: conflictCount,
            failed_count: failedCount,
          },
          affectedUserIds: params.actorUserId ? [params.actorUserId] : [],
        });
      }

      if (settings.enableAuditLog) {
        await recordScheduleChange(tx, {
          organizationId: params.organizationId,
          branchId: series.branch_id,
          scheduleId: series.id,
          entityType: "series",
          action: "schedule_series.sessions_generated",
          reason: `Generated ${generatedCount}, skipped ${skippedCount}, conflicts ${conflictCount}, failed ${failedCount} (${windowStart}..${windowEnd})`,
          actorUserId: params.actorUserId,
          requestId: params.requestMeta?.requestId ?? null,
          ipAddress: params.requestMeta?.ipAddress ?? null,
          userAgent: params.requestMeta?.userAgent ?? null,
        });
      }

      return createdLog;
    });

    // Mark rangeStart/rangeEnd usage clean
    void rangeStart;
    void rangeEnd;

    return {
      logId: log.id,
      scheduleId: series.id,
      status: finalStatus,
      windowStart,
      windowEnd,
      generatedCount,
      skippedCount,
      conflictCount,
      failedCount,
      conflicts: allConflicts,
      errors,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Generation failed unexpectedly.";
    await prisma.class_schedule_generation_logs.create({
      data: {
        ...baseLogData,
        status: "failed",
        generated_count: generatedCount,
        skipped_count: skippedCount,
        conflict_count: conflictCount,
        failed_count: Math.max(1, failedCount),
        error_details: [{ occurrenceKey: "*", code: "FATAL", message: msg }],
        finished_at: new Date(),
      },
    });
    throw err;
  }
}
