/**
 * Pure workout logging validation & missed-session computation.
 * Approved business rules:
 * - Member logs directly; completion NEVER requires trainer approval.
 * - Validate flexibly by measurementType (do not force weight/reps on cardio/mobility).
 * - Missed workouts are derived dynamically from due snapshot sessions without a completed log.
 */

import { computeSessionScheduledDate, toIsoDate } from "./dates";
import type { MeasurementType } from "./validation";

export interface ExerciseLogActualInput {
  measurementType: MeasurementType;
  actualSets?: number | null;
  actualReps?: number | null;
  actualWeight?: number | null;
  actualDurationSeconds?: number | null;
  actualDistanceMeters?: number | null;
  actualRounds?: number | null;
  actualRpe?: number | null;
  completionStatus: "pending" | "completed" | "partial" | "skipped";
}

export function validateExerciseLogActuals(input: ExerciseLogActualInput): string[] {
  const errors: string[] = [];
  if (input.completionStatus === "skipped" || input.completionStatus === "pending") {
    return errors;
  }

  if (input.actualRpe !== null && input.actualRpe !== undefined) {
    if (input.actualRpe < 1 || input.actualRpe > 10) {
      errors.push("Actual RPE must be between 1 and 10.");
    }
  }
  if (input.actualWeight !== null && input.actualWeight !== undefined && input.actualWeight < 0) {
    errors.push("Actual weight cannot be negative.");
  }
  if (
    input.actualDurationSeconds !== null &&
    input.actualDurationSeconds !== undefined &&
    input.actualDurationSeconds < 0
  ) {
    errors.push("Actual duration cannot be negative.");
  }
  if (
    input.actualDistanceMeters !== null &&
    input.actualDistanceMeters !== undefined &&
    input.actualDistanceMeters < 0
  ) {
    errors.push("Actual distance cannot be negative.");
  }

  // Soft type validation — ensure at least one meaningful result is recorded when completed
  if (input.completionStatus === "completed") {
    switch (input.measurementType) {
      case "reps_weight":
      case "reps_only":
        if (
          (input.actualSets === null || input.actualSets === undefined) &&
          (input.actualReps === null || input.actualReps === undefined)
        ) {
          errors.push("Record sets or repetitions to mark this exercise completed.");
        }
        break;
      case "duration":
      case "rpe_duration":
        if (!input.actualDurationSeconds) {
          errors.push("Record duration (seconds) to mark this exercise completed.");
        }
        break;
      case "distance_duration":
        if (!input.actualDistanceMeters && !input.actualDurationSeconds) {
          errors.push("Record distance or duration to mark this cardio exercise completed.");
        }
        break;
      case "rounds_duration":
        if (!input.actualRounds && !input.actualDurationSeconds) {
          errors.push("Record rounds or duration to mark this exercise completed.");
        }
        break;
      case "custom":
        break;
    }
  }

  return errors;
}

export interface SnapshotSessionSlot {
  snapshotSessionId: string;
  sessionName: string;
  weekNumber: number;
  dayNumber: number;
  isRestDay: boolean;
}

export interface MissedWorkoutItem {
  snapshotSessionId: string;
  sessionName: string;
  scheduledDate: string;
  weekNumber: number;
  dayNumber: number;
}

export function computeMissedWorkouts(params: {
  programStatus: string;
  startDateIso: string;
  plannedEndDateIso: string;
  slots: SnapshotSessionSlot[];
  loggedKeys: Set<string>; // `${snapshotSessionId}:${YYYY-MM-DD}` with status completed/skipped/cancelled
  todayIso?: string;
}): MissedWorkoutItem[] {
  if (params.programStatus !== "active") return [];
  const today = params.todayIso ?? toIsoDate(new Date());
  const missed: MissedWorkoutItem[] = [];

  for (const slot of params.slots) {
    if (slot.isRestDay) continue;
    const schedDate = computeSessionScheduledDate(
      params.startDateIso,
      slot.weekNumber,
      slot.dayNumber,
    );
    if (schedDate < today && schedDate <= params.plannedEndDateIso) {
      const key = `${slot.snapshotSessionId}:${schedDate}`;
      if (!params.loggedKeys.has(key)) {
        missed.push({
          snapshotSessionId: slot.snapshotSessionId,
          sessionName: slot.sessionName,
          scheduledDate: schedDate,
          weekNumber: slot.weekNumber,
          dayNumber: slot.dayNumber,
        });
      }
    }
  }

  return missed.sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate));
}
