import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { AppError, ErrorCodes } from "@/lib/errors";
import { getPrisma } from "@/server/db/client";
import { requireActiveSession } from "@/server/auth/authorization";
import { resolveActiveOrgId } from "@/server/auth/context";
import { getRequestMeta } from "@/server/auth/cookies";
import { logAuditEvent } from "@/server/lib/audit";
import {
  TRAINING_PERM_GROUPS,
  requireAnyTrainingPermission,
} from "@/server/training-programs/permissions";
import {
  validateExercisePrescription,
  validateProgramVersionForPublish,
  type MeasurementType,
} from "@/server/training-programs/validation";
import {
  difficultyLevelSchema,
  prescriptionSchema,
} from "@/features/training-programs/schemas";

export const listTrainingGoalsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid().optional() }).strict().parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requireAnyTrainingPermission(session, orgId, TRAINING_PERM_GROUPS.programsView);

    const rows = await getPrisma().training_goals.findMany({
      where: { is_active: true, OR: [{ organization_id: null }, { organization_id: orgId }] },
      orderBy: [{ sort_order: "asc" }, { name: "asc" }],
    });
    return rows.map((g) => ({
      id: g.id,
      code: g.code,
      name: g.name,
      nameAr: g.name_ar,
      description: g.description,
      isGlobal: g.organization_id === null,
      isSystem: g.is_system,
    }));
  });

export const listProgramVersionsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z
      .object({ organizationId: z.string().uuid().optional(), programId: z.string().uuid() })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requireAnyTrainingPermission(session, orgId, TRAINING_PERM_GROUPS.programsView);

    const rows = await getPrisma().training_program_versions.findMany({
      where: { organization_id: orgId, program_id: data.programId },
      include: {
        training_program_goals: {
          include: { training_goals: { select: { id: true, name: true } } },
        },
        _count: {
          select: {
            training_program_phases: true,
            training_program_weeks: true,
            training_program_sessions: true,
            member_training_programs: true,
          },
        },
      },
      orderBy: { version_number: "desc" },
    });

    return rows.map((v) => ({
      id: v.id,
      versionNumber: v.version_number,
      title: v.title,
      description: v.description,
      durationWeeks: v.duration_weeks,
      daysPerWeek: v.days_per_week,
      estimatedSessionMinutes: v.estimated_session_minutes,
      targetFitnessLevel: v.target_fitness_level,
      status: v.status,
      changeNotes: v.change_notes,
      publishedAt: v.published_at?.toISOString() ?? null,
      goals: v.training_program_goals.map((g) => ({
        goalId: g.goal_id,
        name: g.training_goals.name,
        isPrimary: g.is_primary,
      })),
      phaseCount: v._count.training_program_phases,
      weekCount: v._count.training_program_weeks,
      sessionCount: v._count.training_program_sessions,
      assignmentCount: v._count.member_training_programs,
      createdAt: v.created_at.toISOString(),
    }));
  });

