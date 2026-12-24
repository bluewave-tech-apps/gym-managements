import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { AppError, ErrorCodes } from "@/lib/errors";
import { getPrisma } from "@/server/db/client";
import { requireActiveSession } from "@/server/auth/authorization";
import { resolveActiveOrgId } from "@/server/auth/context";
import { getRequestMeta } from "@/server/auth/cookies";
import { logAuditEvent, logSecurityEvent } from "@/server/lib/audit";
import {
  TRAINING_PERM_GROUPS,
  findMemberIdForUser,
  findTrainerIdForUser,
  hasAnyTrainingPermission,
  isTrainerAssignedToProgram,
  requireAnyTrainingPermission,
  resolveTrainingReadScope,
} from "@/server/training-programs/permissions";
import { resolveTrainingSettings } from "@/server/training-programs/settings";
import { parseIsoDate, toIsoDate } from "@/server/training-programs/dates";
import {
  computeMissedWorkouts,
  validateExerciseLogActuals,
} from "@/server/training-programs/workouts";
import { queueTrainingNotification } from "@/server/training-programs/notifications";
import type { MeasurementType } from "@/server/training-programs/validation";
import { isoDateSchema } from "@/features/training-programs/schemas";

function formatMemberName(m: {
  first_name: string;
  last_name: string;
  member_number: string;
}): string {
  return [m.first_name, m.last_name].filter(Boolean).join(" ").trim() || m.member_number;
}

/**
 * On-demand workout materialization: creates a member_workout_sessions row
 * (and initial exercise log stubs from the snapshot session) if not already created.
 * Enforces unique (member_program_id, member_program_session_id, scheduled_date).
 */
export const startOrMaterializeWorkoutFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid().optional(),
        assignmentId: z.string().uuid(),
        snapshotSessionId: z.string().uuid(),
        scheduledDate: isoDateSchema.optional(),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();

    const prog = await prisma.member_training_programs.findFirst({
      where: { organization_id: orgId, id: data.assignmentId },
    });
    if (!prog) throw AppError.notFound("Program assignment");

    const memberId = await findMemberIdForUser(orgId, session.userId);
    const trainerId = await findTrainerIdForUser(orgId, session.userId);
    const isOwnMember = Boolean(memberId && memberId === prog.member_id);
    const isAssignedTrainer = Boolean(
      trainerId && (await isTrainerAssignedToProgram(orgId, prog.id, trainerId)),
    );

    const canLogOwn =
      isOwnMember &&
      (await hasAnyTrainingPermission(session, orgId, TRAINING_PERM_GROUPS.workoutsLogOwn));
    const canLogAssigned =
      isAssignedTrainer &&
      (await hasAnyTrainingPermission(
        session,
        orgId,
        TRAINING_PERM_GROUPS.workoutsLogAssigned,
        prog.branch_id,
      ));
    const canLogStaff =
      session.isPlatformAdmin ||
      (await hasAnyTrainingPermission(
        session,
        orgId,
        TRAINING_PERM_GROUPS.assignmentsCreate,
        prog.branch_id,
      ));

    if (!canLogOwn && !canLogAssigned && !canLogStaff) {
      throw AppError.forbidden("You do not have permission to start or log this workout.");
    }

    const settings = await resolveTrainingSettings(orgId, prog.branch_id);
    if (isOwnMember && !canLogStaff && !settings.allowMemberWorkoutLogging) {
      throw AppError.forbidden("Member workout self-logging is disabled in settings.");
    }
    if (isAssignedTrainer && !canLogStaff && !settings.allowTrainerWorkoutLogging) {
      throw AppError.forbidden("Trainer workout logging is disabled in settings.");
    }

    const snapSess = await prisma.member_program_sessions.findFirst({
      where: {
        organization_id: orgId,
        member_program_id: prog.id,
        id: data.snapshotSessionId,
      },
      include: { member_program_exercises: { orderBy: { sequence_order: "asc" } } },
    });
    if (!snapSess) throw AppError.notFound("Snapshot session");

    const schedDateIso = data.scheduledDate ?? toIsoDate(new Date());
    const schedDate = parseIsoDate(schedDateIso);
    const loggingSource: "member" | "trainer" | "staff" = isOwnMember
      ? "member"
      : isAssignedTrainer
        ? "trainer"
        : "staff";

    return prisma.$transaction(async (tx) => {
      const existing = await tx.member_workout_sessions.findFirst({
        where: {
          organization_id: orgId,
          member_program_id: prog.id,
          member_program_session_id: snapSess.id,
          scheduled_date: schedDate,
        },
      });
      if (existing) {
        if (existing.status === "scheduled") {
          await tx.member_workout_sessions.update({
            where: { id: existing.id },
            data: { status: "in_progress", started_at: new Date(), updated_by: session.userId },
          });
        }
        return { id: existing.id };
      }

      const created = await tx.member_workout_sessions.create({
        data: {
          organization_id: orgId,
          branch_id: prog.branch_id,
          member_id: prog.member_id,
          member_program_id: prog.id,
          member_program_session_id: snapSess.id,
          session_name_snapshot: snapSess.name,
          scheduled_date: schedDate,
          started_at: new Date(),
          status: "in_progress",
          logging_source: loggingSource,
          review_status: settings.enableTrainerReview ? "pending" : "not_required",
          created_by: session.userId,
          updated_by: session.userId,
        },
      });

      if (snapSess.member_program_exercises.length > 0) {
        await tx.member_exercise_logs.createMany({
          data: snapSess.member_program_exercises.map((ex) => ({
            organization_id: orgId,
            workout_session_id: created.id,
            member_program_exercise_id: ex.id,
            exercise_id: ex.exercise_id,
            exercise_name_snapshot: ex.exercise_name_snapshot,
            measurement_type: ex.measurement_type,
            sequence_order: ex.sequence_order,
            planned_snapshot: {
              sets: ex.sets,
              minReps: ex.min_reps,
              maxReps: ex.max_reps,
              targetWeight: ex.target_weight !== null ? Number(ex.target_weight) : null,
              weightUnit: ex.weight_unit,
              targetDurationSeconds: ex.target_duration_seconds,
              targetDistanceMeters:
                ex.target_distance_meters !== null ? Number(ex.target_distance_meters) : null,
              targetRounds: ex.target_rounds,
              restSeconds: ex.rest_seconds,
              targetRpe: ex.target_rpe !== null ? Number(ex.target_rpe) : null,
            },
            weight_unit: ex.weight_unit,
            completion_status: "pending",
          })),
        });
      }

      return { id: created.id };
    });
  });

export const listWorkoutsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid().optional(),
        memberId: z.string().uuid().optional(),
        assignmentId: z.string().uuid().optional(),
        status: z
          .enum(["all", "scheduled", "in_progress", "completed", "skipped", "cancelled"])
          .default("all"),
        reviewStatus: z
          .enum(["all", "pending", "reviewed", "needs_attention", "not_required"])
          .default("all"),
        page: z.number().int().min(1).default(1),
        pageSize: z.number().int().min(1).max(100).default(30),
      })
      .strict()
      .parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const scope = await resolveTrainingReadScope(
      session,
      orgId,
      TRAINING_PERM_GROUPS.workoutsView,
    );
    const prisma = getPrisma();

    const where = {
      organization_id: orgId,
      ...(data.status === "all" ? {} : { status: data.status }),
      ...(data.reviewStatus === "all" ? {} : { review_status: data.reviewStatus }),
      ...(data.assignmentId ? { member_program_id: data.assignmentId } : {}),
      ...(data.memberId ? { member_id: data.memberId } : {}),
      ...(scope.branchIds ? { branch_id: { in: scope.branchIds } } : {}),
      ...(scope.memberIdOnly ? { member_id: scope.memberIdOnly } : {}),
      ...(scope.trainerIdOnly
        ? {
            member_training_programs: {
              member_program_trainers: {
                some: { trainer_id: scope.trainerIdOnly, is_active: true },
              },
            },
          }
        : {}),
    };

    const [total, rows] = await Promise.all([
      prisma.member_workout_sessions.count({ where }),
      prisma.member_workout_sessions.findMany({
        where,
        include: {
          members: {
            select: { first_name: true, last_name: true, member_number: true },
          },
          member_training_programs: { select: { program_name: true, assignment_number: true } },
          _count: { select: { member_exercise_logs: true } },
        },
        orderBy: [{ scheduled_date: "desc" }, { created_at: "desc" }],
        skip: (data.page - 1) * data.pageSize,
        take: data.pageSize,
      }),
    ]);

    return {
      items: rows.map((w) => ({
        id: w.id,
        memberId: w.member_id,
        memberName: formatMemberName(w.members),
        memberProgramId: w.member_program_id,
        programName: w.member_training_programs.program_name,
        assignmentNumber: w.member_training_programs.assignment_number,
        sessionName: w.session_name_snapshot,
        scheduledDate: w.scheduled_date.toISOString().slice(0, 10),
        startedAt: w.started_at?.toISOString() ?? null,
        completedAt: w.completed_at?.toISOString() ?? null,
        status: w.status,
        reviewStatus: w.review_status,
        loggingSource: w.logging_source,
        exerciseCount: w._count.member_exercise_logs,
      })),
      total,
      page: data.page,
      pageSize: data.pageSize,
      totalPages: Math.max(1, Math.ceil(total / data.pageSize)),
    };
  });

