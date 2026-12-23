// @vitest-environment node
import { describe, expect, it } from "vitest";
import { expandOccurrences, serializeRRuleString } from "../recurrence";
import { localDateTimeToUtc, getLocalPartsInTimezone } from "../timezone";

describe("recurrence & DST-safe timezone engine", () => {
  it("expands one_time occurrence inside window", () => {
    const out = expandOccurrences(
      {
        recurrenceType: "one_time",
        recurrenceInterval: 1,
        startDate: "2026-05-10",
        endCondition: "never",
        localStartTime: "18:00",
        durationMinutes: 60,
        timezone: "UTC",
      },
      "2026-05-01",
      "2026-05-31",
    );
    expect(out).toHaveLength(1);
    expect(out[0]?.occurrenceDate).toBe("2026-05-10");
    expect(out[0]?.occurrenceKey).toBe("2026-05-10T18:00");
    expect(out[0]?.endsAt.getTime() - out[0]!.startsAt.getTime()).toBe(60 * 60_000);
  });

  it("expands weekly multi-weekday recurrence (Sun/Tue/Thu) with stable keys", () => {
    const out = expandOccurrences(
      {
        recurrenceType: "weekly",
        recurrenceInterval: 1,
        startDate: "2026-05-03", // Sunday
        endCondition: "on_date",
        endDate: "2026-05-16",
        weekdays: [0, 2, 4], // Sun, Tue, Thu
        localStartTime: "18:00",
        durationMinutes: 60,
        timezone: "Africa/Cairo",
      },
      "2026-05-01",
      "2026-05-31",
    );
    expect(out.map((o) => o.occurrenceDate)).toEqual([
      "2026-05-03",
      "2026-05-05",
      "2026-05-07",
      "2026-05-10",
      "2026-05-12",
      "2026-05-14",
    ]);
    expect(out.every((o) => o.occurrenceKey.endsWith("T18:00"))).toBe(true);
    // Repeated expansion yields identical occurrence keys (idempotency foundation)
    const out2 = expandOccurrences(
      {
        recurrenceType: "weekly",
        recurrenceInterval: 1,
        startDate: "2026-05-03",
        endCondition: "on_date",
        endDate: "2026-05-16",
        weekdays: [0, 2, 4],
        localStartTime: "18:00",
        durationMinutes: 60,
        timezone: "Africa/Cairo",
      },
      "2026-05-01",
      "2026-05-31",
    );
    expect(out2.map((o) => o.occurrenceKey)).toEqual(out.map((o) => o.occurrenceKey));
  });

  it("supports monthly nth_weekday (last Friday of each month) and RFC 5545 serialization", () => {
    const input = {
      recurrenceType: "monthly" as const,
      recurrenceInterval: 1,
      startDate: "2026-01-01",
      endCondition: "after_occurrences" as const,
      maxOccurrences: 3,
      monthlyPattern: { mode: "nth_weekday" as const, weekPosition: -1 as const, weekday: 5 as const },
      localStartTime: "19:30",
      durationMinutes: 45,
      timezone: "UTC",
    };
    const rruleStr = serializeRRuleString(input);
    expect(rruleStr).toContain("FREQ=MONTHLY");
    expect(rruleStr).toContain("BYDAY=-1FR");
    expect(rruleStr).toContain("COUNT=3");

    const out = expandOccurrences(input, "2026-01-01", "2026-12-31");
    expect(out.map((o) => o.occurrenceDate)).toEqual([
      "2026-01-30",
      "2026-02-27",
      "2026-03-27",
    ]);
  });

  it("supports excludedDates and rejects endDate < startDate", () => {
    const out = expandOccurrences(
      {
        recurrenceType: "daily",
        recurrenceInterval: 1,
        startDate: "2026-05-01",
        endCondition: "on_date",
        endDate: "2026-05-04",
        localStartTime: "09:00",
        durationMinutes: 60,
        timezone: "UTC",
        excludedDates: ["2026-05-02"],
      },
      "2026-05-01",
      "2026-05-10",
    );
    expect(out.map((o) => o.occurrenceDate)).toEqual([
      "2026-05-01",
      "2026-05-03",
      "2026-05-04",
    ]);

    expect(() =>
      expandOccurrences(
        {
          recurrenceType: "daily",
          recurrenceInterval: 1,
          startDate: "2026-05-10",
          endCondition: "on_date",
          endDate: "2026-05-01",
          localStartTime: "09:00",
          durationMinutes: 60,
          timezone: "UTC",
        },
        "2026-05-01",
        "2026-05-31",
      ),
    ).toThrow(/end date/i);
  });

  it("keeps wall-clock time across DST transition in America/New_York and preserves real duration", () => {
    // 2026-03-08 is US spring forward (02:00 -> 03:00)
    const before = localDateTimeToUtc("2026-03-07", "10:00", "America/New_York");
    const after = localDateTimeToUtc("2026-03-09", "10:00", "America/New_York");
    expect(getLocalPartsInTimezone(before.utcDate, "America/New_York").timeHm).toBe("10:00");
    expect(getLocalPartsInTimezone(after.utcDate, "America/New_York").timeHm).toBe("10:00");
    // UTC hour shifted from 15:00Z (EST) to 14:00Z (EDT)
    expect(before.utcDate.getUTCHours()).toBe(15);
    expect(after.utcDate.getUTCHours()).toBe(14);

    // Non-existent local time during spring forward gap
    const gap = localDateTimeToUtc("2026-03-08", "02:30", "America/New_York");
    expect(gap.dstIssue).toBe("non_existent_local_time");

    // Fall-back ambiguous time (2026-11-01 01:30 EDT/EST)
    const fold = localDateTimeToUtc("2026-11-01", "01:30", "America/New_York");
    expect(fold.dstIssue).toBe("ambiguous_local_time");
  });
});