export const getProgramVersionDetailFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z
      .object({ organizationId: z.string().uuid().optional(), versionId: z.string().uuid() })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requireAnyTrainingPermission(session, orgId, TRAINING_PERM_GROUPS.programsView);

    const v = await getPrisma().training_program_versions.findFirst({
      where: { organization_id: orgId, id: data.versionId },
      include: {
        training_programs_training_program_versions_organization_id_program_idTotraining_programs: {
          select: { id: true, code: true, name: true, status: true },
        },
        training_program_goals: {
          include: { training_goals: { select: { id: true, name: true, name_ar: true } } },
        },
        training_program_phases: { orderBy: [{ sort_order: "asc" }, { phase_number: "asc" }] },
        training_program_weeks: {
          orderBy: { week_number: "asc" },
          include: {
            training_program_sessions: {
              orderBy: [{ day_number: "asc" }, { position_in_week: "asc" }],
              include: {
                training_session_exercises: {
                  orderBy: { sequence_order: "asc" },
                  include: {
                    exercises: { select: { id: true, name: true, status: true } },
                  },
                },
              },
            },
          },
        },
      },
    });
    if (!v) throw AppError.notFound("Program version");

    return {
      id: v.id,
      programId: v.program_id,
      programCode:
        v.training_programs_training_program_versions_organization_id_program_idTotraining_programs
          .code,
      programName:
        v.training_programs_training_program_versions_organization_id_program_idTotraining_programs
          .name,
      programStatus:
        v.training_programs_training_program_versions_organization_id_program_idTotraining_programs
          .status,
      versionNumber: v.version_number,
      title: v.title,
      description: v.description,
      targetFitnessLevel: v.target_fitness_level,
      durationWeeks: v.duration_weeks,
      daysPerWeek: v.days_per_week,
      estimatedSessionMinutes: v.estimated_session_minutes,
      status: v.status,
      changeNotes: v.change_notes,
      publishedAt: v.published_at?.toISOString() ?? null,
      goals: v.training_program_goals.map((g) => ({
        id: g.id,
        goalId: g.goal_id,
        name: g.training_goals.name,
        isPrimary: g.is_primary,
      })),
      phases: v.training_program_phases.map((p) => ({
        id: p.id,
        phaseNumber: p.phase_number,
        name: p.name,
        description: p.description,
        focus: p.focus,
        durationWeeks: p.duration_weeks,
        sortOrder: p.sort_order,
      })),
      weeks: v.training_program_weeks.map((w) => ({
        id: w.id,
        phaseId: w.phase_id,
        weekNumber: w.week_number,
        title: w.title,
        notes: w.notes,
        isDeload: w.is_deload,
        sessions: w.training_program_sessions.map((s) => ({
          id: s.id,
          dayNumber: s.day_number,
          positionInWeek: s.position_in_week,
          name: s.name,
          sessionType: s.session_type,
          focus: s.focus,
          estimatedDurationMinutes: s.estimated_duration_minutes,
          isRestDay: s.is_rest_day,
          instructions: s.instructions,
          exercises: s.training_session_exercises.map((e) => ({
            id: e.id,
            exerciseId: e.exercise_id,
            exerciseName: e.exercise_name_snapshot,
            exerciseStatus: e.exercises.status,
            sequenceOrder: e.sequence_order,
            measurementType: e.measurement_type as MeasurementType,
            sets: e.sets,
            minReps: e.min_reps,
            maxReps: e.max_reps,
            targetWeight: e.target_weight !== null ? Number(e.target_weight) : null,
            weightUnit: e.weight_unit,
            targetDurationSeconds: e.target_duration_seconds,
            targetDistanceMeters:
              e.target_distance_meters !== null ? Number(e.target_distance_meters) : null,
            targetRounds: e.target_rounds,
            restSeconds: e.rest_seconds,
            tempo: e.tempo,
            targetRpe: e.target_rpe !== null ? Number(e.target_rpe) : null,
            instructions: e.instructions,
            notes: e.notes,
          })),
        })),
      })),
    };
  });

