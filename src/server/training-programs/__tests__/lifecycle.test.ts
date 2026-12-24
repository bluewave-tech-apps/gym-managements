// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  validateCancelTransition,
  validateCompleteTransition,
  validateExtension,
  validatePauseTransition,
  validateResumeTransition,
} from "../lifecycle";

describe("program lifecycle state machine", () => {
  it("blocks invalid pause transitions", () => {
    expect(validatePauseTransition("active")).toBeNull();
    expect(validatePauseTransition("scheduled")).toBeNull();
    expect(validatePauseTransition("paused")).not.toBeNull();
    expect(validatePauseTransition("completed")).not.toBeNull();
    expect(validatePauseTransition("cancelled")).not.toBeNull();
  });

  it("blocks invalid resume transitions", () => {
    expect(validateResumeTransition("paused")).toBeNull();
    expect(validateResumeTransition("active")).not.toBeNull();
    expect(validateResumeTransition("completed")).not.toBeNull();
    expect(validateResumeTransition("cancelled")).not.toBeNull();
  });

  it("enforces extension date strictly after current end date and max days cap", () => {
    expect(
      validateExtension({
        currentStatus: "active",
        currentPlannedEndDate: "2026-03-30",
        newPlannedEndDate: "2026-04-09",
        maxExtensionDays: 30,
      }),
    ).toEqual({ error: null, extensionDays: 10 });

    expect(
      validateExtension({
        currentStatus: "active",
        currentPlannedEndDate: "2026-03-30",
        newPlannedEndDate: "2026-03-30",
        maxExtensionDays: 30,
      }).error,
    ).not.toBeNull();

    expect(
      validateExtension({
        currentStatus: "cancelled",
        currentPlannedEndDate: "2026-03-30",
        newPlannedEndDate: "2026-04-10",
        maxExtensionDays: 30,
      }).error,
    ).not.toBeNull();

    expect(
      validateExtension({
        currentStatus: "active",
        currentPlannedEndDate: "2026-03-30",
        newPlannedEndDate: "2026-06-30",
        maxExtensionDays: 30,
      }).error,
    ).not.toBeNull();
  });

  it("validates complete and cancel transitions", () => {
    expect(validateCompleteTransition("active")).toBeNull();
    expect(validateCompleteTransition("cancelled")).not.toBeNull();
    expect(validateCancelTransition("paused")).toBeNull();
    expect(validateCancelTransition("completed")).not.toBeNull();
  });
});
