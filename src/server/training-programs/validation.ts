/**
 * Pure prescription & program publish validation helpers.
 */

export type MeasurementType =
  | "reps_weight"
  | "reps_only"
  | "duration"
  | "distance_duration"
  | "rounds_duration"
  | "rpe_duration"
  | "custom";

export interface PrescriptionInput {
  measurementType: MeasurementType;
  sets?: number | null;
  minReps?: number | null;
  maxReps?: number | null;
  targetWeight?: number | null;
  targetDurationSeconds?: number | null;
  targetDistanceMeters?: number | null;
  targetRounds?: number | null;
  restSeconds?: number | null;
  targetRpe?: number | null;
}

export function validateExercisePrescription(p: PrescriptionInput): string[] {
  const errors: string[] = [];

  if (p.sets !== null && p.sets !== undefined && p.sets < 1) {
    errors.push("Sets must be at least 1.");
  }
  if (p.minReps !== null && p.minReps !== undefined && p.minReps < 1) {
    errors.push("Minimum reps must be at least 1.");
  }
  if (p.maxReps !== null && p.maxReps !== undefined && p.maxReps < 1) {
    errors.push("Maximum reps must be at least 1.");
  }
  if (
    p.minReps !== null &&
    p.minReps !== undefined &&
    p.maxReps !== null &&
    p.maxReps !== undefined &&
    p.minReps > p.maxReps
  ) {
    errors.push("Minimum reps cannot exceed maximum reps.");
  }
  if (p.targetWeight !== null && p.targetWeight !== undefined && p.targetWeight < 0) {
    errors.push("Target weight cannot be negative.");
  }
  if (
    p.targetDurationSeconds !== null &&
    p.targetDurationSeconds !== undefined &&
    p.targetDurationSeconds < 1
  ) {
    errors.push("Target duration must be at least 1 second.");
  }
  if (
    p.targetDistanceMeters !== null &&
    p.targetDistanceMeters !== undefined &&
    p.targetDistanceMeters <= 0
  ) {
    errors.push("Target distance must be greater than 0.");
  }
  if (p.targetRounds !== null && p.targetRounds !== undefined && p.targetRounds < 1) {
    errors.push("Target rounds must be at least 1.");
  }
  if (p.restSeconds !== null && p.restSeconds !== undefined && p.restSeconds < 0) {
    errors.push("Rest seconds cannot be negative.");
  }
  if (
    p.targetRpe !== null &&
    p.targetRpe !== undefined &&
    (p.targetRpe < 1 || p.targetRpe > 10)
  ) {
    errors.push("Target RPE must be between 1 and 10.");
  }

  // Flexible type-specific checks
  switch (p.measurementType) {
    case "reps_weight":
      if (!p.sets) errors.push("Sets are required for reps & weight exercises.");
      if (!p.minReps && !p.maxReps) {
        errors.push("Target repetitions (min or max) are required for reps & weight exercises.");
      }
      break;
    case "reps_only":
      if (!p.sets) errors.push("Sets are required for reps-only exercises.");
      if (!p.minReps && !p.maxReps) {
        errors.push("Target repetitions are required for reps-only exercises.");
      }
      break;
    case "duration":
      if (!p.targetDurationSeconds) {
        errors.push("Target duration (seconds) is required for duration-based exercises.");
      }
      break;
    case "distance_duration":
      if (!p.targetDistanceMeters && !p.targetDurationSeconds) {
        errors.push("Either target distance or target duration is required for cardio exercises.");
      }
      break;
    case "rounds_duration":
      if (!p.targetRounds || !p.targetDurationSeconds) {
        errors.push("Rounds and duration are required for rounds/duration exercises.");
      }
      break;
    case "rpe_duration":
      if (!p.targetDurationSeconds || !p.targetRpe) {
        errors.push("Duration and target RPE are required for RPE/duration exercises.");
      }
      break;
    case "custom":
      break;
  }

  return errors;
}

export interface PublishCheckInput {
  status: string;
  goalCount: number;
  weekCount: number;
  sessions: Array<{
    name: string;
    isRestDay: boolean;
    exercises: PrescriptionInput[];
  }>;
}

export function validateProgramVersionForPublish(input: PublishCheckInput): {
  valid: boolean;
  errors: string[];
} {
  const errors: string[] = [];
  if (input.status !== "draft") {
    errors.push("Only draft program versions can be published.");
  }
  if (input.goalCount < 1) {
    errors.push("At least one training goal is required before publishing.");
  }
  if (input.weekCount < 1) {
    errors.push("At least one training week is required before publishing.");
  }
  if (input.sessions.length < 1) {
    errors.push("At least one training session is required before publishing.");
  }
  for (const s of input.sessions) {
    if (s.isRestDay) continue;
    for (let i = 0; i < s.exercises.length; i++) {
      const ex = s.exercises[i];
      if (!ex) continue;
      const exErrs = validateExercisePrescription(ex);
      for (const e of exErrs) {
        errors.push(`Session "${s.name}" exercise #${i + 1}: ${e}`);
      }
    }
  }
  return { valid: errors.length === 0, errors };
}

/**
 * Shallow object diff helper for field-level audit logs.
 */
export function buildFieldDiff(
  oldObj: Record<string, unknown>,
  newObj: Record<string, unknown>,
): Array<{ fieldName: string; oldValue: unknown; newValue: unknown }> {
  const keys = new Set([...Object.keys(oldObj), ...Object.keys(newObj)]);
  const changes: Array<{ fieldName: string; oldValue: unknown; newValue: unknown }> = [];
  for (const key of keys) {
    const a = oldObj[key];
    const b = newObj[key];
    if (JSON.stringify(a) !== JSON.stringify(b)) {
      changes.push({ fieldName: key, oldValue: a ?? null, newValue: b ?? null });
    }
  }
  return changes;
}
