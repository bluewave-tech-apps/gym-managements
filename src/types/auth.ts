/**
 * Authentication / authorization types (shared client + server).
 *
 * These are pure types — no runtime behavior and no secrets. The server
 * remains the only authority: client-side checks with these types are UX
 * conveniences (hiding a link), never a security boundary.
 *
 * The permission catalog itself lives server-side in
 * `src/server/auth/permissions.ts`. When the auth phase lands, a session
 * will carry the effective permissions resolved by the server.
 */

/** Data scope a session is restricted to. */
export type DataScope =
  { kind: "company" } | { kind: "branch"; branchId: string } | { kind: "self"; employeeId: string };

/**
 * A permission identifier, e.g. `members.read`, `payments.refund`.
 * Plain strings keep the catalog extensible without schema churn; the
 * server catalog enumerates every valid value.
 */
export type Permission = string;

/** Explicit per-user grant/deny override. Deny always wins (see server RBAC). */
export interface PermissionOverride {
  permission: Permission;
  effect: "grant" | "deny";
}

/** Minimal authenticated identity exposed to the application. */
export interface SessionUser {
  id: string;
  email: string;
  fullName: string;
  /** Role identifiers (an employee may hold several roles). */
  roles: string[];
  /** Effective permissions resolved server-side for this session. */
  permissions: Permission[];
  /** Explicit overrides applied on top of role permissions. */
  overrides: PermissionOverride[];
  scope: DataScope;
  branchId: string | null;
}

/** What the client may know about the current session. */
export interface ClientSession {
  user: SessionUser | null;
  /** True only in local development with `AUTH_DEV_MODE=true`. */
  isDevMode: boolean;
}
