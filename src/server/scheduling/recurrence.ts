import * as rruleNamespace from "rrule";
import type { RRule as RRuleType, Weekday } from "rrule";

// `rrule` ships CJS as `main` (dist/es5/rrule.js) and ESM as `module` (dist/esm/index.js)
// without an `exports` map, so Vite/Node SSR rejects named imports while bundlers expose
// them on the namespace directly. Unwrap both shapes safely for SSR, Vitest, and builds.
type RRuleModule = typeof rruleNamespace;
const rrulePkg: RRuleModule =
  typeof rruleNamespace.RRule === "function"
    ? rruleNamespace
    : (rruleNamespace as unknown as { default: RRuleModule }).default;
const { datetime, RRule } = rrulePkg;
import type {
  GeneratedOccurrence,
  MonthlyPattern,
  RecurrenceEndCondition,
  RecurrenceType,
} from "./types";
import {
  dateToIsoDate,
  localDateTimeToUtc,
  normalizeTimezone,
  parseIsoDateParts,
  parseLocalTimeParts,
} from "./timezone";

const JS_DAY_TO_RRULE: readonly Weekday[] = [
  RRule.SU, // 0 = Sunday
  RRule.MO, // 1 = Monday
  RRule.TU, // 2 = Tuesday
  RRule.WE, // 3 = Wednesday
  RRule.TH, // 4 = Thursday
  RRule.FR, // 5 = Friday
  RRule.SA, // 6 = Saturday
];

export interface RecurrenceRuleInput {
  recurrenceType: RecurrenceType;
  recurrenceInterval: number;
  startDate: string; // YYYY-MM-DD
  endCondition: RecurrenceEndCondition;
  endDate?: string | null; // YYYY-MM-DD when endCondition === 'on_date'
  maxOccurrences?: number | null; // when endCondition === 'after_occurrences'
  weekdays?: number[]; // 0=Sun..6=Sat for weekly
  monthlyPattern?: MonthlyPattern | null;
  localStartTime: string; // HH:mm
  durationMinutes: number;
  timezone: string;
  excludedDates?: string[]; // YYYY-MM-DD
}

export function buildOccurrenceKey(occurrenceDate: string, localStartTime: string): string {
  const { hour, minute } = parseLocalTimeParts(localStartTime);
  const hh = String(hour).padStart(2, "0");
  const mm = String(minute).padStart(2, "0");
  return `${occurrenceDate}T${hh}:${mm}`;
}

export function buildRRule(input: RecurrenceRuleInput): RRuleType | null {
  if (input.recurrenceType === "one_time") return null;

  const { year, month, day } = parseIsoDateParts(input.startDate);
  const dtstart = datetime(year, month, day, 0, 0, 0);
  const interval = Math.max(1, Math.trunc(input.recurrenceInterval || 1));

  const options: {
    freq: number;
    interval: number;
    dtstart: Date;
    wkst: Weekday;
    byweekday?: Weekday[];
    bymonthday?: number[];
    until?: Date;
    count?: number;
  } = {
    freq:
      input.recurrenceType === "daily"
        ? RRule.DAILY
        : input.recurrenceType === "weekly"
          ? RRule.WEEKLY
          : RRule.MONTHLY,
    interval,
    dtstart,
    wkst: RRule.SU,
  };

  if (input.recurrenceType === "weekly") {
    const days = (input.weekdays ?? [])
      .filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
      .sort((a, b) => a - b);
    const uniqueDays = Array.from(new Set(days));
    if (uniqueDays.length === 0) {
      const startDow = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
      options.byweekday = [JS_DAY_TO_RRULE[startDow]!];
    } else {
      options.byweekday = uniqueDays.map((d) => JS_DAY_TO_RRULE[d]!);
    }
  } else if (input.recurrenceType === "monthly") {
    const pattern = input.monthlyPattern;
    if (pattern?.mode === "nth_weekday" && pattern.weekPosition !== undefined && pattern.weekday !== undefined) {
      options.byweekday = [JS_DAY_TO_RRULE[pattern.weekday]!.nth(pattern.weekPosition)];
    } else if (pattern?.mode === "day_of_month" && pattern.dayOfMonth !== undefined) {
      options.bymonthday = [Math.min(31, Math.max(1, Math.trunc(pattern.dayOfMonth)))];
    } else {
      options.bymonthday = [day];
    }
  }

  if (input.endCondition === "on_date" && input.endDate) {
    if (input.endDate < input.startDate) {
      throw new Error("Recurrence end date cannot be earlier than start date.");
    }
    const endParts = parseIsoDateParts(input.endDate);
    options.until = datetime(endParts.year, endParts.month, endParts.day, 23, 59, 59);
  } else if (input.endCondition === "after_occurrences" && input.maxOccurrences) {
    if (input.maxOccurrences < 1) {
      throw new Error("maxOccurrences must be at least 1.");
    }
    options.count = Math.trunc(input.maxOccurrences);
  }

  return new RRule(options);
}