export const getWorkoutDetailFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z
      .object({ organizationId: z.string().uuid().optional(), workoutId: z.string().uuid() })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const scope = await resolveTrainingReadScope(
      session,
      orgId,
      TRAINING_PERM_GROUPS.workoutsView,
    );
    const prisma = getPrisma();

    const w = await prisma.member_workout_sessions.findFirst({
      where: { organization_id: orgId, id: data.workoutId },
      include: {
        members: { select: { id: true, first_name: true, last_name: true, member_number: true } },
        member_training_programs: { select: { id: true, program_name: true, assignment_number: true } },
        member_exercise_logs: {
          orderBy: { sequence_order: "asc" },
          include: { member_exercise_set_logs: { orderBy: { set_number: "asc" } } },
        },
        trainer_program_reviews: { orderBy: { reviewed_at: "desc" } },
      },
    });
    if (!w) throw AppError.notFound("Workout session");
    if (scope.memberIdOnly && w.member_id !== scope.memberIdOnly) {
      throw AppError.forbidden("You can only view your own workouts.");
    }
    if (scope.trainerIdOnly) {
      const ok = await isTrainerAssignedToProgram(orgId, w.member_program_id, scope.trainerIdOnly);
      if (!ok) throw AppError.forbidden("You can only view workouts for assigned members.");
    }

    return {
      id: w.id,
      memberId: w.member_id,
      memberName: formatMemberName(w.members),
      memberProgramId: w.member_program_id,
      programName: w.member_training_programs.program_name,
      assignmentNumber: w.member_training_programs.assignment_number,
      sessionName: w.session_name_snapshot,
      scheduledDate: w.scheduled_date.toISOString().slice(0, 10),
      startedAt: w.started_at?.toISOString() ?? null,
      completedAt: w.completed_at?.toISOString() ?? null,
      status: w.status,
      reviewStatus: w.review_status,
      loggingSource: w.logging_source,
      memberNotes: w.member_notes,
      trainerNotes: w.trainer_notes,
      exercises: w.member_exercise_logs.map((e) => ({
        id: e.id,
        exerciseName: e.exercise_name_snapshot,
        measurementType: e.measurement_type as MeasurementType,
        sequenceOrder: e.sequence_order,
        plannedSnapshot: e.planned_snapshot,
        actualSets: e.actual_sets,
        actualReps: e.actual_reps,
        actualWeight: e.actual_weight !== null ? Number(e.actual_weight) : null,
        weightUnit: e.weight_unit,
        actualDurationSeconds: e.actual_duration_seconds,
        actualDistanceMeters:
          e.actual_distance_meters !== null ? Number(e.actual_distance_meters) : null,
        actualRounds: e.actual_rounds,
        actualRpe: e.actual_rpe !== null ? Number(e.actual_rpe) : null,
        completionStatus: e.completion_status,
        notes: e.notes,
        isCorrected: e.is_corrected,
        correctionReason: e.correction_reason,
        sets: e.member_exercise_set_logs.map((s) => ({
          id: s.id,
          setNumber: s.set_number,
          actualReps: s.actual_reps,
          actualWeight: s.actual_weight !== null ? Number(s.actual_weight) : null,
          actualDurationSeconds: s.actual_duration_seconds,
          actualDistanceMeters:
            s.actual_distance_meters !== null ? Number(s.actual_distance_meters) : null,
          actualRpe: s.actual_rpe !== null ? Number(s.actual_rpe) : null,
          completionStatus: s.completion_status,
          isWarmup: s.is_warmup,
        })),
      })),
      reviews: w.trainer_program_reviews.map((r) => ({
        id: r.id,
        reviewStatus: r.review_status,
        comments: r.comments,
        reviewedAt: r.reviewed_at.toISOString(),
      })),
    };
  });

