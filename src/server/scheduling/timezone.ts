import { TZDate } from "@date-fns/tz";

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const HH_MM_RE = /^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/;

export function isValidIanaTimezone(tz: string): boolean {
  if (!tz || tz.trim().length === 0) return false;
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function normalizeTimezone(tz: string | null | undefined, fallback = "UTC"): string {
  if (tz && isValidIanaTimezone(tz)) return tz;
  return isValidIanaTimezone(fallback) ? fallback : "UTC";
}

export function parseIsoDateParts(dateIso: string): { year: number; month: number; day: number } {
  const m = ISO_DATE_RE.exec(dateIso);
  if (!m) throw new Error(`Invalid ISO date: ${dateIso}`);
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    throw new Error(`Calendar date does not exist: ${dateIso}`);
  }
  return { year, month, day };
}

export function parseLocalTimeParts(timeStr: string): { hour: number; minute: number; second: number } {
  const m = HH_MM_RE.exec(timeStr.trim());
  if (!m) throw new Error(`Invalid local time (expected HH:mm): ${timeStr}`);
  return {
    hour: Number(m[1]),
    minute: Number(m[2]),
    second: m[3] ? Number(m[3]) : 0,
  };
}

export interface LocalToUtcResult {
  utcDate: Date;
  dstIssue: "none" | "non_existent_local_time" | "ambiguous_local_time";
}

/**
 * Converts a branch-local calendar date (`YYYY-MM-DD`) and wall time (`HH:mm`)
 * into a UTC `Date` using `@date-fns/tz` `TZDate`, explicitly detecting DST
 * spring-forward gaps (non-existent wall times) and fall-back folds (ambiguous times).
 */
export function localDateTimeToUtc(
  dateIso: string,
  localTime: string,
  timezone: string,
): LocalToUtcResult {
  const tz = normalizeTimezone(timezone);
  const { year, month, day } = parseIsoDateParts(dateIso);
  const { hour, minute, second } = parseLocalTimeParts(localTime);

  const tzDate = new TZDate(year, month - 1, day, hour, minute, second, 0, tz);
  const utcMs = tzDate.getTime();
  if (Number.isNaN(utcMs)) {
    throw new Error(`Could not resolve ${dateIso} ${localTime} in timezone ${tz}`);
  }

  // Detect DST spring-forward gap: wall-clock getters no longer match requested hour/minute.
  const actualHour = tzDate.getHours();
  const actualMinute = tzDate.getMinutes();
  if (actualHour !== hour || actualMinute !== minute) {
    return {
      utcDate: new Date(utcMs),
      dstIssue: "non_existent_local_time",
    };
  }

  // Detect DST fall-back fold: probing +/- 1 hour yields the same wall-clock hour & minute.
  const probeBack = new TZDate(utcMs - 3_600_000, tz);
  const probeForward = new TZDate(utcMs + 3_600_000, tz);
  const matchesBack =
    probeBack.getFullYear() === year &&
    probeBack.getMonth() === month - 1 &&
    probeBack.getDate() === day &&
    probeBack.getHours() === hour &&
    probeBack.getMinutes() === minute;
  const matchesForward =
    probeForward.getFullYear() === year &&
    probeForward.getMonth() === month - 1 &&
    probeForward.getDate() === day &&
    probeForward.getHours() === hour &&
    probeForward.getMinutes() === minute;

  return {
    utcDate: new Date(utcMs),
    dstIssue: matchesBack || matchesForward ? "ambiguous_local_time" : "none",
  };
}

/**
 * Formats a UTC Date as local date (`YYYY-MM-DD`), local time (`HH:mm`), and weekday (`0=Sun..6=Sat`)
 * in the specified IANA timezone.
 */
export function getLocalPartsInTimezone(
  utcDate: Date,
  timezone: string,
): { dateIso: string; timeHm: string; dayOfWeek: number; minuteOfDay: number } {
  const tz = normalizeTimezone(timezone);
  const z = new TZDate(utcDate.getTime(), tz);
  const y = String(z.getFullYear()).padStart(4, "0");
  const mo = String(z.getMonth() + 1).padStart(2, "0");
  const d = String(z.getDate()).padStart(2, "0");
  const hh = String(z.getHours()).padStart(2, "0");
  const mm = String(z.getMinutes()).padStart(2, "0");
  return {
    dateIso: `${y}-${mo}-${d}`,
    timeHm: `${hh}:${mm}`,
    dayOfWeek: z.getDay(),
    minuteOfDay: z.getHours() * 60 + z.getMinutes(),
  };
}

export function timeStringToMinutes(timeStr: string): number {
  const { hour, minute } = parseLocalTimeParts(timeStr);
  return hour * 60 + minute;
}

export function minutesToTimeString(totalMinutes: number): string {
  const clamped = ((totalMinutes % 1440) + 1440) % 1440;
  const hh = String(Math.floor(clamped / 60)).padStart(2, "0");
  const mm = String(clamped % 60).padStart(2, "0");
  return `${hh}:${mm}`;
}

export function dateToIsoDate(d: Date): string {
  const y = String(d.getUTCFullYear()).padStart(4, "0");
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function dbTimeToHm(d: Date | string): string {
  if (typeof d === "string") {
    const m = /^(\d{2}):(\d{2})/.exec(d.trim());
    return m ? `${m[1]}:${m[2]}` : "00:00";
  }
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

export function addDaysToIsoDate(dateIso: string, days: number): string {
  const { year, month, day } = parseIsoDateParts(dateIso);
  const dt = new Date(Date.UTC(year, month - 1, day + days));
  return dateToIsoDate(dt);
}

export function todayIsoInTimezone(timezone: string, now: Date = new Date()): string {
  return getLocalPartsInTimezone(now, timezone).dateIso;
}
