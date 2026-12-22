import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { authorizationQueryOptions } from "@/features/auth/queries";
import {
  evaluateAllPermissions,
  evaluateAnyPermission,
  evaluatePermission,
  evaluateScreenAccess,
} from "@/lib/permissions";
import type { AuthorizationContext } from "@/server/functions/rbac";

export {
  evaluateAllPermissions,
  evaluateAnyPermission,
  evaluatePermission,
  evaluateScreenAccess,
};

export interface PermissionChecker {
  isLoading: boolean;
  isReady: boolean;
  organizationId: string | null;
  branchId: string | null;
  permissions: string[];
  screens: AuthorizationContext["screens"];
  accessibleBranches: AuthorizationContext["accessibleBranches"];
  roles: AuthorizationContext["roles"];
  isPlatformAdmin: boolean;
  hasPermission: (code: string) => boolean;
  hasAnyPermission: (codes: string[]) => boolean;
  hasAllPermissions: (codes: string[]) => boolean;
  canAccessScreen: (screenCode: string) => boolean;
  canPerformAction: (code: string) => boolean;
  getEffectivePermissions: () => string[];
  getAuthorizedScreens: () => AuthorizationContext["screens"];
}

export function useAuthorization(branchId?: string | null): PermissionChecker {
  const query = useQuery(authorizationQueryOptions(branchId));
  const data = query.data;

  return useMemo(() => {
    const permSet = new Set(data?.permissions ?? []);
    const screenSet = new Set((data?.screens ?? []).map((s) => s.code));
    const isAdmin = Boolean(data?.isPlatformAdmin);

    const hasPermission = (code: string) => Boolean(data) && (isAdmin || permSet.has(code));
    const hasAnyPermission = (codes: string[]) =>
      Boolean(data) && (codes.length === 0 || isAdmin || codes.some((c) => permSet.has(c)));
    const hasAllPermissions = (codes: string[]) =>
      Boolean(data) && (codes.length === 0 || isAdmin || codes.every((c) => permSet.has(c)));
    const canAccessScreen = (screenCode: string) => Boolean(data) && (isAdmin || screenSet.has(screenCode));

    return {
      isLoading: query.isLoading,
      isReady: !query.isLoading && Boolean(data),
      organizationId: data?.organizationId ?? null,
      branchId: data?.branchId ?? null,
      permissions: data?.permissions ?? [],
      screens: data?.screens ?? [],
      accessibleBranches: data?.accessibleBranches ?? [],
      roles: data?.roles ?? [],
      isPlatformAdmin: isAdmin,
      hasPermission,
      hasAnyPermission,
      hasAllPermissions,
      canAccessScreen,
      canPerformAction: hasPermission,
      getEffectivePermissions: () => data?.permissions ?? [],
      getAuthorizedScreens: () => data?.screens ?? [],
    };
  }, [data, query.isLoading]);
}

/** Convenience shorthand hook returning boolean permission check. */
export function usePermission(code: string, branchId?: string | null): boolean {
  const { hasPermission } = useAuthorization(branchId);
  return hasPermission(code);
}
