import { describe, expect, it } from "vitest";
import { updateOrganizationCurrencySchema } from "@/features/organization/schemas";

describe("updateOrganizationCurrencySchema", () => {
  it("normalizes lowercase ISO-3 currency codes", () => {
    const parsed = updateOrganizationCurrencySchema.parse({ currencyCode: " egp " });
    expect(parsed.currencyCode).toBe("EGP");
  });

  it("rejects non-ISO-3 codes and extra fields", () => {
    expect(() => updateOrganizationCurrencySchema.parse({ currencyCode: "EG" })).toThrow();
    expect(() => updateOrganizationCurrencySchema.parse({ currencyCode: "EG1" })).toThrow();
    expect(() =>
      updateOrganizationCurrencySchema.parse({ currencyCode: "USD", extra: true }),
    ).toThrow();
  });
});
