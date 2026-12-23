import { describe, expect, it } from "vitest";
import { evaluateDiscount, type DiscountRule } from "../discounts";

const baseRule: DiscountRule = {
  id: "disc-1",
  code: "SAVE20",
  name: "Save 20%",
  discountType: "percentage",
  value: 20,
  currencyCode: null,
  minPurchaseAmount: "500.00",
  maxDiscountAmount: "250.00",
  validFrom: new Date("2026-01-01T00:00:00Z"),
  validUntil: new Date("2026-12-31T23:59:59Z"),
  maxTotalUses: 100,
  maxUsesPerMember: 2,
  usedCount: 5,
  appliesToAllPlans: false,
  allowedPlanIds: ["plan-1"],
  appliesToAllBranches: false,
  allowedBranchIds: ["br-1"],
  requiresOverridePermission: false,
  isActive: true,
};

describe("discount engine", () => {
  const now = new Date("2026-06-15T12:00:00Z");

  it("applies percentage discount capped at maxDiscountAmount", () => {
    const res = evaluateDiscount({
      rule: baseRule,
      baseAmount: "2000.00",
      currencyCode: "EGP",
      planId: "plan-1",
      branchId: "br-1",
      memberUsageCount: 0,
      now,
    });
    expect(res.eligible).toBe(true);
    expect(res.computedDiscount).toBe("250.00");
    expect(res.netAmount).toBe("1750.00");
  });

  it("clamps fixed discount so final payable never becomes negative", () => {
    const res = evaluateDiscount({
      rule: {
        ...baseRule,
        discountType: "fixed",
        value: "500.00",
        currencyCode: "EGP",
        minPurchaseAmount: "0.00",
        maxDiscountAmount: null,
      },
      baseAmount: "300.00",
      currencyCode: "EGP",
      planId: "plan-1",
      branchId: "br-1",
      memberUsageCount: 0,
      now,
    });
    expect(res.eligible).toBe(true);
    expect(res.computedDiscount).toBe("300.00");
    expect(res.netAmount).toBe("0.00");
  });

  it("rejects ineligible plan, branch, currency, minimum, expiry, and member usage cap", () => {
    expect(evaluateDiscount({ rule: baseRule, baseAmount: "1000", currencyCode: "EGP", planId: "plan-2", branchId: "br-1", memberUsageCount: 0, now }).eligible).toBe(false);
    expect(evaluateDiscount({ rule: baseRule, baseAmount: "1000", currencyCode: "EGP", planId: "plan-1", branchId: "br-2", memberUsageCount: 0, now }).eligible).toBe(false);
    expect(evaluateDiscount({ rule: baseRule, baseAmount: "400", currencyCode: "EGP", planId: "plan-1", branchId: "br-1", memberUsageCount: 0, now }).eligible).toBe(false);
    expect(evaluateDiscount({ rule: baseRule, baseAmount: "1000", currencyCode: "EGP", planId: "plan-1", branchId: "br-1", memberUsageCount: 2, now }).eligible).toBe(false);
    expect(evaluateDiscount({ rule: baseRule, baseAmount: "1000", currencyCode: "EGP", planId: "plan-1", branchId: "br-1", memberUsageCount: 0, now: new Date("2027-01-01T00:00:00Z") }).eligible).toBe(false);
    expect(evaluateDiscount({ rule: { ...baseRule, discountType: "fixed", currencyCode: "USD" }, baseAmount: "1000", currencyCode: "EGP", planId: "plan-1", branchId: "br-1", memberUsageCount: 0, now }).eligible).toBe(false);
  });
});
