/**
 * Pure multi-active-program conflict warning engine.
 * Warnings are surfaced prior to confirmation and never silently block valid assignments
 * unless training_program_settings.block_on_schedule_conflicts is explicitly enabled.
 */

export interface ProgramConflictWarning {
  code:
    | "OVERLAPPING_DAYS"
    | "EXCESSIVE_WEEKLY_FREQUENCY"
    | "EXCESSIVE_DAILY_DURATION"
    | "CONFLICTING_GOALS";
  severity: "warning" | "high";
  message: string;
}

export interface ActiveProgramSummary {
  id: string;
  programName: string;
  trainingDays: number[]; // 1..7
  estimatedSessionMinutes: number;
  goalCodes: string[];
  startDate: string;
  plannedEndDate: string;
}

export interface CandidateProgramSummary {
  programName: string;
  trainingDays: number[]; // 1..7
  estimatedSessionMinutes: number;
  goalCodes: string[];
  startDate: string;
  plannedEndDate: string;
}

const OPPOSING_GOAL_PAIRS: Array<[string, string]> = [
  ["fat_loss", "hypertrophy"],
  ["endurance", "strength"],
];

export function detectProgramConflicts(
  activePrograms: ActiveProgramSummary[],
  candidate: CandidateProgramSummary,
): ProgramConflictWarning[] {
  const warnings: ProgramConflictWarning[] = [];
  const candidateDaySet = new Set(candidate.trainingDays);

  // Only inspect programs whose date windows overlap the candidate window
  const overlapping = activePrograms.filter(
    (p) => p.startDate <= candidate.plannedEndDate && candidate.startDate <= p.plannedEndDate,
  );

  if (overlapping.length === 0) return warnings;

  for (const existing of overlapping) {
    const sharedDays = existing.trainingDays.filter((d) => candidateDaySet.has(d));
    if (sharedDays.length > 0) {
      warnings.push({
        code: "OVERLAPPING_DAYS",
        severity: "warning",
        message: `Overlaps on day(s) ${sharedDays.join(", ")} with active program "${existing.programName}".`,
      });
    }

    const combinedDuration = existing.estimatedSessionMinutes + candidate.estimatedSessionMinutes;
    if (sharedDays.length > 0 && combinedDuration > 150) {
      warnings.push({
        code: "EXCESSIVE_DAILY_DURATION",
        severity: "high",
        message: `Combined daily duration reaches ~${combinedDuration} min with "${existing.programName}".`,
      });
    }

    for (const [gA, gB] of OPPOSING_GOAL_PAIRS) {
      const pairConflict =
        (existing.goalCodes.includes(gA) && candidate.goalCodes.includes(gB)) ||
        (existing.goalCodes.includes(gB) && candidate.goalCodes.includes(gA));
      if (pairConflict) {
        warnings.push({
          code: "CONFLICTING_GOALS",
          severity: "warning",
          message: `Goal tension (${gA.replace("_", " ")} vs ${gB.replace("_", " ")}) with "${existing.programName}".`,
        });
      }
    }
  }

  const totalWeeklySessions =
    overlapping.reduce((sum, p) => sum + p.trainingDays.length, 0) + candidate.trainingDays.length;
  if (totalWeeklySessions > 7) {
    warnings.push({
      code: "EXCESSIVE_WEEKLY_FREQUENCY",
      severity: "high",
      message: `Combined training frequency reaches ${totalWeeklySessions} sessions/week across ${overlapping.length + 1} overlapping programs.`,
    });
  }

  return warnings;
}