export const createProgramVersionFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid().optional(),
        programId: z.string().uuid(),
        sourceVersionId: z.string().uuid().optional(),
        title: z.string().trim().min(2).max(140),
        description: z.string().max(2000).nullable().optional(),
        durationWeeks: z.number().int().min(1).max(104).default(4),
        daysPerWeek: z.number().int().min(1).max(7).nullable().optional(),
        estimatedSessionMinutes: z.number().int().min(5).max(360).nullable().optional(),
        targetFitnessLevel: difficultyLevelSchema.nullable().optional(),
        changeNotes: z.string().max(1000).nullable().optional(),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requireAnyTrainingPermission(session, orgId, TRAINING_PERM_GROUPS.versionsManage);
    const prisma = getPrisma();
    const meta = getRequestMeta();

    return prisma.$transaction(async (tx) => {
      const program = await tx.training_programs.findFirst({
        where: { organization_id: orgId, id: data.programId },
      });
      if (!program) throw AppError.notFound("Training program");

      const maxVer = await tx.training_program_versions.aggregate({
        where: { organization_id: orgId, program_id: data.programId },
        _max: { version_number: true },
      });
      const nextNum = (maxVer._max.version_number ?? 0) + 1;

      const created = await tx.training_program_versions.create({
        data: {
          organization_id: orgId,
          program_id: data.programId,
          version_number: nextNum,
          title: data.title,
          description: data.description ?? program.description,
          duration_weeks: data.durationWeeks,
          days_per_week: data.daysPerWeek ?? program.days_per_week,
          estimated_session_minutes:
            data.estimatedSessionMinutes ?? program.estimated_session_minutes,
          target_fitness_level: data.targetFitnessLevel ?? program.target_fitness_level,
          source_version_id: data.sourceVersionId ?? null,
          status: "draft",
          change_notes: data.changeNotes ?? null,
          created_by: session.userId,
          updated_by: session.userId,
        },
      });

      // Deep-clone structure from sourceVersionId if specified
      if (data.sourceVersionId) {
        const src = await tx.training_program_versions.findFirst({
          where: { organization_id: orgId, id: data.sourceVersionId, program_id: data.programId },
          include: {
            training_program_goals: true,
            training_program_phases: { orderBy: { phase_number: "asc" } },
            training_program_weeks: {
              orderBy: { week_number: "asc" },
              include: {
                training_program_sessions: {
                  orderBy: { position_in_week: "asc" },
                  include: { training_session_exercises: { orderBy: { sequence_order: "asc" } } },
                },
              },
            },
          },
        });
        if (src) {
          if (src.training_program_goals.length > 0) {
            await tx.training_program_goals.createMany({
              data: src.training_program_goals.map((g) => ({
                organization_id: orgId,
                version_id: created.id,
                goal_id: g.goal_id,
                is_primary: g.is_primary,
                notes: g.notes,
              })),
            });
          }
          const phaseMap = new Map<string, string>();
          for (const ph of src.training_program_phases) {
            const np = await tx.training_program_phases.create({
              data: {
                organization_id: orgId,
                version_id: created.id,
                phase_number: ph.phase_number,
                name: ph.name,
                description: ph.description,
                focus: ph.focus,
                duration_weeks: ph.duration_weeks,
                sort_order: ph.sort_order,
              },
            });
            phaseMap.set(ph.id, np.id);
          }
          for (const wk of src.training_program_weeks) {
            const nw = await tx.training_program_weeks.create({
              data: {
                organization_id: orgId,
                version_id: created.id,
                phase_id: wk.phase_id ? (phaseMap.get(wk.phase_id) ?? null) : null,
                week_number: wk.week_number,
                title: wk.title,
                notes: wk.notes,
                is_deload: wk.is_deload,
              },
            });
            for (const s of wk.training_program_sessions) {
              const ns = await tx.training_program_sessions.create({
                data: {
                  organization_id: orgId,
                  version_id: created.id,
                  week_id: nw.id,
                  day_number: s.day_number,
                  position_in_week: s.position_in_week,
                  name: s.name,
                  session_type: s.session_type,
                  focus: s.focus,
                  estimated_duration_minutes: s.estimated_duration_minutes,
                  is_rest_day: s.is_rest_day,
                  instructions: s.instructions,
                },
              });
              if (s.training_session_exercises.length > 0) {
                await tx.training_session_exercises.createMany({
                  data: s.training_session_exercises.map((e) => ({
                    organization_id: orgId,
                    version_id: created.id,
                    session_id: ns.id,
                    exercise_id: e.exercise_id,
                    sequence_order: e.sequence_order,
                    exercise_name_snapshot: e.exercise_name_snapshot,
                    measurement_type: e.measurement_type,
                    sets: e.sets,
                    min_reps: e.min_reps,
                    max_reps: e.max_reps,
                    target_weight: e.target_weight,
                    weight_unit: e.weight_unit,
                    target_duration_seconds: e.target_duration_seconds,
                    target_distance_meters: e.target_distance_meters,
                    target_rounds: e.target_rounds,
                    rest_seconds: e.rest_seconds,
                    tempo: e.tempo,
                    target_rpe: e.target_rpe,
                    instructions: e.instructions,
                    notes: e.notes,
                  })),
                });
              }
            }
          }
        }
      }

      // Ensure program_kind supports templates once versioned
      if (program.program_kind === "class_catalog") {
        await tx.training_programs.update({
          where: { id: program.id },
          data: { program_kind: "hybrid", updated_by: session.userId },
        });
      }

      await logAuditEvent(
        {
          organizationId: orgId,
          actorUserId: session.userId,
          action: "training_program_version.created",
          entityType: "training_program_version",
          entityId: created.id,
          ...meta,
        },
        tx,
      );
      return { id: created.id, versionNumber: created.version_number };
    });
  });

