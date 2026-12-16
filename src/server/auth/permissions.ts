import type { DataScope, Permission, SessionUser } from "@/types/auth";

/**
 * RBAC permission catalog + pure authorization logic (server-side).
 *
 * Model:
 * - Employees may hold MULTIPLE roles; role permissions are unioned.
 * - Explicit per-user overrides are applied last: DENY beats GRANT beats
 *   role permissions. This supports exceptions without creating new roles
 *   (e.g. deny `payments.refund` for one branch manager).
 * - `*` is the wildcard grant (super admin only).
 * - Data scope restricts WHICH records are visible (company vs branch vs
 *   self) independently of WHICH actions are allowed.
 *
 * This module is pure (no I/O) so it is unit-testable and safe to reason
 * about. Enforcement happens in `src/server/auth/middleware.ts`.
 */

/** Every permission known to the system, grouped by domain module. */
export const PERMISSIONS = {
  dashboard: ["dashboard.read"],
  branches: ["branches.read", "branches.write"],
  employees: ["employees.read", "employees.write", "employees.manage"],
  members: ["members.read", "members.write", "members.delete", "members.export"],
  subscriptions: ["subscriptions.read", "subscriptions.write"],
  payments: ["payments.read", "payments.write", "payments.refund"],
  invoices: ["invoices.read", "invoices.write"],
  attendance: ["attendance.read", "attendance.write"],
  trainers: ["trainers.read", "trainers.write"],
  classes: ["classes.read", "classes.write"],
  reports: ["reports.read", "reports.export"],
  settings: ["settings.read", "settings.write"],
  users: ["users.manage"],
  audit: ["audit.read"],
} as const;

/** Flat list of all permission identifiers (for validation/admin UI). */
export const ALL_PERMISSIONS: Permission[] = Object.values(PERMISSIONS).flatMap((group) => [
  ...group,
]);

/** Well-known role identifiers. Roles are data-driven at runtime; this is the seed catalog. */
export const ROLES = {
  superAdmin: "super_admin",
  companyAdmin: "company_admin",
  branchManager: "branch_manager",
  receptionist: "receptionist",
  trainer: "trainer",
  accountant: "accountant",
  member: "member",
} as const;

export type RoleId = (typeof ROLES)[keyof typeof ROLES];

/** Default permissions per role (explicit grant/deny overrides apply after). */
export const ROLE_PERMISSIONS: Record<string, Permission[]> = {
  [ROLES.superAdmin]: ["*"],
  [ROLES.companyAdmin]: [
    "dashboard.read",
    "branches.read",
    "branches.write",
    "employees.read",
    "employees.write",
    "members.read",
    "members.write",
    "members.delete",
    "members.export",
    "subscriptions.read",
    "subscriptions.write",
    "payments.read",
    "payments.write",
    "payments.refund",
    "invoices.read",
    "invoices.write",
    "attendance.read",
    "attendance.write",
    "trainers.read",
    "trainers.write",
    "classes.read",
    "classes.write",
    "reports.read",
    "reports.export",
    "settings.read",
    "settings.write",
    "audit.read",
  ],
  [ROLES.branchManager]: [
    "dashboard.read",
    "employees.read",
    "members.read",
    "members.write",
    "subscriptions.read",
    "subscriptions.write",
    "payments.read",
    "payments.write",
    "invoices.read",
    "attendance.read",
    "attendance.write",
    "trainers.read",
    "classes.read",
    "reports.read",
  ],
  [ROLES.receptionist]: [
    "dashboard.read",
    "members.read",
    "members.write",
    "subscriptions.read",
    "payments.read",
    "payments.write",
    "invoices.read",
    "attendance.read",
    "attendance.write",
  ],
  [ROLES.trainer]: ["members.read", "attendance.read", "classes.read", "classes.write"],
  [ROLES.accountant]: [
    "dashboard.read",
    "members.read",
    "subscriptions.read",
    "payments.read",
    "payments.write",
    "payments.refund",
    "invoices.read",
    "invoices.write",
    "reports.read",
    "reports.export",
  ],
  [ROLES.member]: ["dashboard.read"],
};

/** Expand a user's roles into the union of their default permissions. */
export function permissionsForRoles(roles: string[]): Permission[] {
  const granted = new Set<Permission>();
  for (const role of roles) {
    for (const permission of ROLE_PERMISSIONS[role] ?? []) {
      granted.add(permission);
    }
  }
  return [...granted];
}

/**
 * Effective permission check.
 * Order: explicit DENY → explicit GRANT → session permissions (roles ∪
 * server-resolved grants, including `*`).
 */
export function hasPermission(
  user: Pick<SessionUser, "permissions" | "overrides">,
  permission: Permission,
): boolean {
  for (const override of user.overrides) {
    if (override.permission === permission && override.effect === "deny") return false;
  }
  for (const override of user.overrides) {
    if (override.permission === permission && override.effect === "grant") return true;
  }
  return user.permissions.includes("*") || user.permissions.includes(permission);
}

/** Screen/action visibility helper: true if the user holds ANY of the permissions. */
export function hasAnyPermission(
  user: Pick<SessionUser, "permissions" | "overrides">,
  permissions: Permission[],
): boolean {
  return permissions.some((permission) => hasPermission(user, permission));
}

/**
 * Data-scope check: may this session access records of `branchId`?
 * Company scope sees everything; branch scope only its own branch;
 * self scope never sees branch-wide records (use `canAccessSelf` instead).
 */
export function canAccessBranch(scope: DataScope, branchId: string): boolean {
  switch (scope.kind) {
    case "company":
      return true;
    case "branch":
      return scope.branchId === branchId;
    case "self":
      return false;
  }
}

/** Self-service check: may this session access its own record? */
export function canAccessSelf(scope: DataScope, employeeId: string): boolean {
  switch (scope.kind) {
    case "company":
    case "branch":
      return true;
    case "self":
      return scope.employeeId === employeeId;
  }
}
