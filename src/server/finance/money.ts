/**
 * Decimal-safe monetary helpers using integer minor units (cents/piasters = amount * 100).
 * Never uses IEEE-754 floating-point addition/subtraction for financial balances.
 */

export const SUPPORTED_MINOR_UNIT_DECIMALS = 2;

export function toMinor(value: number | string): number {
  const raw = typeof value === "string" ? value.trim() : String(value);
  if (!/^-?\d+(?:\.\d+)?$/.test(raw)) {
    throw new Error(`Invalid monetary amount: "${value}"`);
  }
  const negative = raw.startsWith("-");
  const unsigned = negative ? raw.slice(1) : raw;
  const [intPart = "0", fracPart = ""] = unsigned.split(".");
  if (fracPart.length > 2) {
    // Round half-up cleanly on the 3rd decimal digit without float drift
    const num = Number(unsigned);
    if (!Number.isFinite(num)) throw new Error(`Invalid monetary amount: "${value}"`);
    const rounded = Math.round(num * 100);
    return negative ? -rounded : rounded;
  }
  const minor = Number(intPart) * 100 + Number(fracPart.padEnd(2, "0"));
  if (!Number.isSafeInteger(minor)) {
    throw new Error(`Monetary amount exceeds safe precision: "${value}"`);
  }
  return negative ? -minor : minor;
}

export function fromMinor(minor: number): string {
  if (!Number.isFinite(minor)) throw new Error(`Invalid minor-unit value: ${minor}`);
  const rounded = Math.round(minor);
  const sign = rounded < 0 ? "-" : "";
  const abs = Math.abs(rounded);
  const major = Math.floor(abs / 100);
  const cents = String(abs % 100).padStart(2, "0");
  return `${sign}${major}.${cents}`;
}

export function addMoney(a: number | string, b: number | string): string {
  return fromMinor(toMinor(a) + toMinor(b));
}

export function subMoney(a: number | string, b: number | string): string {
  return fromMinor(toMinor(a) - toMinor(b));
}

export function sumMoney(values: Array<number | string>): string {
  return fromMinor(values.reduce<number>((acc, v) => acc + toMinor(v), 0));
}

export function moneyGt(a: number | string, b: number | string): boolean {
  return toMinor(a) > toMinor(b);
}

export function moneyGte(a: number | string, b: number | string): boolean {
  return toMinor(a) >= toMinor(b);
}

export function moneyEq(a: number | string, b: number | string): boolean {
  return toMinor(a) === toMinor(b);
}

export function assertCurrencyPrecisionSupported(currencyCode: string, decimalPlaces: number): void {
  if (decimalPlaces > SUPPORTED_MINOR_UNIT_DECIMALS) {
    throw new Error(
      `Currency ${currencyCode} requires ${decimalPlaces} decimal places, which exceeds V1 NUMERIC(12,2) ledger precision.`,
    );
  }
}

export function formatMoney(amount: number | string, currencyCode: string, locale: "en" | "ar" = "en"): string {
  const numeric = Number(fromMinor(toMinor(amount)));
  try {
    return new Intl.NumberFormat(locale === "ar" ? "ar-EG" : "en-US", {
      style: "currency",
      currency: currencyCode,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(numeric);
  } catch {
    return `${fromMinor(toMinor(amount))} ${currencyCode}`;
  }
}

/**
 * Neutralizes spreadsheet formula injection (CWE-1236) before CSV/Excel export.
 */
export function sanitizeExportCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  const str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

export function buildCsvDocument(headers: string[], rows: Array<Array<unknown>>): string {
  const escapeCsv = (val: unknown): string => {
    const safe = sanitizeExportCell(val);
    if (/[",\r\n]/.test(safe)) {
      return `"${safe.replaceAll('"', '""')}"`;
    }
    return safe;
  };
  return [headers.map(escapeCsv).join(","), ...rows.map((r) => r.map(escapeCsv).join(","))].join("\r\n");
}