export const setVersionGoalsFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid().optional(),
        versionId: z.string().uuid(),
        primaryGoalId: z.string().uuid(),
        secondaryGoalIds: z.array(z.string().uuid()).default([]),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requireAnyTrainingPermission(session, orgId, TRAINING_PERM_GROUPS.versionsManage);
    const prisma = getPrisma();

    return prisma.$transaction(async (tx) => {
      const ver = await tx.training_program_versions.findFirst({
        where: { organization_id: orgId, id: data.versionId },
      });
      if (!ver) throw AppError.notFound("Program version");
      if (ver.status !== "draft") {
        throw new AppError(ErrorCodes.CONFLICT, "Published or archived versions cannot be modified.");
      }
      await tx.training_program_goals.deleteMany({
        where: { organization_id: orgId, version_id: ver.id },
      });
      const sec = data.secondaryGoalIds.filter((id) => id !== data.primaryGoalId);
      await tx.training_program_goals.createMany({
        data: [
          {
            organization_id: orgId,
            version_id: ver.id,
            goal_id: data.primaryGoalId,
            is_primary: true,
          },
          ...sec.map((goalId) => ({
            organization_id: orgId,
            version_id: ver.id,
            goal_id: goalId,
            is_primary: false,
          })),
        ],
      });
      return { ok: true };
    });
  });

export const addProgramPhaseFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid().optional(),
        versionId: z.string().uuid(),
        name: z.string().trim().min(2).max(120),
        focus: z.string().max(300).nullable().optional(),
        durationWeeks: z.number().int().min(1).max(52).nullable().optional(),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requireAnyTrainingPermission(session, orgId, TRAINING_PERM_GROUPS.versionsManage);
    const prisma = getPrisma();

    const max = await prisma.training_program_phases.aggregate({
      where: { organization_id: orgId, version_id: data.versionId },
      _max: { phase_number: true },
    });
    const nextNum = (max._max.phase_number ?? 0) + 1;
    const row = await prisma.training_program_phases.create({
      data: {
        organization_id: orgId,
        version_id: data.versionId,
        phase_number: nextNum,
        name: data.name,
        focus: data.focus ?? null,
        duration_weeks: data.durationWeeks ?? null,
        sort_order: nextNum,
      },
    });
    return { id: row.id };
  });

export const addProgramWeekFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid().optional(),
        versionId: z.string().uuid(),
        phaseId: z.string().uuid().nullable().optional(),
        title: z.string().trim().max(120).nullable().optional(),
        isDeload: z.boolean().default(false),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requireAnyTrainingPermission(session, orgId, TRAINING_PERM_GROUPS.versionsManage);
    const prisma = getPrisma();

    const max = await prisma.training_program_weeks.aggregate({
      where: { organization_id: orgId, version_id: data.versionId },
      _max: { week_number: true },
    });
    const nextNum = (max._max.week_number ?? 0) + 1;
    const row = await prisma.training_program_weeks.create({
      data: {
        organization_id: orgId,
        version_id: data.versionId,
        phase_id: data.phaseId ?? null,
        week_number: nextNum,
        title: data.title ?? `Week ${nextNum}`,
        is_deload: data.isDeload,
      },
    });
    return { id: row.id, weekNumber: nextNum };
  });

export const addProgramSessionFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid().optional(),
        versionId: z.string().uuid(),
        weekId: z.string().uuid(),
        dayNumber: z.number().int().min(1).max(7),
        name: z.string().trim().min(2).max(140),
        sessionType: z
          .enum([
            "workout",
            "strength",
            "cardio",
            "mobility",
            "flexibility",
            "recovery",
            "assessment",
            "rest",
            "other",
          ])
          .default("workout"),
        focus: z.string().max(300).nullable().optional(),
        estimatedDurationMinutes: z.number().int().min(1).max(360).nullable().optional(),
        isRestDay: z.boolean().default(false),
        instructions: z.string().max(2000).nullable().optional(),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requireAnyTrainingPermission(session, orgId, TRAINING_PERM_GROUPS.versionsManage);
    const prisma = getPrisma();

    const max = await prisma.training_program_sessions.aggregate({
      where: { organization_id: orgId, week_id: data.weekId },
      _max: { position_in_week: true },
    });
    const nextPos = (max._max.position_in_week ?? 0) + 1;
    const row = await prisma.training_program_sessions.create({
      data: {
        organization_id: orgId,
        version_id: data.versionId,
        week_id: data.weekId,
        day_number: data.dayNumber,
        position_in_week: nextPos,
        name: data.name,
        session_type: data.sessionType,
        focus: data.focus ?? null,
        estimated_duration_minutes: data.estimatedDurationMinutes ?? null,
        is_rest_day: data.isRestDay,
        instructions: data.instructions ?? null,
      },
    });
    return { id: row.id };
  });

