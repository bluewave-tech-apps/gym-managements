import { AppError } from "@/lib/errors";
import { getPrisma } from "@/server/db/client";
import { getCurrentSession } from "@/server/auth/session";
import type { SessionContext } from "@/server/auth/types";

export interface PermissionOverrideRecord {
  permissionCode: string;
  effect: "grant" | "deny";
  scopeType: "organization" | "branch";
  branchId: string | null;
  expiresAt: Date | null;
  revokedAt: Date | null;
}

export interface RolePermissionAssignmentRecord {
  scopeType: "organization" | "branch";
  branchId: string | null;
  validFrom: Date;
  validUntil: Date | null;
  isActive: boolean;
  roleIsActive: boolean;
  permissionCodes: string[];
}

export interface BranchAssignmentRecord {
  branchId: string;
  status: "pending" | "active" | "inactive";
  assignedFrom: Date;
  assignedUntil: Date | null;
  branchIsActive: boolean;
}

export interface AuthorizationEvaluationInput {
  isAuthenticated: boolean;
  userStatus: "pending" | "active" | "suspended" | "deactivated";
  organizationStatus: "pending_setup" | "active" | "suspended" | "archived";
  membershipStatus: "pending" | "active" | "suspended" | "revoked";
  permissionCode: string;
  permissionIsActive: boolean;
  branchId?: string | null;
  branchIsActive?: boolean;
  overrides: PermissionOverrideRecord[];
  roleAssignments: RolePermissionAssignmentRecord[];
  branchAssignments: BranchAssignmentRecord[];
  now?: Date;
}

export interface AuthorizationDecision {
  allowed: boolean;
  source:
    | "unauthenticated"
    | "user_inactive"
    | "org_inactive"
    | "membership_inactive"
    | "permission_inactive"
    | "branch_invalid"
    | "override_deny"
    | "override_grant"
    | "role_org"
    | "role_branch"
    | "default_deny";
  reason: string;
}

function isWindowActive(from: Date | null, until: Date | null, now: Date): boolean {
  if (from && from > now) return false;
  if (until && until <= now) return false;
  return true;
}

/**
 * Pure, deterministic 9-step permission evaluator (mirrors `app_security.has_permission_for_user`):
 *  1. Valid authentication
 *  2. Active account
 *  3. Active organization
 *  4. Active organization membership
 *  5. Valid organization & branch scope (+ active branch assignment for branch-scoped access)
 *  6. Explicit DENY override (org OR matching branch wins over everything)
 *  7. Explicit GRANT override
 *  8. Active role permissions
 *  9. Default DENY
 */