export const logExerciseResultFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid().optional(),
        exerciseLogId: z.string().uuid(),
        actualSets: z.number().int().min(0).max(100).nullable().optional(),
        actualReps: z.number().int().min(0).max(5000).nullable().optional(),
        actualWeight: z.number().min(0).max(2000).nullable().optional(),
        actualDurationSeconds: z.number().int().min(0).max(86400).nullable().optional(),
        actualDistanceMeters: z.number().min(0).max(100000).nullable().optional(),
        actualRounds: z.number().int().min(0).max(500).nullable().optional(),
        actualRpe: z.number().min(1).max(10).nullable().optional(),
        completionStatus: z.enum(["pending", "completed", "partial", "skipped"]),
        notes: z.string().max(1000).nullable().optional(),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();

    const logRow = await prisma.member_exercise_logs.findFirst({
      where: { organization_id: orgId, id: data.exerciseLogId },
      include: { member_workout_sessions: true },
    });
    if (!logRow) throw AppError.notFound("Exercise log");
    const workout = logRow.member_workout_sessions;

    const memberId = await findMemberIdForUser(orgId, session.userId);
    const trainerId = await findTrainerIdForUser(orgId, session.userId);
    const isOwnMember = Boolean(memberId && memberId === workout.member_id);
    const isAssignedTrainer = Boolean(
      trainerId && (await isTrainerAssignedToProgram(orgId, workout.member_program_id, trainerId)),
    );
    const isManager =
      session.isPlatformAdmin ||
      (await hasAnyTrainingPermission(
        session,
        orgId,
        TRAINING_PERM_GROUPS.assignmentsCreate,
        workout.branch_id,
      ));

    if (workout.status === "completed") {
      // Historical workout correction requires separate correction permission!
      await requireAnyTrainingPermission(
        session,
        orgId,
        TRAINING_PERM_GROUPS.workoutsCorrect,
        workout.branch_id,
      );
    } else if (!isOwnMember && !isAssignedTrainer && !isManager) {
      throw AppError.forbidden("You cannot log results for another member's workout.");
    }

    const errs = validateExerciseLogActuals({
      measurementType: logRow.measurement_type as MeasurementType,
      ...data,
    });
    if (errs.length > 0) throw new AppError(ErrorCodes.VALIDATION, errs.join(" "));

    return prisma.$transaction(async (tx) => {
      await tx.member_exercise_logs.update({
        where: { id: logRow.id },
        data: {
          actual_sets: data.actualSets ?? null,
          actual_reps: data.actualReps ?? null,
          actual_weight: data.actualWeight ?? null,
          actual_duration_seconds: data.actualDurationSeconds ?? null,
          actual_distance_meters: data.actualDistanceMeters ?? null,
          actual_rounds: data.actualRounds ?? null,
          actual_rpe: data.actualRpe ?? null,
          completion_status: data.completionStatus,
          notes: data.notes ?? null,
          ...(workout.status === "completed"
            ? {
                is_corrected: true,
                corrected_at: new Date(),
                corrected_by: session.userId,
                correction_reason: data.notes ?? "Authorized post-completion correction",
              }
            : {}),
        },
      });
      if (workout.status === "completed") {
        await logSecurityEvent(
          {
            organizationId: orgId,
            branchId: workout.branch_id,
            actorUserId: session.userId,
            eventType: "training_workout_corrected",
            severity: "medium",
            metadata: { workoutId: workout.id, exerciseLogId: logRow.id },
            ...getRequestMeta(),
          },
          { db: tx },
        );
      }
      return { ok: true };
    });
  });

