import { AppError } from "@/lib/errors";
import { getPrisma } from "@/server/db/client";
import { checkUserPermission } from "@/server/auth/authorization";
import { getRequestMeta } from "@/server/auth/cookies";
import { logSecurityEvent } from "@/server/lib/audit";
import type { SessionContext } from "@/server/auth/types";

/**
 * Safely resolve the target organization ID for a request.
 * Never trusts an unverified client-supplied `organizationId`.
 */
export function resolveActiveOrgId(
  session: SessionContext,
  requestedOrgId?: string | null,
): string {
  const candidate = requestedOrgId ?? session.activeOrganizationId;
  if (!candidate) {
    throw AppError.forbidden("No active organization is selected for your account.");
  }
  if (session.isPlatformAdmin || session.isPlatformSuperAdmin) {
    return candidate;
  }
  const membership = session.memberships.find(
    (m) => m.organizationId === candidate && m.membershipStatus === "active",
  );
  if (!membership) {
    throw AppError.forbidden("You do not have active access to this organization.");
  }
  return candidate;
}

/**
 * Pure anti-privilege-escalation helper (unit-testable):
 * An actor who is NOT platform_super_admin or org_owner must personally hold
 * every permission they attempt to delegate via role edit, role grant, or override.
 */
export function findUnauthorizedDelegations(
  actorIsTopLevel: boolean,
  actorPermissionCodes: ReadonlySet<string>,
  targetPermissionCodes: readonly string[],
): string[] {
  if (actorIsTopLevel) return [];
  return targetPermissionCodes.filter((code) => !actorPermissionCodes.has(code));
}

export async function isOrgOwnerOrPlatformSuper(
  session: SessionContext,
  organizationId: string,
): Promise<boolean> {
  if (session.isPlatformSuperAdmin) return true;
  const org = session.memberships.find(
    (m) => m.organizationId === organizationId && m.membershipStatus === "active",
  );
  return org?.roles.some((r) => r.roleCode === "org_owner") ?? false;
}

/**
 * Enforce that the caller is allowed to delegate every permission in `permissionIds`.
 * Logs a `privilege_escalation_attempt` security event before throwing 403.
 */
export async function assertCanDelegatePermissions(
  session: SessionContext,
  organizationId: string,
  permissionIds: string[],
): Promise<void> {
  if (permissionIds.length === 0) return;
  const isTop = await isOrgOwnerOrPlatformSuper(session, organizationId);
  if (isTop) return;

  const prisma = getPrisma();
  const perms = await prisma.permissions.findMany({
    where: { id: { in: permissionIds } },
    select: { id: true, code: true },
  });

  const missing: string[] = [];
  for (const p of perms) {
    const decision = await checkUserPermission(session.userId, organizationId, p.code, null);
    if (!decision.allowed) missing.push(p.code);
  }

  if (missing.length > 0) {
    await logSecurityEvent({
      organizationId,
      actorUserId: session.userId,
      eventType: "privilege_escalation_attempt",
      severity: "high",
      metadata: { attemptedPermissions: missing },
      ...getRequestMeta(),
    });
    throw AppError.forbidden(
      "You cannot grant permissions that you do not hold yourself.",
    );
  }
}

/**
 * Enforce role assignment rules:
 * - Platform roles forbidden in tenant `user_role_assignments`.
 * - Custom roles must belong to `organizationId`.
 * - Only `org_owner` or `platform_super_admin` may assign `org_owner` or `org_admin`.
 * - Non-owners must hold every permission granted by the target role.
 */
export async function assertCanAssignRole(
  session: SessionContext,
  organizationId: string,
  roleId: string,
  targetUserId?: string,
): Promise<{ roleCode: string; roleName: string }> {
  const prisma = getPrisma();
  const role = await prisma.roles.findUnique({
    where: { id: roleId },
    include: { role_permissions: { select: { permission_id: true } } },
  });

  if (!role || !role.is_active) {
    throw AppError.notFound("Role");
  }
  if (role.is_system && (role.code === "platform_super_admin" || role.code === "platform_admin")) {
    await logSecurityEvent({
      organizationId,
      actorUserId: session.userId,
      targetUserId: targetUserId ?? null,
      eventType: "privilege_escalation_attempt",
      severity: "critical",
      metadata: { attemptedRole: role.code },
      ...getRequestMeta(),
    });
    throw AppError.forbidden("Platform roles cannot be assigned at organization scope.");
  }
  if (!role.is_assignable) {
    throw AppError.forbidden("This role is not assignable.");
  }
  if (role.organization_id !== null && role.organization_id !== organizationId) {
    throw AppError.forbidden("Custom roles cannot be assigned across organizations.");
  }

  // Prevent self-elevation (except platform super admin emergency ops)
  if (targetUserId && targetUserId === session.userId && !session.isPlatformSuperAdmin) {
    await logSecurityEvent({
      organizationId,
      actorUserId: session.userId,
      targetUserId,
      eventType: "privilege_escalation_attempt",
      severity: "high",
      metadata: { reason: "self_role_assignment", attemptedRole: role.code },
      ...getRequestMeta(),
    });
    throw AppError.forbidden("You cannot assign elevated roles to yourself.");
  }

  const isTop = await isOrgOwnerOrPlatformSuper(session, organizationId);
  if (!isTop && (role.code === "org_owner" || role.code === "org_admin")) {
    await logSecurityEvent({
      organizationId,
      actorUserId: session.userId,
      targetUserId: targetUserId ?? null,
      eventType: "privilege_escalation_attempt",
      severity: "high",
      metadata: { attemptedRole: role.code },
      ...getRequestMeta(),
    });
    throw AppError.forbidden("Only an Organization Owner can assign owner or admin roles.");
  }

  await assertCanDelegatePermissions(
    session,
    organizationId,
    role.role_permissions.map((rp) => rp.permission_id),
  );

  return { roleCode: role.code, roleName: role.name };
}
