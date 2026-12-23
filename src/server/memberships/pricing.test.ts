import { describe, expect, it } from "vitest";
import { calculateSubscriptionPricing, fromMinorUnits, moneyEquals, toMinorUnits } from "./pricing";

describe("membership pricing", () => {
  it("converts minor units without float drift", () => {
    expect(toMinorUnits("100.10")).toBe(10010);
    expect(toMinorUnits(19.99)).toBe(1999);
    expect(fromMinorUnits(10010)).toBe("100.10");
    expect(moneyEquals("100.00", 100)).toBe(true);
    expect(moneyEquals("100.01", "100.00")).toBe(false);
  });

  it("computes discount, tax, and final price accurately", () => {
    const res = calculateSubscriptionPricing({
      basePrice: "1000.00",
      minAllowedPrice: "800.00",
      discountAmount: "100.00",
      taxRatePercent: 14,
      maxAutoDiscountPercent: 10,
    });
    expect(res.originalPrice).toBe("1000.00");
    expect(res.discountAmount).toBe("100.00");
    expect(res.taxableSubtotal).toBe("900.00");
    expect(res.taxAmount).toBe("126.00");
    expect(res.finalPrice).toBe("1026.00");
    expect(res.discountPercent).toBe(10);
    expect(res.belowMinAllowed).toBe(false);
    expect(res.requiresDiscountApproval).toBe(false);
  });

  it("flags discounts below minAllowedPrice or above auto-approval threshold", () => {
    const res = calculateSubscriptionPricing({
      basePrice: 1000,
      minAllowedPrice: 850,
      discountAmount: 200,
      taxRatePercent: 0,
      maxAutoDiscountPercent: 10,
    });
    expect(res.discountPercent).toBe(20);
    expect(res.belowMinAllowed).toBe(true);
    expect(res.requiresDiscountApproval).toBe(true);
  });

  it("extracts tax accurately when taxInclusive is true", () => {
    const res = calculateSubscriptionPricing({
      basePrice: "1140.00",
      minAllowedPrice: "900.00",
      discountAmount: "0.00",
      taxRatePercent: 14,
      taxInclusive: true,
    });
    expect(res.taxInclusive).toBe(true);
    expect(res.taxAmount).toBe("140.00");
    expect(res.finalPrice).toBe("1140.00");
  });

  it("rejects negative or out-of-bounds pricing inputs", () => {
    expect(() =>
      calculateSubscriptionPricing({ basePrice: 100, minAllowedPrice: 120 }),
    ).toThrow();
    expect(() =>
      calculateSubscriptionPricing({ basePrice: 100, minAllowedPrice: 0, discountAmount: 150 }),
    ).toThrow();
  });
});
