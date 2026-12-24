// @vitest-environment node
import { describe, expect, it } from "vitest";
import { detectProgramConflicts } from "../conflicts";

describe("detectProgramConflicts", () => {
  it("returns no warnings when date windows do not overlap", () => {
    const warnings = detectProgramConflicts(
      [
        {
          id: "1",
          programName: "Old Plan",
          trainingDays: [1, 3, 5],
          estimatedSessionMinutes: 90,
          goalCodes: ["strength"],
          startDate: "2026-01-01",
          plannedEndDate: "2026-01-28",
        },
      ],
      {
        programName: "New Plan",
        trainingDays: [1, 3, 5],
        estimatedSessionMinutes: 90,
        goalCodes: ["endurance"],
        startDate: "2026-02-01",
        plannedEndDate: "2026-02-28",
      },
    );
    expect(warnings).toEqual([]);
  });

  it("warns on overlapping days, excessive duration, goal tension, and frequency", () => {
    const warnings = detectProgramConflicts(
      [
        {
          id: "1",
          programName: "Powerlifting",
          trainingDays: [1, 2, 4, 5],
          estimatedSessionMinutes: 90,
          goalCodes: ["strength"],
          startDate: "2026-03-01",
          plannedEndDate: "2026-03-28",
        },
      ],
      {
        programName: "Marathon Base",
        trainingDays: [1, 3, 5, 6],
        estimatedSessionMinutes: 80,
        goalCodes: ["endurance"],
        startDate: "2026-03-10",
        plannedEndDate: "2026-04-06",
      },
    );
    const codes = warnings.map((w) => w.code);
    expect(codes).toContain("OVERLAPPING_DAYS");
    expect(codes).toContain("EXCESSIVE_DAILY_DURATION");
    expect(codes).toContain("CONFLICTING_GOALS");
    expect(codes).toContain("EXCESSIVE_WEEKLY_FREQUENCY");
  });
});
