// @vitest-environment node
import { describe, expect, it } from "vitest";
import { computeMissedWorkouts, validateExerciseLogActuals } from "../workouts";

describe("workout tracking rules", () => {
  it("allows skipping without actual metrics", () => {
    expect(
      validateExerciseLogActuals({
        measurementType: "reps_weight",
        completionStatus: "skipped",
      }),
    ).toEqual([]);
  });

  it("validates cardio/duration exercises without requiring reps or weight", () => {
    expect(
      validateExerciseLogActuals({
        measurementType: "duration",
        actualDurationSeconds: 60,
        completionStatus: "completed",
      }),
    ).toEqual([]);
    expect(
      validateExerciseLogActuals({
        measurementType: "distance_duration",
        actualDistanceMeters: 3000,
        completionStatus: "completed",
      }),
    ).toEqual([]);
    expect(
      validateExerciseLogActuals({
        measurementType: "duration",
        completionStatus: "completed",
      }).length,
    ).toBe(1);
  });

  it("rejects RPE out of 1..10 range", () => {
    expect(
      validateExerciseLogActuals({
        measurementType: "reps_weight",
        actualSets: 3,
        actualReps: 10,
        actualRpe: 12,
        completionStatus: "completed",
      }).length,
    ).toBe(1);
  });

  it("derives missed workouts dynamically excluding rest days and logged sessions", () => {
    const missed = computeMissedWorkouts({
      programStatus: "active",
      startDateIso: "2026-01-01",
      plannedEndDateIso: "2026-01-28",
      todayIso: "2026-01-10",
      slots: [
        { snapshotSessionId: "s1", sessionName: "Day 1", weekNumber: 1, dayNumber: 1, isRestDay: false },
        { snapshotSessionId: "s2", sessionName: "Rest", weekNumber: 1, dayNumber: 2, isRestDay: true },
        { snapshotSessionId: "s3", sessionName: "Day 3", weekNumber: 1, dayNumber: 3, isRestDay: false },
        { snapshotSessionId: "s4", sessionName: "Future", weekNumber: 3, dayNumber: 1, isRestDay: false },
      ],
      loggedKeys: new Set(["s1:2026-01-01"]),
    });
    expect(missed).toEqual([
      {
        snapshotSessionId: "s3",
        sessionName: "Day 3",
        scheduledDate: "2026-01-03",
        weekNumber: 1,
        dayNumber: 3,
      },
    ]);
  });
});
