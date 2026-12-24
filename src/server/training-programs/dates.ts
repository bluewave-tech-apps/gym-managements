/**
 * Pure date calculations for Training Programs (no DB/IO side effects).
 */

/**
 * Formats a UTC Date as YYYY-MM-DD.
 */
export function toIsoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/**
 * Parses a YYYY-MM-DD string safely into UTC midnight Date.
 */
export function parseIsoDate(value: string): Date {
  const m = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) {
    throw new Error(`Invalid ISO date format (expected YYYY-MM-DD): ${value}`);
  }
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    throw new Error(`Invalid calendar date: ${value}`);
  }
  return dt;
}

/**
 * Inclusive end date calculation for a multi-week program.
 * Example: 4 weeks starting 2026-01-01 -> 2026-01-28 (28 inclusive days).
 */
export function computePlannedEndDate(startDateIso: string, durationWeeks: number): string {
  if (!Number.isInteger(durationWeeks) || durationWeeks < 1) {
    throw new Error("durationWeeks must be a positive integer.");
  }
  const start = parseIsoDate(startDateIso);
  const totalDays = durationWeeks * 7;
  const end = new Date(start.getTime() + (totalDays - 1) * 86_400_000);
  return toIsoDate(end);
}

/**
 * Initial assignment status based on manual start_date vs today (UTC ISO date).
 * - Future start date -> 'scheduled'
 * - Today or past start date -> 'active'
 */
export function computeInitialAssignmentStatus(
  startDateIso: string,
  todayIso: string = toIsoDate(new Date()),
): "scheduled" | "active" {
  return startDateIso > todayIso ? "scheduled" : "active";
}

/**
 * Computes assessment expiry timestamp from approvedAt and validity settings.
 * NULL validityDays or 'no_expiry' mode returns null (no automatic expiry).
 */
export function computeAssessmentExpiresAt(
  approvedAt: Date,
  validityMode: "no_expiry" | "days_from_approval",
  validityDays: number | null,
): Date | null {
  if (validityMode === "no_expiry" || validityDays === null || validityDays <= 0) {
    return null;
  }
  return new Date(approvedAt.getTime() + validityDays * 86_400_000);
}

/**
 * Checks whether an approved assessment is currently valid (not expired).
 */
export function isAssessmentValid(
  status: string,
  expiresAt: Date | null,
  now: Date = new Date(),
): boolean {
  if (status !== "approved") return false;
  if (expiresAt === null) return true;
  return expiresAt.getTime() >= now.getTime();
}

/**
 * Inclusive day difference between two ISO dates (b - a).
 */
export function diffDaysInclusive(startDateIso: string, endDateIso: string): number {
  const a = parseIsoDate(startDateIso);
  const b = parseIsoDate(endDateIso);
  return Math.round((b.getTime() - a.getTime()) / 86_400_000);
}

/**
 * Computes the scheduled date of a program session given the program start date,
 * week number (1-indexed), and day number within the week (1..7).
 */
export function computeSessionScheduledDate(
  startDateIso: string,
  weekNumber: number,
  dayNumber: number,
): string {
  const start = parseIsoDate(startDateIso);
  const offsetDays = (weekNumber - 1) * 7 + (dayNumber - 1);
  return toIsoDate(new Date(start.getTime() + offsetDays * 86_400_000));
}