export const completeWorkoutFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid().optional(),
        workoutId: z.string().uuid(),
        memberNotes: z.string().max(1500).nullable().optional(),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();

    const w = await prisma.member_workout_sessions.findFirst({
      where: { organization_id: orgId, id: data.workoutId },
    });
    if (!w) throw AppError.notFound("Workout session");

    const memberId = await findMemberIdForUser(orgId, session.userId);
    const trainerId = await findTrainerIdForUser(orgId, session.userId);
    const isOwn = Boolean(memberId && memberId === w.member_id);
    const isAssigned = Boolean(
      trainerId && (await isTrainerAssignedToProgram(orgId, w.member_program_id, trainerId)),
    );
    if (!isOwn && !isAssigned && !session.isPlatformAdmin) {
      throw AppError.forbidden("You do not have permission to complete this workout.");
    }

    // Completing a workout NEVER waits for trainer approval!
    return prisma.$transaction(async (tx) => {
      await tx.member_workout_sessions.update({
        where: { id: w.id },
        data: {
          status: "completed",
          completed_at: new Date(),
          member_notes: data.memberNotes !== undefined ? data.memberNotes : w.member_notes,
          updated_by: session.userId,
        },
      });
      await queueTrainingNotification(tx, {
        organizationId: orgId,
        branchId: w.branch_id,
        definitionCode: "training.workout_completed",
        entityType: "member_workout_session",
        entityId: w.id,
        memberId: w.member_id,
        dedupeKey: `workout-completed:${w.id}`,
        payload: { session_name: w.session_name_snapshot },
      });
      return { id: w.id, status: "completed", reviewStatus: w.review_status };
    });
  });

export const reviewWorkoutFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid().optional(),
        workoutId: z.string().uuid(),
        reviewStatus: z.enum(["reviewed", "needs_attention"]),
        comments: z.string().trim().max(2000).optional(),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();

    const w = await prisma.member_workout_sessions.findFirst({
      where: { organization_id: orgId, id: data.workoutId },
    });
    if (!w) throw AppError.notFound("Workout session");
    await requireAnyTrainingPermission(
      session,
      orgId,
      TRAINING_PERM_GROUPS.workoutsReview,
      w.branch_id,
    );

    const trainerId = await findTrainerIdForUser(orgId, session.userId);
    const fallbackTrainer = trainerId
      ? trainerId
      : (
          await prisma.trainers.findFirst({
            where: { organization_id: orgId, status: "active" },
            select: { id: true },
          })
        )?.id;
    if (!fallbackTrainer) {
      throw new AppError(ErrorCodes.VALIDATION, "An active trainer profile is required to record a review.");
    }

    if (trainerId && !session.isPlatformAdmin) {
      const canManageAll = await hasAnyTrainingPermission(
        session,
        orgId,
        TRAINING_PERM_GROUPS.assignmentsCreate,
        w.branch_id,
      );
      if (!canManageAll) {
        const assigned = await isTrainerAssignedToProgram(orgId, w.member_program_id, trainerId);
        if (!assigned) {
          throw AppError.forbidden("You can only review workouts for assigned members.");
        }
      }
    }

    return prisma.$transaction(async (tx) => {
      await tx.trainer_program_reviews.create({
        data: {
          organization_id: orgId,
          member_program_id: w.member_program_id,
          workout_session_id: w.id,
          reviewer_trainer_id: fallbackTrainer,
          reviewer_user_id: session.userId,
          review_status: data.reviewStatus,
          comments: data.comments ?? null,
        },
      });
      await tx.member_workout_sessions.update({
        where: { id: w.id },
        data: {
          review_status: data.reviewStatus,
          trainer_notes: data.comments ?? w.trainer_notes,
          updated_by: session.userId,
        },
      });
      await queueTrainingNotification(tx, {
        organizationId: orgId,
        branchId: w.branch_id,
        definitionCode: "training.review_completed",
        entityType: "member_workout_session",
        entityId: w.id,
        memberId: w.member_id,
        dedupeKey: `review-completed:${w.id}:${data.reviewStatus}:${Date.now()}`,
        payload: { session_name: w.session_name_snapshot, review_status: data.reviewStatus },
      });
      await logAuditEvent(
        {
          organizationId: orgId,
          branchId: w.branch_id,
          actorUserId: session.userId,
          action: "workout.reviewed",
          entityType: "member_workout_session",
          entityId: w.id,
          ...getRequestMeta(),
        },
        tx,
      );
      return { id: w.id, reviewStatus: data.reviewStatus };
    });
  });