export const addSessionExerciseFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    prescriptionSchema
      .extend({
        organizationId: z.string().uuid().optional(),
        versionId: z.string().uuid(),
        sessionId: z.string().uuid(),
        exerciseId: z.string().uuid(),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requireAnyTrainingPermission(session, orgId, TRAINING_PERM_GROUPS.versionsManage);

    const errs = validateExercisePrescription(data);
    if (errs.length > 0) throw new AppError(ErrorCodes.VALIDATION, errs.join(" "));

    const prisma = getPrisma();
    const ex = await prisma.exercises.findFirst({
      where: {
        id: data.exerciseId,
        status: "active",
        OR: [{ organization_id: null }, { organization_id: orgId }],
      },
    });
    if (!ex) throw new AppError(ErrorCodes.VALIDATION, "Selected exercise not found or archived.");

    const max = await prisma.training_session_exercises.aggregate({
      where: { organization_id: orgId, session_id: data.sessionId },
      _max: { sequence_order: true },
    });
    const seq = (max._max.sequence_order ?? 0) + 1;

    const row = await prisma.training_session_exercises.create({
      data: {
        organization_id: orgId,
        version_id: data.versionId,
        session_id: data.sessionId,
        exercise_id: ex.id,
        sequence_order: seq,
        exercise_name_snapshot: ex.name,
        measurement_type: data.measurementType,
        sets: data.sets ?? null,
        min_reps: data.minReps ?? null,
        max_reps: data.maxReps ?? null,
        target_weight: data.targetWeight ?? null,
        weight_unit: data.weightUnit,
        target_duration_seconds: data.targetDurationSeconds ?? null,
        target_distance_meters: data.targetDistanceMeters ?? null,
        target_rounds: data.targetRounds ?? null,
        rest_seconds: data.restSeconds ?? null,
        tempo: data.tempo ?? null,
        target_rpe: data.targetRpe ?? null,
        instructions: data.instructions ?? null,
        notes: data.notes ?? null,
      },
    });
    return { id: row.id };
  });

export const removeSessionExerciseFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid().optional(),
        sessionExerciseId: z.string().uuid(),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requireAnyTrainingPermission(session, orgId, TRAINING_PERM_GROUPS.versionsManage);
    await getPrisma().training_session_exercises.deleteMany({
      where: { organization_id: orgId, id: data.sessionExerciseId },
    });
    return { ok: true };
  });

export const reorderSessionExercisesFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid().optional(),
        sessionId: z.string().uuid(),
        orderedIds: z.array(z.string().uuid()).min(1),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requireAnyTrainingPermission(session, orgId, TRAINING_PERM_GROUPS.versionsManage);
    const prisma = getPrisma();

    await prisma.$transaction(async (tx) => {
      // Shift to temporary offset first to avoid unique (session_id, sequence_order) conflict
      for (let i = 0; i < data.orderedIds.length; i++) {
        await tx.training_session_exercises.updateMany({
          where: { organization_id: orgId, session_id: data.sessionId, id: data.orderedIds[i] },
          data: { sequence_order: 10000 + i + 1 },
        });
      }
      for (let i = 0; i < data.orderedIds.length; i++) {
        await tx.training_session_exercises.updateMany({
          where: { organization_id: orgId, session_id: data.sessionId, id: data.orderedIds[i] },
          data: { sequence_order: i + 1 },
        });
      }
    });
    return { ok: true };
  });

