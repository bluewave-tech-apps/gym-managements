// @vitest-environment node
import { describe, expect, it } from "vitest";
import { parseImportFile, sanitizeSpreadsheetCell } from "@/server/members/import-export";
import { decodeBase64File } from "@/server/supabase/storage";

describe("Export & Upload Security Controls", () => {
  it("neutralizes CSV/Excel formula injection triggers (CWE-1236)", () => {
    expect(sanitizeSpreadsheetCell("=CMD|' /C calc'!A0")).toBe("'=CMD|' /C calc'!A0");
    expect(sanitizeSpreadsheetCell("+1+2")).toBe("'+1+2");
    expect(sanitizeSpreadsheetCell("-100")).toBe("'-100");
    expect(sanitizeSpreadsheetCell("@SUM(A1:A2)")).toBe("'@SUM(A1:A2)");
    expect(sanitizeSpreadsheetCell("\tcmd")).toBe("'\tcmd");
    expect(sanitizeSpreadsheetCell("\rcmd")).toBe("'\rcmd");
    expect(sanitizeSpreadsheetCell("Normal Member Name")).toBe("Normal Member Name");
  });

  it("rejects oversized base64 payloads BEFORE decoding into memory", () => {
    const oversized = "A".repeat(20_000);
    expect(() => decodeBase64File(oversized, 1024)).toThrow(/maximum allowed size/i);
  });

  it("rejects non-ZIP files masquerading as .xlsx imports", async () => {
    const fakeXlsx = new TextEncoder().encode("not a real zip archive");
    await expect(parseImportFile("xlsx", fakeXlsx)).rejects.toThrow(/signature/i);
  });
});
