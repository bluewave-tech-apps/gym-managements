import ExcelJS from "exceljs";
import Papa from "papaparse";
import { AppError, ErrorCodes } from "@/lib/errors";

export const MAX_IMPORT_ROWS = 2000;

export const IMPORTABLE_FIELDS = [
  "firstName",
  "middleName",
  "lastName",
  "primaryPhone",
  "alternativePhone",
  "email",
  "nationalId",
  "dateOfBirth",
  "gender",
  "address",
  "emergencyContactName",
  "emergencyContactPhone",
  "registrationBranchCode",
  "notes",
] as const;

export type ImportableField = (typeof IMPORTABLE_FIELDS)[number];

/**
 * Prevents CSV / Excel formula injection (CWE-1236) by prefixing cells
 * beginning with formula trigger characters with a single quote.
 */
export function sanitizeSpreadsheetCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  const str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

export interface ParsedTabularData {
  headers: string[];
  rows: Array<Record<string, string>>;
}

export async function parseImportFile(
  format: "csv" | "xlsx",
  bytes: Uint8Array,
): Promise<ParsedTabularData> {
  if (format === "csv") {
    const text = Buffer.from(bytes).toString("utf8").replace(/^\uFEFF/, "");
    const parsed = Papa.parse<Record<string, string>>(text, {
      header: true,
      skipEmptyLines: true,
      transformHeader: (h) => h.trim(),
    });
    if (parsed.errors.length > 0 && parsed.data.length === 0) {
      throw new AppError(
        ErrorCodes.VALIDATION,
        `CSV parsing failed: ${parsed.errors[0]?.message ?? "Unknown error"}`,
      );
    }
    const headers = parsed.meta.fields ?? [];
    const rows = parsed.data.slice(0, MAX_IMPORT_ROWS).map((row) => {
      const normalized: Record<string, string> = {};
      for (const h of headers) {
        normalized[h] = String(row[h] ?? "").trim();
      }
      return normalized;
    });
    return { headers, rows };
  }

  // Validate ZIP magic bytes & guard against oversized/zip-bomb XLSX archives
  if (bytes.byteLength < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b || bytes[2] !== 0x03 || bytes[3] !== 0x04) {
    throw new AppError(ErrorCodes.VALIDATION, "Invalid Excel (.xlsx) file signature.");
  }
  if (bytes.byteLength > 15 * 1024 * 1024) {
    throw new AppError(ErrorCodes.VALIDATION, "Excel import file exceeds the 15 MB limit.");
  }

  const workbook = new ExcelJS.Workbook();
  const ab = bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  ) as ArrayBuffer;
  await workbook.xlsx.load(ab);
  if (workbook.worksheets.length > 10) {
    throw new AppError(ErrorCodes.VALIDATION, "Excel workbook contains too many sheets (max 10).");
  }
  const sheet = workbook.worksheets[0];
  if (!sheet) {
    throw new AppError(
      ErrorCodes.VALIDATION,
      "The Excel workbook does not contain any sheets.",
    );
  }
  if (sheet.columnCount > 100) {
    throw new AppError(ErrorCodes.VALIDATION, "Excel worksheet exceeds maximum column limit (100).");
  }

  const headers: string[] = [];
  const headerRow = sheet.getRow(1);
  headerRow.eachCell({ includeEmpty: false }, (cell, colIdx) => {
    headers[colIdx - 1] = String(cell.value ?? "").trim();
  });

  const rows: Array<Record<string, string>> = [];
  const maxRow = Math.min(sheet.rowCount, MAX_IMPORT_ROWS + 1);
  for (let r = 2; r <= maxRow; r++) {
    const excelRow = sheet.getRow(r);
    const record: Record<string, string> = {};
    let hasAnyValue = false;
    headers.forEach((h, idx) => {
      if (!h) return;
      const cellVal = excelRow.getCell(idx + 1).value;
      const str =
        cellVal === null || cellVal === undefined
          ? ""
          : cellVal instanceof Date
            ? cellVal.toISOString().slice(0, 10)
            : typeof cellVal === "object" && "text" in cellVal
              ? String(cellVal.text ?? "")
              : String(cellVal);
      const trimmed = str.trim();
      record[h] = trimmed;
      if (trimmed) hasAnyValue = true;
    });
    if (hasAnyValue) rows.push(record);
  }

  return { headers: headers.filter(Boolean), rows };
}

export function generateCsvExport(
  headers: Array<{ key: string; label: string }>,
  rows: Array<Record<string, unknown>>,
): string {
  const data = rows.map((row) =>
    headers.map((h) => sanitizeSpreadsheetCell(row[h.key])),
  );
  return Papa.unparse({
    fields: headers.map((h) => sanitizeSpreadsheetCell(h.label)),
    data,
  });
}

export async function generateXlsxExportBase64(
  sheetName: string,
  headers: Array<{ key: string; label: string }>,
  rows: Array<Record<string, unknown>>,
): Promise<string> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(sheetName.slice(0, 31));
  sheet.columns = headers.map((h) => ({
    header: sanitizeSpreadsheetCell(h.label),
    key: h.key,
    width: 22,
  }));
  sheet.getRow(1).font = { bold: true };
  for (const row of rows) {
    const sanitized: Record<string, string> = {};
    for (const h of headers) {
      sanitized[h.key] = sanitizeSpreadsheetCell(row[h.key]);
    }
    sheet.addRow(sanitized);
  }
  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer).toString("base64");
}
