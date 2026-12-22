import { describe, expect, it } from "vitest";
import {
  addDays,
  addMonthsClamped,
  addYearsClamped,
  calculateEndDate,
  diffDays,
  inclusiveDaysBetween,
  isLeapYear,
  rangesOverlap,
  todayInTimezone,
} from "./dates";

describe("membership dates", () => {
  it("detects leap years correctly", () => {
    expect(isLeapYear(2024)).toBe(true);
    expect(isLeapYear(2000)).toBe(true);
    expect(isLeapYear(1900)).toBe(false);
    expect(isLeapYear(2026)).toBe(false);
  });

  it("calculates inclusive end dates for days and weeks", () => {
    expect(calculateEndDate("2026-01-01", 1, "days")).toBe("2026-01-01");
    expect(calculateEndDate("2026-01-01", 30, "days")).toBe("2026-01-30");
    expect(calculateEndDate("2026-01-01", 2, "weeks")).toBe("2026-01-14");
  });

  it("clamps month-end dates and avoids renewal gaps/overlaps", () => {
    expect(calculateEndDate("2026-01-01", 1, "months")).toBe("2026-01-31");
    expect(addDays("2026-01-31", 1)).toBe("2026-02-01");
    expect(addMonthsClamped("2026-01-31", 1)).toBe("2026-02-28");
    expect(calculateEndDate("2026-01-31", 1, "months")).toBe("2026-02-27");
    expect(addMonthsClamped("2024-01-31", 1)).toBe("2024-02-29");
    expect(calculateEndDate("2024-01-31", 1, "months")).toBe("2024-02-28");
  });

  it("handles leap year + 1 year clamping", () => {
    expect(addYearsClamped("2024-02-29", 1)).toBe("2025-02-28");
    expect(calculateEndDate("2024-02-29", 1, "years")).toBe("2025-02-27");
    expect(calculateEndDate("2024-01-01", 1, "years")).toBe("2024-12-31");
  });

  it("computes inclusive freeze days and overlaps", () => {
    expect(inclusiveDaysBetween("2026-03-01", "2026-03-01")).toBe(1);
    expect(inclusiveDaysBetween("2026-03-01", "2026-03-07")).toBe(7);
    expect(() => inclusiveDaysBetween("2026-03-08", "2026-03-07")).toThrow();
    expect(diffDays("2026-03-10", "2026-03-07")).toBe(3);
    expect(rangesOverlap("2026-01-01", "2026-01-10", "2026-01-10", "2026-01-20")).toBe(true);
    expect(rangesOverlap("2026-01-01", "2026-01-09", "2026-01-10", "2026-01-20")).toBe(false);
  });

  it("evaluates branch-local today across timezone boundary", () => {
    // 2026-12-22 23:30 UTC is already 2026-12-23 01:30 in Africa/Cairo (UTC+2)
    const utcLate = new Date("2026-12-22T23:30:00Z");
    expect(todayInTimezone("UTC", utcLate)).toBe("2026-12-22");
    expect(todayInTimezone("Africa/Cairo", utcLate)).toBe("2026-12-23");
  });
});
