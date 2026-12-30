import { AppError } from "@/lib/errors";
import { SUPPORTED_MINOR_UNIT_DECIMALS } from "@/server/finance/money";

export interface CurrencyLookupClient {
  currencies: {
    findUnique(args: {
      where: { code: string };
      select: { code: true; name: true; symbol: true; decimal_places: true; is_active: true };
    }): Promise<{
      code: string;
      name: string;
      symbol: string;
      decimal_places: number;
      is_active: boolean;
    } | null>;
  };
}

export interface SupportedCurrencyRecord {
  code: string;
  name: string;
  symbol: string;
  decimalPlaces: number;
}

/**
 * Pure validation helper checking ISO-3 format, active flag, and V1 minor-unit precision.
 */
export function validateCurrencyRecord(
  normalizedCode: string,
  record: { code: string; name: string; symbol: string; decimal_places: number; is_active: boolean } | null,
): SupportedCurrencyRecord {
  if (!record || !record.is_active) {
    throw AppError.validation(`Unsupported or inactive currency: ${normalizedCode}.`);
  }
  if (record.decimal_places > SUPPORTED_MINOR_UNIT_DECIMALS) {
    throw AppError.validation(
      `Currency ${record.code} (${record.decimal_places} decimals) is not yet enabled in V1.`,
    );
  }
  return {
    code: record.code,
    name: record.name,
    symbol: record.symbol,
    decimalPlaces: record.decimal_places,
  };
}

/**
 * Normalize and verify that a currency code exists, is active, and supports V1 NUMERIC(12,2) precision.
 */
export async function assertSupportedCurrency(
  client: CurrencyLookupClient,
  rawCurrencyCode: string,
): Promise<SupportedCurrencyRecord> {
  const normalized = rawCurrencyCode.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(normalized)) {
    throw AppError.validation(`Invalid ISO currency code: ${rawCurrencyCode}.`);
  }
  const record = await client.currencies.findUnique({
    where: { code: normalized },
    select: { code: true, name: true, symbol: true, decimal_places: true, is_active: true },
  });
  return validateCurrencyRecord(normalized, record);
}

/**
 * Pure guard enforcing that an organization cannot change its default currency while any cash shift is open.
 */
export function assertCurrencyChangeAllowed(params: {
  currentCurrencyCode: string;
  nextCurrencyCode: string;
  openShiftsCount: number;
}): void {
  if (params.currentCurrencyCode === params.nextCurrencyCode) return;
  if (params.openShiftsCount > 0) {
    const noun = params.openShiftsCount === 1 ? "shift is" : "shifts are";
    throw AppError.conflict(
      `Cannot change organization currency while ${params.openShiftsCount} cash ${noun} open. Close all open shifts first.`,
    );
  }
}
