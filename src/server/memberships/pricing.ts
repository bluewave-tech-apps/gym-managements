/**
 * Pure decimal-safe pricing, tax, and discount threshold calculator.
 * Uses integer minor units (piasters/cents = amount * 100) to eliminate IEEE-754 float drift.
 */

export interface PricingInput {
  basePrice: number | string;
  minAllowedPrice: number | string;
  discountAmount?: number | string;
  taxRatePercent?: number | string;
  taxInclusive?: boolean;
  maxAutoDiscountPercent?: number | string;
}

export interface PricingResult {
  originalPrice: string;
  discountAmount: string;
  taxableSubtotal: string;
  netExclTax: string;
  taxAmount: string;
  taxRatePercent: number;
  finalPrice: string;
  taxInclusive: boolean;
  discountPercent: number;
  belowMinAllowed: boolean;
  requiresDiscountApproval: boolean;
}

/** Convert a decimal money value (number or string) strictly to integer minor units (2 decimal places). */
export function toMinorUnits(value: number | string): number {
  const num = typeof value === "string" ? Number(value.trim()) : value;
  if (!Number.isFinite(num)) {
    throw new Error(`Invalid monetary value: "${value}"`);
  }
  return Math.round(num * 100);
}

/** Format integer minor units into fixed `"0.00"` decimal string for NUMERIC(12,2). */
export function fromMinorUnits(minor: number): string {
  const sign = minor < 0 ? "-" : "";
  const abs = Math.abs(Math.round(minor));
  const major = Math.floor(abs / 100);
  const cents = String(abs % 100).padStart(2, "0");
  return `${sign}${major}.${cents}`;
}

/** Strictly compare two monetary values in minor units. */
export function moneyEquals(a: number | string, b: number | string): boolean {
  return toMinorUnits(a) === toMinorUnits(b);
}

/** Compute the net (pre-tax) amount deterministically in minor units. */
export function computeNetExclTax(
  originalPrice: number | string,
  discountAmount: number | string,
  taxAmount: number | string,
  taxInclusive: boolean,
): string {
  const taxableMinor = toMinorUnits(originalPrice) - toMinorUnits(discountAmount);
  const netMinor = taxInclusive ? taxableMinor - toMinorUnits(taxAmount) : taxableMinor;
  return fromMinorUnits(netMinor);
}

/** Calculate subscription pricing deterministically using minor units. */
export function calculateSubscriptionPricing(input: PricingInput): PricingResult {
  const originalMinor = toMinorUnits(input.basePrice);
  const minAllowedMinor = toMinorUnits(input.minAllowedPrice);
  const discountMinor = toMinorUnits(input.discountAmount ?? 0);
  const taxRate = Number(input.taxRatePercent ?? 0);
  const maxAutoDiscountPct = Number(input.maxAutoDiscountPercent ?? 10);

  if (originalMinor < 0) throw new Error("basePrice cannot be negative");
  if (minAllowedMinor < 0 || minAllowedMinor > originalMinor) {
    throw new Error("minAllowedPrice must be between 0 and basePrice");
  }
  if (discountMinor < 0 || discountMinor > originalMinor) {
    throw new Error("discountAmount must be between 0 and basePrice");
  }
  if (!Number.isFinite(taxRate) || taxRate < 0 || taxRate > 100) {
    throw new Error("taxRatePercent must be between 0 and 100");
  }

  const taxableSubtotalMinor = originalMinor - discountMinor;
  const taxInclusive = Boolean(input.taxInclusive);
  let taxMinor: number;
  let finalMinor: number;
  if (taxInclusive && taxRate > 0) {
    const netExclTaxMinor = Math.round((taxableSubtotalMinor * 100) / (100 + taxRate));
    taxMinor = taxableSubtotalMinor - netExclTaxMinor;
    finalMinor = taxableSubtotalMinor;
  } else {
    taxMinor = Math.round((taxableSubtotalMinor * taxRate) / 100);
    finalMinor = taxableSubtotalMinor + taxMinor;
  }

  const netExclTaxMinor = taxInclusive ? taxableSubtotalMinor - taxMinor : taxableSubtotalMinor;

  const discountPercent =
    originalMinor === 0 ? 0 : Math.round((discountMinor / originalMinor) * 10000) / 100;

  return {
    originalPrice: fromMinorUnits(originalMinor),
    discountAmount: fromMinorUnits(discountMinor),
    taxableSubtotal: fromMinorUnits(taxableSubtotalMinor),
    netExclTax: fromMinorUnits(netExclTaxMinor),
    taxAmount: fromMinorUnits(taxMinor),
    taxRatePercent: taxRate,
    finalPrice: fromMinorUnits(finalMinor),
    taxInclusive,
    discountPercent,
    belowMinAllowed: taxableSubtotalMinor < minAllowedMinor,
    requiresDiscountApproval: discountPercent > maxAutoDiscountPct,
  };
}
