export function downloadCsvFile(fileName: string, csvContent: string): void {
  const blob = new Blob(["\uFEFF" + csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/** Replace only the first CSV header row with localized headers while preserving data rows. */
export function localizeCsvHeaders(csvContent: string, localizedHeaders: string[]): string {
  const normalized = csvContent.startsWith("\uFEFF") ? csvContent.slice(1) : csvContent;
  const lineBreakIdx = normalized.search(/\r?\n/);
  const escapedHeader = localizedHeaders
    .map((h) => `"${h.replace(/"/g, '""')}"`)
    .join(",");
  if (lineBreakIdx === -1) return escapedHeader;
  const lineBreak = normalized.startsWith("\r\n", lineBreakIdx) ? "\r\n" : "\n";
  const body = normalized.slice(lineBreakIdx + lineBreak.length);
  return `${escapedHeader}${lineBreak}${body}`;
}