export function evaluatePermission(input: AuthorizationEvaluationInput): AuthorizationDecision {
  const now = input.now ?? new Date();
  const branchId = input.branchId ?? null;

  if (!input.isAuthenticated) {
    return { allowed: false, source: "unauthenticated", reason: "Authentication is required." };
  }
  if (input.userStatus !== "active") {
    return {
      allowed: false,
      source: "user_inactive",
      reason: `Account status is '${input.userStatus}'.`,
    };
  }
  if (input.organizationStatus !== "active") {
    return {
      allowed: false,
      source: "org_inactive",
      reason: `Organization status is '${input.organizationStatus}'.`,
    };
  }
  if (input.membershipStatus !== "active") {
    return {
      allowed: false,
      source: "membership_inactive",
      reason: `Organization membership status is '${input.membershipStatus}'.`,
    };
  }
  if (!input.permissionIsActive) {
    return {
      allowed: false,
      source: "permission_inactive",
      reason: `Permission '${input.permissionCode}' is missing or inactive.`,
    };
  }
  if (branchId && input.branchIsActive === false) {
    return {
      allowed: false,
      source: "branch_invalid",
      reason: "Target branch is inactive or does not belong to this organization.",
    };
  }

  const hasActiveBranchAccess = branchId
    ? input.branchAssignments.some(
        (ba) =>
          ba.branchId === branchId &&
          ba.status === "active" &&
          ba.branchIsActive &&
          isWindowActive(ba.assignedFrom, ba.assignedUntil, now),
      )
    : false;

  // 6. Explicit DENY override (org-level OR matching branch)
  const denyMatch = input.overrides.find(
    (o) =>
      o.permissionCode === input.permissionCode &&
      o.effect === "deny" &&
      o.revokedAt === null &&
      isWindowActive(null, o.expiresAt, now) &&
      (o.scopeType === "organization" ||
        (branchId !== null && o.scopeType === "branch" && o.branchId === branchId)),
  );
  if (denyMatch) {
    return {
      allowed: false,
      source: "override_deny",
      reason: `Explicit deny override at ${denyMatch.scopeType} scope.`,
    };
  }

  // 7. Explicit GRANT override (never bypasses steps 1-6)
  const grantMatch = input.overrides.find(
    (o) =>
      o.permissionCode === input.permissionCode &&
      o.effect === "grant" &&
      o.revokedAt === null &&
      isWindowActive(null, o.expiresAt, now) &&
      (o.scopeType === "organization" ||
        (branchId !== null &&
          o.scopeType === "branch" &&
          o.branchId === branchId &&
          (hasActiveBranchAccess || input.permissionCode.includes(".self.")))),
  );
  if (grantMatch) {
    return {
      allowed: true,
      source: "override_grant",
      reason: `Explicit grant override at ${grantMatch.scopeType} scope.`,
    };
  }

  // 8a. Organization-scoped active role permissions
  const orgRoleMatch = input.roleAssignments.some(
    (ra) =>
      ra.isActive &&
      ra.roleIsActive &&
      ra.scopeType === "organization" &&
      isWindowActive(ra.validFrom, ra.validUntil, now) &&
      ra.permissionCodes.includes(input.permissionCode),
  );
  if (orgRoleMatch) {
    return { allowed: true, source: "role_org", reason: "Granted by organization-scoped role." };
  }

  // 8b. Branch-scoped active role permissions (requires active branch assignment)
  if (branchId && hasActiveBranchAccess) {
    const branchRoleMatch = input.roleAssignments.some(
      (ra) =>
        ra.isActive &&
        ra.roleIsActive &&
        ra.scopeType === "branch" &&
        ra.branchId === branchId &&
        isWindowActive(ra.validFrom, ra.validUntil, now) &&
        ra.permissionCodes.includes(input.permissionCode),
    );
    if (branchRoleMatch) {
      return { allowed: true, source: "role_branch", reason: "Granted by branch-scoped role." };
    }
  }

  // 9. Default DENY
  return { allowed: false, source: "default_deny", reason: "No matching role or override grant." };
}

