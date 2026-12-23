export function formatSeriesCode(seq: number, prefix = "SCH"): string {
  const cleanPrefix = prefix.replace(/[^A-Z0-9]/gi, "").toUpperCase() || "SCH";
  return `${cleanPrefix}-${String(Math.max(1, Math.trunc(seq))).padStart(6, "0")}`;
}

export function buildShortRandomSeriesCode(prefix = "SCH"): string {
  const ts = Date.now().toString(36).toUpperCase().slice(-5);
  const rand = Math.random().toString(36).toUpperCase().slice(2, 5);
  return `${prefix}-${ts}${rand}`;
}