export const publishProgramVersionFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({ organizationId: z.string().uuid().optional(), versionId: z.string().uuid() })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requireAnyTrainingPermission(session, orgId, TRAINING_PERM_GROUPS.programsPublish);
    const prisma = getPrisma();
    const meta = getRequestMeta();

    return prisma.$transaction(async (tx) => {
      const v = await tx.training_program_versions.findFirst({
        where: { organization_id: orgId, id: data.versionId },
        include: {
          training_program_goals: true,
          training_program_weeks: {
            include: {
              training_program_sessions: {
                include: { training_session_exercises: true },
              },
            },
          },
        },
      });
      if (!v) throw AppError.notFound("Program version");

      const allSessions = v.training_program_weeks.flatMap((w) =>
        w.training_program_sessions.map((s) => ({
          name: s.name,
          isRestDay: s.is_rest_day,
          exercises: s.training_session_exercises.map((e) => ({
            measurementType: e.measurement_type as MeasurementType,
            sets: e.sets,
            minReps: e.min_reps,
            maxReps: e.max_reps,
            targetWeight: e.target_weight !== null ? Number(e.target_weight) : null,
            targetDurationSeconds: e.target_duration_seconds,
            targetDistanceMeters:
              e.target_distance_meters !== null ? Number(e.target_distance_meters) : null,
            targetRounds: e.target_rounds,
            restSeconds: e.rest_seconds,
            targetRpe: e.target_rpe !== null ? Number(e.target_rpe) : null,
          })),
        })),
      );

      const check = validateProgramVersionForPublish({
        status: v.status,
        goalCount: v.training_program_goals.length,
        weekCount: v.training_program_weeks.length,
        sessions: allSessions,
      });
      if (!check.valid) {
        throw new AppError(ErrorCodes.VALIDATION, check.errors.join(" "));
      }

      const published = await tx.training_program_versions.update({
        where: { id: v.id },
        data: {
          status: "published",
          published_at: new Date(),
          published_by: session.userId,
          updated_by: session.userId,
        },
      });

      await tx.training_programs.update({
        where: { id: v.program_id },
        data: {
          status: "published",
          published_at: published.published_at,
          current_published_version_id: v.id,
          estimated_duration_weeks: v.duration_weeks,
          days_per_week: v.days_per_week,
          estimated_session_minutes: v.estimated_session_minutes,
          target_fitness_level: v.target_fitness_level,
          updated_by: session.userId,
        },
      });

      await tx.training_program_audit_logs.create({
        data: {
          organization_id: orgId,
          program_id: v.program_id,
          entity_type: "training_program_version",
          entity_id: v.id,
          action: "version_published",
          new_values: { versionNumber: v.version_number, title: v.title },
          changed_by: session.userId,
        },
      });

      await logAuditEvent(
        {
          organizationId: orgId,
          actorUserId: session.userId,
          action: "training_program_version.published",
          entityType: "training_program_version",
          entityId: v.id,
          ...meta,
        },
        tx,
      );
      return { id: v.id, status: "published" };
    });
  });

export const compareProgramVersionsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid().optional(),
        versionAId: z.string().uuid(),
        versionBId: z.string().uuid(),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requireAnyTrainingPermission(session, orgId, TRAINING_PERM_GROUPS.programsView);
    const prisma = getPrisma();

    const load = (id: string) =>
      prisma.training_program_versions.findFirst({
        where: { organization_id: orgId, id },
        include: {
          training_program_goals: { include: { training_goals: { select: { name: true } } } },
          training_program_weeks: {
            orderBy: { week_number: "asc" },
            include: {
              training_program_sessions: {
                orderBy: { position_in_week: "asc" },
                include: { training_session_exercises: { orderBy: { sequence_order: "asc" } } },
              },
            },
          },
        },
      });

    const [a, b] = await Promise.all([load(data.versionAId), load(data.versionBId)]);
    if (!a || !b) throw AppError.notFound("Program version");

    const summarize = (v: typeof a) => ({
      id: v.id,
      versionNumber: v.version_number,
      title: v.title,
      status: v.status,
      durationWeeks: v.duration_weeks,
      goals: v.training_program_goals.map((g) => g.training_goals.name),
      weekCount: v.training_program_weeks.length,
      sessionCount: v.training_program_weeks.reduce(
        (acc, w) => acc + w.training_program_sessions.length,
        0,
      ),
      exerciseCount: v.training_program_weeks.reduce(
        (acc, w) =>
          acc +
          w.training_program_sessions.reduce(
            (sa, s) => sa + s.training_session_exercises.length,
            0,
          ),
        0,
      ),
    });

    return { versionA: summarize(a), versionB: summarize(b) };
  });
