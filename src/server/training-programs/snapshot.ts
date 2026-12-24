import type { Prisma } from "@/server/db/generated/prisma/client";
import { AppError, ErrorCodes } from "@/lib/errors";

/**
 * Deep-clones a published training_program_versions record into completely
 * independent member_program_* snapshot tables inside the caller's transaction.
 * Future edits or archival of templates/exercises never affect this snapshot.
 */
export async function cloneTemplateVersionToMemberSnapshot(
  tx: Prisma.TransactionClient,
  params: {
    organizationId: string;
    memberProgramId: string;
    sourceVersionId: string;
  },
): Promise<{
  phaseCount: number;
  weekCount: number;
  sessionCount: number;
  exerciseCount: number;
}> {
  const version = await tx.training_program_versions.findFirst({
    where: {
      organization_id: params.organizationId,
      id: params.sourceVersionId,
      status: "published",
    },
    include: {
      training_program_phases: { orderBy: { phase_number: "asc" } },
      training_program_weeks: {
        orderBy: { week_number: "asc" },
        include: {
          training_program_sessions: {
            orderBy: { position_in_week: "asc" },
            include: {
              training_session_exercises: {
                orderBy: { sequence_order: "asc" },
                include: {
                  exercises: {
                    select: {
                      id: true,
                      name: true,
                      description: true,
                      instructions: true,
                      safety_instructions: true,
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  });

  if (!version) {
    throw new AppError(
      ErrorCodes.VALIDATION,
      "Source training program version is not published or not found.",
    );
  }

  const phaseMap = new Map<string, string>();
  for (const ph of version.training_program_phases) {
    const createdPhase = await tx.member_program_phases.create({
      data: {
        organization_id: params.organizationId,
        member_program_id: params.memberProgramId,
        source_phase_id: ph.id,
        phase_number: ph.phase_number,
        name: ph.name,
        description: ph.description,
        focus: ph.focus,
        duration_weeks: ph.duration_weeks,
        sort_order: ph.sort_order,
        is_customized: false,
      },
    });
    phaseMap.set(ph.id, createdPhase.id);
  }

  let sessionCount = 0;
  let exerciseCount = 0;

  for (const wk of version.training_program_weeks) {
    const createdWeek = await tx.member_program_weeks.create({
      data: {
        organization_id: params.organizationId,
        member_program_id: params.memberProgramId,
        member_program_phase_id: wk.phase_id ? (phaseMap.get(wk.phase_id) ?? null) : null,
        source_week_id: wk.id,
        week_number: wk.week_number,
        title: wk.title,
        notes: wk.notes,
        is_deload: wk.is_deload,
        is_customized: false,
      },
    });

    for (const sess of wk.training_program_sessions) {
      sessionCount++;
      const createdSess = await tx.member_program_sessions.create({
        data: {
          organization_id: params.organizationId,
          member_program_id: params.memberProgramId,
          member_program_week_id: createdWeek.id,
          source_session_id: sess.id,
          day_number: sess.day_number,
          position_in_week: sess.position_in_week,
          name: sess.name,
          session_type: sess.session_type,
          focus: sess.focus,
          estimated_duration_minutes: sess.estimated_duration_minutes,
          is_rest_day: sess.is_rest_day,
          instructions: sess.instructions,
          is_customized: false,
        },
      });

      if (sess.training_session_exercises.length > 0) {
        exerciseCount += sess.training_session_exercises.length;
        await tx.member_program_exercises.createMany({
          data: sess.training_session_exercises.map((ex) => ({
            organization_id: params.organizationId,
            member_program_id: params.memberProgramId,
            member_program_session_id: createdSess.id,
            source_session_exercise_id: ex.id,
            exercise_id: ex.exercise_id,
            sequence_order: ex.sequence_order,
            exercise_name_snapshot: ex.exercise_name_snapshot,
            exercise_description_snapshot: ex.exercises.description,
            exercise_instructions_snapshot: ex.instructions ?? ex.exercises.instructions,
            safety_instructions_snapshot: ex.exercises.safety_instructions,
            measurement_type: ex.measurement_type,
            sets: ex.sets,
            min_reps: ex.min_reps,
            max_reps: ex.max_reps,
            target_weight: ex.target_weight,
            weight_unit: ex.weight_unit,
            target_duration_seconds: ex.target_duration_seconds,
            target_distance_meters: ex.target_distance_meters,
            target_rounds: ex.target_rounds,
            rest_seconds: ex.rest_seconds,
            tempo: ex.tempo,
            target_rpe: ex.target_rpe,
            instructions: ex.instructions,
            notes: ex.notes,
            original_prescription: {
              measurementType: ex.measurement_type,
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
              tempo: ex.tempo,
              targetRpe: ex.target_rpe !== null ? Number(ex.target_rpe) : null,
              instructions: ex.instructions,
              notes: ex.notes,
            },
            is_customized: false,
          })),
        });
      }
    }
  }

  return {
    phaseCount: version.training_program_phases.length,
    weekCount: version.training_program_weeks.length,
    sessionCount,
    exerciseCount,
  };
}
