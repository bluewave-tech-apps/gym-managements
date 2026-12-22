export interface PermissionContextLike {
  isPlatformAdmin: boolean;
  permissions: string[];
  screens: Array<{ code: string }>;
}

/** Pure helper functions (zero React/server imports; safe in browser & tests). */
export function evaluatePermission(
  ctx: PermissionContextLike | null | undefined,
  code: string,
): boolean {
  if (!ctx) return false;
  if (ctx.isPlatformAdmin) return true;
  return ctx.permissions.includes(code);
}

export function evaluateAnyPermission(
  ctx: PermissionContextLike | null | undefined,
  codes: string[],
): boolean {
  if (!ctx) return false;
  if (codes.length === 0) return true;
  if (ctx.isPlatformAdmin) return true;
  const set = new Set(ctx.permissions);
  return codes.some((c) => set.has(c));
}

export function evaluateAllPermissions(
  ctx: PermissionContextLike | null | undefined,
  codes: string[],
): boolean {
  if (!ctx) return false;
  if (codes.length === 0) return true;
  if (ctx.isPlatformAdmin) return true;
  const set = new Set(ctx.permissions);
  return codes.every((c) => set.has(c));
}

export function evaluateScreenAccess(
  ctx: PermissionContextLike | null | undefined,
  screenCode: string,
): boolean {
  if (!ctx) return false;
  if (ctx.isPlatformAdmin) return true;
  return ctx.screens.some((s) => s.code === screenCode);
}
