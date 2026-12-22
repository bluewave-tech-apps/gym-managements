import { describe, expect, it } from "vitest";
import {
  calculateEarlyResume,
  computeQueuedRenewalShift,
  evaluateFreezeRequest,
} from "./freeze";

describe("membership freeze engine", () => {
  it("allows valid freeze within snapshotted limits and extends end date", () => {
    const res = evaluateFreezeRequest({
      subscriptionStatus: "active",
      subscriptionEndDate: "2026-03-31",
      freezeStartDate: "2026-03-05",
      freezeEndDate: "2026-03-09",
      entitlement: { maxFreezeDays: 14, maxFreezeCount: 2 },
      existingFreezes: [],
    });
    expect(res.allowed).toBe(true);
    expect(res.requestedDays).toBe(5);
    expect(res.newSubscriptionEndDate).toBe("2026-04-05");
  });

  it("rejects out-of-entitlement, overlapping, and non-active freezes", () => {
    expect(
      evaluateFreezeRequest({
        subscriptionStatus: "expired",
        subscriptionEndDate: "2026-03-31",
        freezeStartDate: "2026-03-05",
        freezeEndDate: "2026-03-06",
        entitlement: { maxFreezeDays: 14, maxFreezeCount: 2 },
        existingFreezes: [],
      }).allowed,
    ).toBe(false);

    expect(
      evaluateFreezeRequest({
        subscriptionStatus: "active",
        subscriptionEndDate: "2026-03-31",
        freezeStartDate: "2026-03-10",
        freezeEndDate: "2026-03-20",
        entitlement: { maxFreezeDays: 14, maxFreezeCount: 2 },
        existingFreezes: [
          { startDate: "2026-03-01", endDate: "2026-03-05", plannedDays: 5, actualDays: 5, status: "completed" },
        ],
      }).allowed,
    ).toBe(false);

    expect(
      evaluateFreezeRequest({
        subscriptionStatus: "active",
        subscriptionEndDate: "2026-03-31",
        freezeStartDate: "2026-03-04",
        freezeEndDate: "2026-03-06",
        entitlement: { maxFreezeDays: 14, maxFreezeCount: 2 },
        existingFreezes: [
          { startDate: "2026-03-01", endDate: "2026-03-05", plannedDays: 5, actualDays: 5, status: "completed" },
        ],
      }).allowed,
    ).toBe(false);
  });

  it("adjusts end date on early resume and shifts overlapping queued renewal", () => {
    const resume = calculateEarlyResume({
      freezeStartDate: "2026-03-01",
      freezeEndDate: "2026-03-10",
      plannedDays: 10,
      subscriptionEndDate: "2026-04-10",
      resumeDate: "2026-03-05",
    });
    expect(resume.actualDays).toBe(4);
    expect(resume.unusedDays).toBe(6);
    expect(resume.adjustedSubscriptionEndDate).toBe("2026-04-04");

    const shifted = computeQueuedRenewalShift("2026-04-05", "2026-04-01", "2026-04-30");
    expect(shifted).toEqual({ newStartDate: "2026-04-06", newEndDate: "2026-05-05" });
  });
});
