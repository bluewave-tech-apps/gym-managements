// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  buildFieldDiff,
  validateExercisePrescription,
  validateProgramVersionForPublish,
} from "../validation";

describe("validateExercisePrescription", () => {
  it("requires sets and reps for reps_weight exercises", () => {
    const errs = validateExercisePrescription({ measurementType: "reps_weight" });
    expect(errs.length).toBeGreaterThanOrEqual(2);
  });

  it("rejects minReps > maxReps", () => {
    const errs = validateExercisePrescription({
      measurementType: "reps_weight",
      sets: 3,
      minReps: 12,
      maxReps: 8,
    });
    expect(errs.some((e) => e.includes("Minimum reps"))).toBe(true);
  });

  it("accepts duration-only mobility/plank prescription without weight/reps", () => {
    const errs = validateExercisePrescription({
      measurementType: "duration",
      targetDurationSeconds: 60,
      restSeconds: 30,
    });
    expect(errs).toEqual([]);
  });

  it("accepts cardio distance/duration prescription", () => {
    const errs = validateExercisePrescription({
      measurementType: "distance_duration",
      targetDistanceMeters: 5000,
    });
    expect(errs).toEqual([]);
  });

  it("rejects RPE outside 1..10", () => {
    const errs = validateExercisePrescription({
      measurementType: "rpe_duration",
      targetDurationSeconds: 1200,
      targetRpe: 11,
    });
    expect(errs.some((e) => e.includes("RPE"))).toBe(true);
  });
});

describe("validateProgramVersionForPublish", () => {
  it("blocks publishing without goals, weeks, or sessions", () => {
    const res = validateProgramVersionForPublish({
      status: "draft",
      goalCount: 0,
      weekCount: 0,
      sessions: [],
    });
    expect(res.valid).toBe(false);
    expect(res.errors.length).toBe(3);
  });

  it("blocks publishing non-draft versions", () => {
    const res = validateProgramVersionForPublish({
      status: "published",
      goalCount: 1,
      weekCount: 1,
      sessions: [{ name: "Day 1", isRestDay: true, exercises: [] }],
    });
    expect(res.valid).toBe(false);
  });

  it("allows valid draft version with goals, weeks, sessions, and valid prescriptions", () => {
    const res = validateProgramVersionForPublish({
      status: "draft",
      goalCount: 1,
      weekCount: 1,
      sessions: [
        {
          name: "Full Body",
          isRestDay: false,
          exercises: [
            { measurementType: "reps_weight", sets: 4, minReps: 6, maxReps: 8, restSeconds: 120 },
            { measurementType: "duration", targetDurationSeconds: 60 },
          ],
        },
      ],
    });
    expect(res.valid).toBe(true);
  });
});

describe("buildFieldDiff", () => {
  it("captures only changed fields with old/new values", () => {
    const diff = buildFieldDiff(
      { sets: 3, minReps: 8, notes: "old" },
      { sets: 4, minReps: 8, notes: "new" },
    );
    expect(diff).toEqual([
      { fieldName: "sets", oldValue: 3, newValue: 4 },
      { fieldName: "notes", oldValue: "old", newValue: "new" },
    ]);
  });
});
