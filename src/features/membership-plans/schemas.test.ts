import { describe, expect, it } from "vitest";
import {
  createPlanSchema,
  freezePolicyInputSchema,
  planEntitlementInputSchema,
  planPriceInputSchema,
} from "./schemas";

const VALID_UUID = "11111111-1111-4111-8111-111111111111";

describe("membership plans builder schemas", () => {
  it("accepts a valid draft plan payload with price, entitlement, and front_desk channel", () => {
    const parsed = createPlanSchema.safeParse({
      planCode: "GOLD-1M",
      planType: "standard",
      name: "Gold Monthly",
      durationValue: 1,
      durationUnit: "months",
      prices: [
        {
          currencyId: VALID_UUID,
          amount: 1000,
          minAllowedPrice: 800,
          defaultDiscountAmount: 0,
          taxRatePercent: 14,
          taxInclusive: false,
          isActive: true,
        },
      ],
      entitlements: [
        {
          benefitTypeId: VALID_UUID,
          limitType: "limited",
          isUnlimited: false,
          quantity: 8,
        },
      ],
      salesChannels: [{ channelCode: "front_desk", isEnabled: true }],
    });
    expect(parsed.success).toBe(true);
  });

  it("rejects minAllowedPrice exceeding amount", () => {
    const parsed = planPriceInputSchema.safeParse({
      currencyId: VALID_UUID,
      amount: 500,
      minAllowedPrice: 600,
    });
    expect(parsed.success).toBe(false);
  });

  it("enforces quantity consistency for limited vs unlimited entitlements", () => {
    expect(
      planEntitlementInputSchema.safeParse({
        benefitTypeId: VALID_UUID,
        limitType: "unlimited",
        isUnlimited: true,
        quantity: 5,
      }).success,
    ).toBe(false);

    expect(
      planEntitlementInputSchema.safeParse({
        benefitTypeId: VALID_UUID,
        limitType: "limited",
        isUnlimited: false,
        quantity: null,
      }).success,
    ).toBe(false);
  });

  it("validates freeze policy duration bounds when enabled", () => {
    expect(
      freezePolicyInputSchema.safeParse({
        isEnabled: true,
        maxFreezeCount: 2,
        maxFreezeDays: 20,
        minFreezeDays: 10,
        maxSingleFreezeDays: 25,
      }).success,
    ).toBe(false);

    expect(
      freezePolicyInputSchema.safeParse({
        isEnabled: true,
        maxFreezeCount: 2,
        maxFreezeDays: 30,
        minFreezeDays: 5,
        maxSingleFreezeDays: 15,
      }).success,
    ).toBe(true);
  });
});
