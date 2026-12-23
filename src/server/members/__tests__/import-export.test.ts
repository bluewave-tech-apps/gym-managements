import { describe, expect, it } from "vitest";
import {
  generateCsvExport,
  generateXlsxExportBase64,
  parseImportFile,
  sanitizeSpreadsheetCell,
} from "../import-export";

describe("CSV / Excel import-export", () => {
  it("escapes formula injection payloads", () => {
    expect(sanitizeSpreadsheetCell("=SUM(A1:A2)")).toBe("'=SUM(A1:A2)");
    expect(sanitizeSpreadsheetCell("+1234")).toBe("'+1234");
    expect(sanitizeSpreadsheetCell("@cmd")).toBe("'@cmd");
    expect(sanitizeSpreadsheetCell("Normal Name")).toBe("Normal Name");
  });

  it("parses CSV buffers cleanly", async () => {
    const csv = "firstName,lastName,primaryPhone\nAli,Hassan,+201001234567\n";
    const parsed = await parseImportFile("csv", Buffer.from(csv, "utf8"));
    expect(parsed.headers).toEqual(["firstName", "lastName", "primaryPhone"]);
    expect(parsed.rows).toHaveLength(1);
    expect(parsed.rows[0]?.firstName).toBe("Ali");
  });

  it("generates sanitized CSV export", () => {
    const out = generateCsvExport(
      [{ key: "name", label: "Name" }],
      [{ name: "=HYPERLINK(\"http://evil\")" }],
    );
    expect(out).toContain("'=HYPERLINK");
  });

  it("round-trips Excel XLSX export and import", async () => {
    const b64 = await generateXlsxExportBase64(
      "Members",
      [
        { key: "firstName", label: "firstName" },
        { key: "lastName", label: "lastName" },
        { key: "primaryPhone", label: "primaryPhone" },
      ],
      [{ firstName: "Sara", lastName: "Omar", primaryPhone: "+201009999999" }],
    );
    const parsed = await parseImportFile("xlsx", Buffer.from(b64, "base64"));
    expect(parsed.rows).toHaveLength(1);
    expect(parsed.rows[0]?.firstName).toBe("Sara");
  });
});