export const getMyTrainingHomeFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid().optional() }).strict().parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requireAnyTrainingPermission(session, orgId, TRAINING_PERM_GROUPS.workoutsLogOwn);
    const memberId = await findMemberIdForUser(orgId, session.userId);
    if (!memberId) {
      return { hasMemberProfile: false, programs: [], recentWorkouts: [], missedWorkouts: [] };
    }

    const prisma = getPrisma();
    const [programs, recentWorkouts] = await Promise.all([
      prisma.member_training_programs.findMany({
        where: {
          organization_id: orgId,
          member_id: memberId,
          status: { in: ["active", "scheduled", "paused"] },
        },
        include: {
          member_program_weeks: {
            orderBy: { week_number: "asc" },
            include: { member_program_sessions: { orderBy: { day_number: "asc" } } },
          },
          member_workout_sessions: {
            where: { status: { in: ["completed", "skipped", "cancelled"] } },
            select: { member_program_session_id: true, scheduled_date: true },
          },
        },
        orderBy: { start_date: "desc" },
      }),
      prisma.member_workout_sessions.findMany({
        where: { organization_id: orgId, member_id: memberId },
        orderBy: { scheduled_date: "desc" },
        take: 15,
      }),
    ]);

    const missedWorkouts = programs.flatMap((p) =>
      computeMissedWorkouts({
        programStatus: p.status,
        startDateIso: p.start_date.toISOString().slice(0, 10),
        plannedEndDateIso: p.planned_end_date.toISOString().slice(0, 10),
        slots: p.member_program_weeks.flatMap((w) =>
          w.member_program_sessions.map((s) => ({
            snapshotSessionId: s.id,
            sessionName: s.name,
            weekNumber: w.week_number,
            dayNumber: s.day_number,
            isRestDay: s.is_rest_day,
          })),
        ),
        loggedKeys: new Set(
          p.member_workout_sessions
            .filter((ws) => ws.member_program_session_id)
            .map(
              (ws) =>
                `${ws.member_program_session_id}:${ws.scheduled_date.toISOString().slice(0, 10)}`,
            ),
        ),
      }).map((m) => ({ ...m, programId: p.id, programName: p.program_name })),
    );

    return {
      hasMemberProfile: true,
      programs: programs.map((p) => ({
        id: p.id,
        assignmentNumber: p.assignment_number,
        programName: p.program_name,
        status: p.status,
        startDate: p.start_date.toISOString().slice(0, 10),
        plannedEndDate: p.planned_end_date.toISOString().slice(0, 10),
        weeks: p.member_program_weeks.map((w) => ({
          id: w.id,
          weekNumber: w.week_number,
          title: w.title,
          sessions: w.member_program_sessions.map((s) => ({
            id: s.id,
            dayNumber: s.day_number,
            name: s.name,
            isRestDay: s.is_rest_day,
          })),
        })),
      })),
      recentWorkouts: recentWorkouts.map((w) => ({
        id: w.id,
        sessionName: w.session_name_snapshot,
        scheduledDate: w.scheduled_date.toISOString().slice(0, 10),
        status: w.status,
        reviewStatus: w.review_status,
      })),
      missedWorkouts: missedWorkouts.slice(0, 10),
    };
  });
