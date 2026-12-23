import { describe, expect, it } from "vitest";
import {
  calculateAvailableBalance,
  calculateNextResetGrant,
  canConsumeFromBalance,
  computeEntitlementPeriodEnd,
  isDateInHalfOpenRange,
} from "./entitlements";

describe("entitlements domain engine", () => {
  it("calculates available balance for limited vs unlimited", () => {
    expect(
      calculateAvailableBalance("limited", {
        grantedQuantity: 10,
        adjustedQuantity: 2,
        reservedQuantity: 3,
        consumedQuantity: 4,
      }),
    ).toBe(5);
    expect(
      calculateAvailableBalance("unlimited", {
        grantedQuantity: 0,
        adjustedQuantity: 0,
        reservedQuantity: 0,
        consumedQuantity: 0,
      }),
    ).toBeNull();
    expect(calculateAvailableBalance("boolean", null)).toBeNull();
  });

  it("handles carry-forward none, unlimited, and capped", () => {
    const prev = { grantedQuantity: 10, adjustedQuantity: 0, reservedQuantity: 0, consumedQuantity: 3 };
    expect(
      calculateNextResetGrant({
        baseQuantity: 10,
        previousBalance: prev,
        carryForwardPolicy: "none",
      }),
    ).toEqual({ carryForward: 0, totalGrant: 10 });

    expect(
      calculateNextResetGrant({
        baseQuantity: 10,
        previousBalance: prev,
        carryForwardPolicy: "allowed",
      }),
    ).toEqual({ carryForward: 7, totalGrant: 17 });

    expect(
      calculateNextResetGrant({
        baseQuantity: 10,
        previousBalance: prev,
        carryForwardPolicy: "allowed",
        carryForwardLimit: 3,
      }),
    ).toEqual({ carryForward: 3, totalGrant: 13 });
  });

  it("computes half-open period boundaries for calendar & subscription anchors", () => {
    expect(
      computeEntitlementPeriodEnd({
        periodStart: "2027-01-15",
        resetPolicy: "monthly",
        resetAnchor: "calendar",
        maxEndExclusive: "2027-06-01",
      }),
    ).toBe("2027-02-01");

    expect(
      computeEntitlementPeriodEnd({
        periodStart: "2027-01-31",
        resetPolicy: "monthly",
        resetAnchor: "subscription",
        maxEndExclusive: "2027-06-01",
      }),
    ).toBe("2027-02-28");

    expect(
      computeEntitlementPeriodEnd({
        periodStart: "2027-01-06", // Wednesday
        resetPolicy: "weekly",
        resetAnchor: "calendar",
        maxEndExclusive: "2027-06-01",
      }),
    ).toBe("2027-01-11"); // Next Monday

    expect(
      computeEntitlementPeriodEnd({
        periodStart: "2027-01-25",
        resetPolicy: "monthly",
        resetAnchor: "subscription",
        maxEndExclusive: "2027-02-10",
      }),
    ).toBe("2027-02-10");
  });

  it("enforces half-open interval checks and consumption guards", () => {
    expect(isDateInHalfOpenRange("2027-01-01", "2027-01-01", "2027-01-31")).toBe(true);
    expect(isDateInHalfOpenRange("2027-01-30", "2027-01-01", "2027-01-31")).toBe(true);
    expect(isDateInHalfOpenRange("2027-01-31", "2027-01-01", "2027-01-31")).toBe(false);

    expect(
      canConsumeFromBalance({
        limitType: "limited",
        entitlementStatus: "active",
        subscriptionStatus: "active",
        targetDate: "2027-01-10",
        validFrom: "2027-01-01",
        validUntilExclusive: "2027-01-31",
        quantity: 2,
        balance: { grantedQuantity: 5, adjustedQuantity: 0, reservedQuantity: 2, consumedQuantity: 2 },
      }).allowed,
    ).toBe(false);

    expect(
      canConsumeFromBalance({
        limitType: "limited",
        entitlementStatus: "frozen",
        subscriptionStatus: "frozen",
        targetDate: "2027-01-10",
        validFrom: "2027-01-01",
        validUntilExclusive: "2027-01-31",
        quantity: 1,
        balance: { grantedQuantity: 5, adjustedQuantity: 0, reservedQuantity: 0, consumedQuantity: 0 },
      }).allowed,
    ).toBe(false);
  });
});
