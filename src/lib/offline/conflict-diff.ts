/**
 * Pure 3-way field-level conflict detector for editable entity profiles (e.g., members).
 *
 * Strategy:
 * - Compare each field present in `localPatch` against `baseSnapshot` and `serverCurrent`.
 * - If server value equals base value -> safe to apply local value.
 * - If local value equals server value -> already converged (no-op).
 * - If server changed since base AND differs from local -> conflict on that field.
 *
 * Never silently overwrites server edits!
 */
export interface ThreeWayMergeResult {
  mergedPatch: Record<string, unknown>;
  conflictingFields: Array<{
    field: string;
    baseValue: unknown;
    localValue: unknown;
    serverValue: unknown;
  }>;
  hasConflicts: boolean;
}

function valuesEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if ((a === null || a === undefined || a === "") && (b === null || b === undefined || b === "")) {
    return true;
  }
  return JSON.stringify(a) === JSON.stringify(b);
}

export function computeThreeWayFieldDiff(params: {
  baseSnapshot: Record<string, unknown> | null | undefined;
  localPatch: Record<string, unknown>;
  serverCurrent: Record<string, unknown>;
  allowedFields: readonly string[];
}): ThreeWayMergeResult {
  const base = params.baseSnapshot ?? {};
  const allowed = new Set(params.allowedFields);
  const mergedPatch: Record<string, unknown> = {};
  const conflictingFields: ThreeWayMergeResult["conflictingFields"] = [];

  for (const [field, localValue] of Object.entries(params.localPatch)) {
    if (!allowed.has(field)) continue;
    const serverValue = params.serverCurrent[field];
    const baseValue = base[field];

    // Already matches server state
    if (valuesEqual(localValue, serverValue)) continue;

    // Server hasn't diverged from the snapshot the client edited
    if (params.baseSnapshot && valuesEqual(baseValue, serverValue)) {
      mergedPatch[field] = localValue;
      continue;
    }

    // Without a base snapshot, any difference against non-empty server state needs review
    if (!params.baseSnapshot && (serverValue === null || serverValue === undefined || serverValue === "")) {
      mergedPatch[field] = localValue;
      continue;
    }

    conflictingFields.push({ field, baseValue, localValue, serverValue });
  }

  return {
    mergedPatch,
    conflictingFields,
    hasConflicts: conflictingFields.length > 0,
  };
}
