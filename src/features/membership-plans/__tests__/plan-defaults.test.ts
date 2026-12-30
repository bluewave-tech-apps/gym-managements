import { describe, expect, it } from "vitest";
import { makeDefaultPlanValues } from "@/features/membership-plans/components/plan-builder-form";

const currencies = [
  { id: "c-aed", code: "AED", name: "UAE Dirham", symbol: "AED", decimalPlaces: 2 },
  { id: "c-egp", code: "EGP", name: "Egyptian Pound", symbol: "EGP", decimalPlaces: 2 },
  { id: "c-sar", code: "SAR", name: "Saudi Riyal", symbol: "SAR", decimalPlaces: 2 },
  { id: "c-usd", code: "USD", name: "US Dollar", symbol: "$", decimalPlaces: 2 },
];

describe("makeDefaultPlanValues", () => {
  it("selects the organization default currency instead of hardcoded EGP or first item", () => {
    const usdPlan = makeDefaultPlanValues(currencies, "Initial draft", "USD");
    expect(usdPlan.prices[0]?.currencyId).toBe("c-usd");

    const sarPlan = makeDefaultPlanValues(currencies, "Initial draft", "SAR");
    expect(sarPlan.prices[0]?.currencyId).toBe("c-sar");

    const egpPlan = makeDefaultPlanValues(currencies, "Initial draft", "EGP");
    expect(egpPlan.prices[0]?.currencyId).toBe("c-egp");
  });

  it("falls back to the first available currency when org currency is absent", () => {
    const fallback = makeDefaultPlanValues(currencies, "Initial draft", "XYZ");
    expect(fallback.prices[0]?.currencyId).toBe("c-aed");
  });
});
