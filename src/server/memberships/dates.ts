/**
 * Pure calendar duration & branch-timezone date utilities (zero DB/UI deps).
 *
 * Conventions:
 * - Subscription boundaries are ISO calendar dates `YYYY-MM-DD`.
 * - End dates are inclusive: a 1-month subscription starting 2026-01-01 ends 2026-01-31.
 * - Month-end clamping: 2026-01-31 + 1 month - 1 day = 2026-02-27 (next renewal starts 2026-02-28).
 * - Leap years: 2024-02-29 + 1 year - 1 day = 2025-02-27.
 * - Inclusive freeze days: (freezeEnd - freezeStart) + 1.
 */

export type DurationUnit = "days" | "weeks" | "months" | "years";

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function parseIsoDate(dateStr: string): { year: number; month: number; day: number } {
  if (!ISO_DATE_RE.test(dateStr)) {
    throw new Error(`Invalid ISO date string: "${dateStr}" (expected YYYY-MM-DD)`);
  }
  const parts = dateStr.split("-").map(Number);
  const y = parts[0] ?? 0;
  const m = parts[1] ?? 0;
  const d = parts[2] ?? 0;
  const check = new Date(Date.UTC(y, m - 1, d));
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d) {
    throw new Error(`Non-existent calendar date: "${dateStr}"`);
  }
  return { year: y, month: m, day: d };
}

function formatUtcDate(d: Date): string {
  const y = String(d.getUTCFullYear()).padStart(4, "0");
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInMonth(year: number, month1To12: number): number {
  return new Date(Date.UTC(year, month1To12, 0)).getUTCDate();
}

export function addDays(dateStr: string, days: number): string {
  const { year, month, day } = parseIsoDate(dateStr);
  const d = new Date(Date.UTC(year, month - 1, day + days));
  return formatUtcDate(d);
}

export function addMonthsClamped(dateStr: string, months: number): string {
  const { year, month, day } = parseIsoDate(dateStr);
  const totalMonths = year * 12 + (month - 1) + months;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = (totalMonths % 12) + 1;
  const maxDay = daysInMonth(targetYear, targetMonth);
  const targetDay = Math.min(day, maxDay);
  return formatUtcDate(new Date(Date.UTC(targetYear, targetMonth - 1, targetDay)));
}

export function addYearsClamped(dateStr: string, years: number): string {
  const { year, month, day } = parseIsoDate(dateStr);
  const targetYear = year + years;
  const maxDay = daysInMonth(targetYear, month);
  const targetDay = Math.min(day, maxDay);
  return formatUtcDate(new Date(Date.UTC(targetYear, month - 1, targetDay)));
}

/**
 * Compute inclusive subscription end date from a start date + calendar duration.
 * Consecutive renewals starting on `addDays(endDate, 1)` never gap or overlap.
 */
export function calculateEndDate(startDate: string, durationValue: number, durationUnit: DurationUnit): string {
  if (!Number.isInteger(durationValue) || durationValue <= 0) {
    throw new Error("durationValue must be a positive integer");
  }
  switch (durationUnit) {
    case "days":
      return addDays(startDate, durationValue - 1);
    case "weeks":
      return addDays(startDate, durationValue * 7 - 1);
    case "months":
      return addDays(addMonthsClamped(startDate, durationValue), -1);
    case "years":
      return addDays(addYearsClamped(startDate, durationValue), -1);
  }
}

/** Inclusive number of days between two ISO dates (e.g. 2026-01-01 to 2026-01-01 = 1). */
export function inclusiveDaysBetween(startDate: string, endDate: string): number {
  const s = parseIsoDate(startDate);
  const e = parseIsoDate(endDate);
  const sMs = Date.UTC(s.year, s.month - 1, s.day);
  const eMs = Date.UTC(e.year, e.month - 1, e.day);
  const diff = Math.round((eMs - sMs) / 86_400_000);
  if (diff < 0) {
    throw new Error(`endDate (${endDate}) cannot be earlier than startDate (${startDate})`);
  }
  return diff + 1;
}

/** Signed difference `a - b` in calendar days. */
export function diffDays(a: string, b: string): number {
  const da = parseIsoDate(a);
  const db = parseIsoDate(b);
  return Math.round(
    (Date.UTC(da.year, da.month - 1, da.day) - Date.UTC(db.year, db.month - 1, db.day)) / 86_400_000,
  );
}

/** Check whether two inclusive date ranges `[aStart, aEnd]` and `[bStart, bEnd]` overlap. */
export function rangesOverlap(aStart: string, aEnd: string, bStart: string, bEnd: string): boolean {
  return aStart <= bEnd && bStart <= aEnd;
}

/** Returns "today" as `YYYY-MM-DD` evaluated in the given IANA timezone. */
export function todayInTimezone(timezone: string, now: Date = new Date()): string {
  const tz = timezone && timezone.trim().length > 0 ? timezone : "UTC";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);

  const year = parts.find((p) => p.type === "year")?.value;
  const month = parts.find((p) => p.type === "month")?.value;
  const day = parts.find((p) => p.type === "day")?.value;
  if (!year || !month || !day) {
    throw new Error(`Failed to resolve date in timezone "${tz}"`);
  }
  return `${year}-${month}-${day}`;
}

/** Normalize a PostgreSQL Date object (or ISO string) into `YYYY-MM-DD`. */
export function toIsoDateString(value: Date | string): string {
  if (typeof value === "string") {
    return value.slice(0, 10);
  }
  return formatUtcDate(value);
}

/** Convert an ISO `YYYY-MM-DD` string into a UTC midnight `Date` for Prisma `@db.Date`. */
export function isoDateToUtcDate(dateStr: string): Date {
  const { year, month, day } = parseIsoDate(dateStr);
  return new Date(Date.UTC(year, month - 1, day));
}

/** Convert an inclusive ISO end date to its half-open `endDateExclusive` (`endDate + 1`). */
export function toExclusiveEndDate(inclusiveEndDate: string): string {
  return addDays(inclusiveEndDate, 1);
}

/**
 * Compute the UTC timestamp corresponding to `00:00:00` local time on `isoDate` in `timezone`.
 * Fixes the UTC-midnight bug when counting branch-local daily visits.
 */
export function branchDayStartUtc(timezone: string, isoDate: string): Date {
  const tz = timezone && timezone.trim().length > 0 ? timezone : "UTC";
  const { year, month, day } = parseIsoDate(isoDate);
  const utcGuess = new Date(Date.UTC(year, month - 1, day, 0, 0, 0));

  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const parts = formatter.formatToParts(utcGuess);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  const tzAsUtcMs = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  const offsetMs = tzAsUtcMs - utcGuess.getTime();
  return new Date(utcGuess.getTime() - offsetMs);
}