export function serializeRRuleString(input: RecurrenceRuleInput): string | null {
  const rule = buildRRule(input);
  return rule ? rule.toString() : null;
}

/**
 * Generates independent, DST-safe occurrences within `[windowStart, windowEnd]` inclusive.
 * Always evaluates recurrence in floating branch-local calendar dates via `rrule`,
 * then converts each wall-clock time to UTC `TIMESTAMPTZ` using `@date-fns/tz`.
 */
export function expandOccurrences(
  input: RecurrenceRuleInput,
  windowStart: string,
  windowEnd: string,
  maxCount = 200,
): GeneratedOccurrence[] {
  if (windowEnd < windowStart) {
    throw new Error("Generation window end date cannot be earlier than start date.");
  }
  if (input.endCondition === "on_date" && input.endDate && input.endDate < input.startDate) {
    throw new Error("Recurrence end date cannot be earlier than start date.");
  }
  if (!Number.isFinite(input.durationMinutes) || input.durationMinutes <= 0) {
    throw new Error("Duration must be a positive number of minutes.");
  }

  const tz = normalizeTimezone(input.timezone);
  const excluded = new Set(input.excludedDates ?? []);
  const durationMs = Math.trunc(input.durationMinutes) * 60_000;

  let candidateDates: string[] = [];

  if (input.recurrenceType === "one_time") {
    if (input.startDate >= windowStart && input.startDate <= windowEnd) {
      candidateDates = [input.startDate];
    }
  } else {
    const rule = buildRRule(input);
    if (!rule) return [];

    const ws = parseIsoDateParts(windowStart);
    const we = parseIsoDateParts(windowEnd);
    const after = datetime(ws.year, ws.month, ws.day, 0, 0, 0);
    const before = datetime(we.year, we.month, we.day, 23, 59, 59);

    let count = 0;
    const rawDates = rule.between(after, before, true, () => {
      count += 1;
      return count <= maxCount;
    });

    candidateDates = rawDates.map((d) => dateToIsoDate(d));
  }

  const results: GeneratedOccurrence[] = [];
  for (const occDate of candidateDates) {
    if (excluded.has(occDate)) continue;
    if (occDate < input.startDate) continue;
    if (input.endCondition === "on_date" && input.endDate && occDate > input.endDate) continue;

    const { utcDate, dstIssue } = localDateTimeToUtc(occDate, input.localStartTime, tz);
    const endsAt = new Date(utcDate.getTime() + durationMs);
    results.push({
      occurrenceDate: occDate,
      occurrenceKey: buildOccurrenceKey(occDate, input.localStartTime),
      startsAt: utcDate,
      endsAt,
      durationMinutes: Math.trunc(input.durationMinutes),
      timezone: tz,
      dstIssue,
    });
  }

  return results;
}