/** Resolve live DB authorization decision for a user in an org (and optional branch). */
export async function checkUserPermission(
  userId: string,
  organizationId: string,
  permissionCode: string,
  branchId?: string | null,
): Promise<AuthorizationDecision> {
  const prisma = getPrisma();
  const now = new Date();

  const [user, org, membership, perm, branch, overrides, roleAssignments, employee] =
    await Promise.all([
      prisma.app_users.findUnique({ where: { id: userId }, select: { status: true } }),
      prisma.organizations.findUnique({ where: { id: organizationId }, select: { status: true } }),
      prisma.organization_memberships.findUnique({
        where: { organization_id_user_id: { organization_id: organizationId, user_id: userId } },
        select: { status: true },
      }),
      prisma.permissions.findUnique({ where: { code: permissionCode }, select: { is_active: true } }),
      branchId
        ? prisma.branches.findFirst({
            where: { id: branchId, organization_id: organizationId },
            select: { status: true },
          })
        : Promise.resolve(null),
      prisma.user_permission_overrides.findMany({
        where: { organization_id: organizationId, user_id: userId, revoked_at: null },
        include: { permissions: { select: { code: true } } },
      }),
      prisma.user_role_assignments.findMany({
        where: { organization_id: organizationId, user_id: userId, is_active: true },
        include: {
          roles: {
            select: {
              is_active: true,
              role_permissions: { include: { permissions: { select: { code: true } } } },
            },
          },
        },
      }),
      prisma.employees.findFirst({
        where: { organization_id: organizationId, user_id: userId, status: "active" },
        include: {
          employee_branch_assignments: {
            where: { status: "active" },
            include: { branches: { select: { status: true } } },
          },
        },
      }),
    ]);

  return evaluatePermission({
    isAuthenticated: Boolean(user),
    userStatus: (user?.status ?? "deactivated") as AuthorizationEvaluationInput["userStatus"],
    organizationStatus: (org?.status ?? "archived") as AuthorizationEvaluationInput["organizationStatus"],
    membershipStatus: (membership?.status ?? "revoked") as AuthorizationEvaluationInput["membershipStatus"],
    permissionCode,
    permissionIsActive: perm?.is_active ?? false,
    branchId: branchId ?? null,
    branchIsActive: branchId ? branch?.status === "active" : true,
    overrides: overrides.map((o) => ({
      permissionCode: o.permissions.code,
      effect: o.effect as "grant" | "deny",
      scopeType: o.scope_type as "organization" | "branch",
      branchId: o.branch_id,
      expiresAt: o.expires_at,
      revokedAt: o.revoked_at,
    })),
    roleAssignments: roleAssignments.map((ra) => ({
      scopeType: ra.scope_type as "organization" | "branch",
      branchId: ra.branch_id,
      validFrom: ra.valid_from,
      validUntil: ra.valid_until,
      isActive: ra.is_active,
      roleIsActive: ra.roles.is_active,
      permissionCodes: ra.roles.role_permissions.map((rp) => rp.permissions.code),
    })),
    branchAssignments:
      employee?.employee_branch_assignments.map((ba) => ({
        branchId: ba.branch_id,
        status: ba.status as "pending" | "active" | "inactive",
        assignedFrom: ba.assigned_from,
        assignedUntil: ba.assigned_until,
        branchIsActive: ba.branches.status === "active",
      })) ?? [],
    now,
  });
}

/** Server guard: require valid authenticated session (any account status). */
export async function requireAuthenticatedSession(): Promise<SessionContext> {
  const session = await getCurrentSession();
  if (!session) throw AppError.unauthorized();
  return session;
}

/** Server guard: require active user account, changed temp password, and completed MFA challenge/enrollment if required. */
export async function requireActiveSession(options?: {
  allowPendingMfa?: boolean;
  allowPendingMfaEnrollment?: boolean;
  allowPasswordChangeRequired?: boolean;
}): Promise<SessionContext> {
  const session = await requireAuthenticatedSession();
  if (session.accountStatus === "suspended" || session.accountStatus === "deactivated") {
    throw AppError.accountSuspended();
  }
  if (!options?.allowPasswordChangeRequired && session.mustChangePassword) {
    throw AppError.forbidden(
      "You must change your temporary password before accessing this resource.",
    );
  }
  if (!options?.allowPendingMfa && session.mfaRequired) {
    throw AppError.mfaRequired();
  }
  if (
    !options?.allowPendingMfa &&
    !options?.allowPendingMfaEnrollment &&
    session.mfaEnrollmentRequired
  ) {
    throw AppError.mfaRequired(
      "Multi-factor authentication enrollment is required by your organization policy before continuing.",
    );
  }
  return session;
}

/** Server guard: enforce organization/branch permission (platform admins pass unless explicitly disabled). */
export async function requirePermission(
  session: SessionContext,
  organizationId: string,
  permissionCode: string,
  branchId?: string | null,
): Promise<void> {
  if (session.isPlatformSuperAdmin || session.isPlatformAdmin) {
    return;
  }
  const decision = await checkUserPermission(session.userId, organizationId, permissionCode, branchId);
  if (!decision.allowed) {
    if (decision.source === "org_inactive") throw AppError.orgSuspended();
    if (decision.source === "user_inactive") throw AppError.accountSuspended();
    throw AppError.forbidden();
  }
}
