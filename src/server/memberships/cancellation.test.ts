import { describe, expect, it } from "vitest";
import {
  canTransitionCancellationStatus,
  suggestRefundAmount,
  validateRefundAmountWithinCap,
} from "./cancellation";

describe("cancellation & refund policy engine", () => {
  it("enforces controlled cancellation state transitions", () => {
    expect(canTransitionCancellationStatus("requested", "under_review")).toBe(true);
    expect(canTransitionCancellationStatus("requested", "completed")).toBe(false);
    expect(canTransitionCancellationStatus("approved", "refund_pending")).toBe(true);
    expect(canTransitionCancellationStatus("refund_pending", "cancellation_pending")).toBe(true);
    expect(canTransitionCancellationStatus("cancellation_pending", "completed")).toBe(true);
    expect(canTransitionCancellationStatus("rejected", "approved")).toBe(false);
  });

  it("handles configured refund policy modes without exceeding refundable cap", () => {
    expect(
      suggestRefundAmount({
        policyMode: "manual_override",
        refundableRemaining: "1000.00",
        startDate: "2027-01-01",
        endDate: "2027-01-30",
        effectiveDate: "2027-01-16",
      }),
    ).toEqual({ refundRequired: false, suggestedAmount: null });

    expect(
      suggestRefundAmount({
        policyMode: "full",
        refundableRemaining: "1000.00",
        startDate: "2027-01-01",
        endDate: "2027-01-30",
        effectiveDate: "2027-01-16",
      }),
    ).toEqual({ refundRequired: true, suggestedAmount: "1000.00" });

    expect(
      suggestRefundAmount({
        policyMode: "prorated_by_days",
        refundableRemaining: "300.00",
        startDate: "2027-01-01",
        endDate: "2027-01-30",
        effectiveDate: "2027-01-16", // 15 remaining days of 30
      }),
    ).toEqual({ refundRequired: true, suggestedAmount: "150.00" });

    expect(validateRefundAmountWithinCap("1000.01", "1000.00").valid).toBe(false);
    expect(validateRefundAmountWithinCap("250.00", "1000.00").valid).toBe(true);
  });
});
