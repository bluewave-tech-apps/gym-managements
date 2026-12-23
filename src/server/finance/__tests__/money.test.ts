import { describe, expect, it } from "vitest";
import {
  addMoney,
  assertCurrencyPrecisionSupported,
  buildCsvDocument,
  fromMinor,
  moneyEq,
  moneyGt,
  moneyGte,
  sanitizeExportCell,
  subMoney,
  sumMoney,
  toMinor,
} from "../money";

describe("finance money helpers", () => {
  it("performs exact decimal-safe minor-unit arithmetic without float drift", () => {
    expect(toMinor("0.10") + toMinor("0.20")).toBe(30);
    expect(addMoney("0.10", "0.20")).toBe("0.30");
    expect(subMoney("1000.00", "333.33")).toBe("666.67");
    expect(sumMoney(["19.99", "0.01", "80.00"])).toBe("100.00");
    expect(fromMinor(-250)).toBe("-2.50");
    expect(moneyEq("100.00", 100)).toBe(true);
    expect(moneyGt("100.01", "100.00")).toBe(true);
    expect(moneyGte("100.00", "100.00")).toBe(true);
  });

  it("rounds 3rd decimal cleanly and enforces V1 currency decimal precision", () => {
    expect(toMinor("10.125")).toBe(1013);
    expect(() => assertCurrencyPrecisionSupported("EGP", 2)).not.toThrow();
    expect(() => assertCurrencyPrecisionSupported("USD", 2)).not.toThrow();
    expect(() => assertCurrencyPrecisionSupported("KWD", 3)).toThrow(/3 decimal/);
  });

  it("neutralizes spreadsheet formula injection in CSV exports", () => {
    expect(sanitizeExportCell("=SUM(A1:A2)")).toBe("'=SUM(A1:A2)");
    expect(sanitizeExportCell("+cmd|' /C calc'!A0")).toBe("'+cmd|' /C calc'!A0");
    expect(sanitizeExportCell("-10+20")).toBe("'-10+20");
    expect(sanitizeExportCell("@IMPORT")).toBe("'@IMPORT");
    expect(sanitizeExportCell("Normal Text")).toBe("Normal Text");

    const csv = buildCsvDocument(["Name", "Formula"], [["Alice, Jr.", "=1+1"]]);
    expect(csv).toBe('Name,Formula\r\n"Alice, Jr.",\'=1+1');
  });
});
