import { describe, expect, it, vi } from "vitest";
import {
  assertCurrencyChangeAllowed,
  assertSupportedCurrency,
  validateCurrencyRecord,
} from "@/server/finance/currency";

describe("currency validation helpers", () => {
  it("accepts active currencies with <= 2 decimal places", () => {
    expect(
      validateCurrencyRecord("EGP", {
        code: "EGP",
        name: "Egyptian Pound",
        symbol: "EGP",
        decimal_places: 2,
        is_active: true,
      }),
    ).toEqual({
      code: "EGP",
      name: "Egyptian Pound",
      symbol: "EGP",
      decimalPlaces: 2,
    });
  });

  it("rejects inactive or missing currencies", () => {
    expect(() => validateCurrencyRecord("ZZZ", null)).toThrow(/Unsupported or inactive/i);
    expect(() =>
      validateCurrencyRecord("EUR", {
        code: "EUR",
        name: "Euro",
        symbol: "€",
        decimal_places: 2,
        is_active: false,
      }),
    ).toThrow(/Unsupported or inactive/i);
  });

  it("rejects V1-unsupported 3-decimal currencies", () => {
    expect(() =>
      validateCurrencyRecord("KWD", {
        code: "KWD",
        name: "Kuwaiti Dinar",
        symbol: "KWD",
        decimal_places: 3,
        is_active: true,
      }),
    ).toThrow(/3 decimals/i);
  });

  it("normalizes lowercase ISO input before lookup in assertSupportedCurrency", async () => {
    const findUnique = vi.fn().mockResolvedValue({
      code: "SAR",
      name: "Saudi Riyal",
      symbol: "SAR",
      decimal_places: 2,
      is_active: true,
    });
    const res = await assertSupportedCurrency({ currencies: { findUnique } }, " sar ");
    expect(findUnique).toHaveBeenCalledWith({
      where: { code: "SAR" },
      select: { code: true, name: true, symbol: true, decimal_places: true, is_active: true },
    });
    expect(res.code).toBe("SAR");
  });

  it("rejects malformed ISO codes without querying DB", async () => {
    const findUnique = vi.fn();
    await expect(assertSupportedCurrency({ currencies: { findUnique } }, "US1")).rejects.toThrow(
      /Invalid ISO currency code/i,
    );
    expect(findUnique).not.toHaveBeenCalled();
  });
});

describe("assertCurrencyChangeAllowed", () => {
  it("allows no-op save even when shifts are open", () => {
    expect(() =>
      assertCurrencyChangeAllowed({
        currentCurrencyCode: "EGP",
        nextCurrencyCode: "EGP",
        openShiftsCount: 2,
      }),
    ).not.toThrow();
  });

  it("allows changing currency when zero shifts are open", () => {
    expect(() =>
      assertCurrencyChangeAllowed({
        currentCurrencyCode: "USD",
        nextCurrencyCode: "EGP",
        openShiftsCount: 0,
      }),
    ).not.toThrow();
  });

  it("blocks changing currency while cash shifts are open", () => {
    expect(() =>
      assertCurrencyChangeAllowed({
        currentCurrencyCode: "USD",
        nextCurrencyCode: "EGP",
        openShiftsCount: 1,
      }),
    ).toThrow(/1 cash shift is open/i);
    expect(() =>
      assertCurrencyChangeAllowed({
        currentCurrencyCode: "USD",
        nextCurrencyCode: "SAR",
        openShiftsCount: 3,
      }),
    ).toThrow(/3 cash shifts are open/i);
  });
});
