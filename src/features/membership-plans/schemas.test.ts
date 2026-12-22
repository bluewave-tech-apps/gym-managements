import { describe, expect, it } from "vitest";
import { createBenefitTypeSchema, createPlanSchema } from "./schemas";

const BRANCH_ID = "11111111-1111-4111-8111-111111111111";

describe("membership plans schemas", () => {
  it("validates valid dynamic plans and custom benefit types", () => {
    expect(
      createBenefitTypeSchema.safeParse({
        code: "sauna_access",
        name: "Sauna Access",
        valueType: "boolean",
      }).success,
    ).toBe(true);

    expect(
      createPlanSchema.safeParse({
        planCode: "GOLD-1M",
        name: "Gold Monthly",
        basePrice: 1200,
        minAllowedPrice: 900,
        currencyCode: "EGP",
        durationValue: 1,
        durationUnit: "months",
        branchAvailabilityMode: "selected_branches",
        branches: [{ branchId: BRANCH_ID, canSell: true, canAccess: true }],
      }).success,
    ).toBe(true);
  });

  it("rejects minAllowedPrice > basePrice and selected_branches without branches", () => {
    expect(
      createPlanSchema.safeParse({
        planCode: "BAD-1",
        name: "Invalid Price",
        basePrice: 500,
        minAllowedPrice: 600,
        durationValue: 1,
        durationUnit: "months",
      }).success,
    ).toBe(false);

    expect(
      createPlanSchema.safeParse({
        planCode: "BAD-2",
        name: "Missing Branches",
        basePrice: 500,
        minAllowedPrice: 400,
        durationValue: 1,
        durationUnit: "months",
        branchAvailabilityMode: "selected_branches",
        branches: [],
      }).success,
    ).toBe(false);
  });
});
