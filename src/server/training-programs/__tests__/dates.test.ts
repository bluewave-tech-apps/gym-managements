// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  computeAssessmentExpiresAt,
  computeInitialAssignmentStatus,
  computePlannedEndDate,
  computeSessionScheduledDate,
  isAssessmentValid,
} from "../dates";

describe("training program date math", () => {
  it("computes inclusive planned_end_date for multi-week programs", () => {
    expect(computePlannedEndDate("2026-01-01", 4)).toBe("2026-01-28");
    expect(computePlannedEndDate("2026-03-01", 1)).toBe("2026-03-07");
  });

  it("assigns scheduled for future start_date and active for today/past", () => {
    expect(computeInitialAssignmentStatus("2026-05-10", "2026-05-01")).toBe("scheduled");
    expect(computeInitialAssignmentStatus("2026-05-01", "2026-05-01")).toBe("active");
    expect(computeInitialAssignmentStatus("2026-04-20", "2026-05-01")).toBe("active");
  });

  it("returns null expiry for no_expiry or NULL validity days", () => {
    const approved = new Date("2026-01-01T00:00:00.000Z");
    expect(computeAssessmentExpiresAt(approved, "no_expiry", 90)).toBeNull();
    expect(computeAssessmentExpiresAt(approved, "days_from_approval", null)).toBeNull();
  });

  it("computes days_from_approval expiry and validates expiration", () => {
    const approved = new Date("2026-01-01T00:00:00.000Z");
    const expires = computeAssessmentExpiresAt(approved, "days_from_approval", 30);
    expect(expires?.toISOString()).toBe("2026-01-31T00:00:00.000Z");
    expect(isAssessmentValid("approved", expires, new Date("2026-01-15T00:00:00Z"))).toBe(true);
    expect(isAssessmentValid("approved", expires, new Date("2026-02-01T00:00:00Z"))).toBe(false);
    expect(isAssessmentValid("rejected", null)).toBe(false);
  });

  it("computes session scheduled date from week and day", () => {
    expect(computeSessionScheduledDate("2026-01-05", 1, 1)).toBe("2026-01-05");
    expect(computeSessionScheduledDate("2026-01-05", 2, 3)).toBe("2026-01-14");
  });
});
