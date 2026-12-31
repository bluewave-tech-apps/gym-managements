import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { AppError } from "@/lib/errors";
import { getPrisma } from "@/server/db/client";
import { checkUserPermission, requireActiveSession, requirePermission } from "@/server/auth/authorization";
import {
  assertCanAssignRole,
  assertCanDelegatePermissions,
  resolveActiveOrgId,
} from "@/server/auth/context";
import { getRequestMeta } from "@/server/auth/cookies";
import { logAuditEvent, logSecurityEvent } from "@/server/lib/audit";
import {
  assignUserRoleSchema,
  createCustomRoleSchema,
  createPermissionOverrideSchema,
  effectivePermissionsQuerySchema,
  revokeAssignmentSchema,
  setRolePermissionsSchema,
  updateCustomRoleSchema,
} from "@/features/rbac/schemas";

// -----------------------------------------------------------------------------
// Permission-aware Navigation for AppSidebar
// -----------------------------------------------------------------------------
export interface AllowedNavScreen {
  code: string;
  name: string;
  route: string;
  moduleCode: string;
  moduleName: string;
  requiredPermissionCode: string | null;
}

export interface AuthorizationBranch {
  id: string;
  branchCode: string;
  name: string;
  timezone: string;
}

export interface AuthorizationRole {
  roleCode: string;
  roleName: string;
  scopeType: "organization" | "branch";
  branchId: string | null;
}

export interface AuthorizationContext {
  organizationId: string | null;
  branchId: string | null;
  isPlatformAdmin: boolean;
  permissions: string[];
  screens: AllowedNavScreen[];
  accessibleBranches: AuthorizationBranch[];
  roles: AuthorizationRole[];
}

/**
 * Single batched startup authorization context (zero N+1 queries).
 * Uses `app_security.has_permission_for_user` in a single SQL round-trip.
 */
export const getMyAuthorizationContextFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z
      .object({
        branchId: z.string().uuid().nullable().optional(),
      })
      .strict()
      .parse(input ?? {}),
  )
  .handler(async ({ data }): Promise<AuthorizationContext> => {
    const session = await requireActiveSession({ allowPendingMfa: true });
    const orgId = session.activeOrganizationId;
    const requestedBranchId = data.branchId ?? null;
    const isAdmin = session.isPlatformAdmin || session.isPlatformSuperAdmin;
    const prisma = getPrisma();

    const screensRows = await prisma.app_screens.findMany({
      where: { is_active: true, app_modules: { is_active: true } },
      include: { app_modules: { select: { code: true, name: true, sort_order: true } } },
      orderBy: [{ app_modules: { sort_order: "asc" } }, { sort_order: "asc" }],
    });

    if (isAdmin) {
      const [allPerms, allBranches] = await Promise.all([
        prisma.permissions.findMany({
          where: { is_active: true },
          select: { code: true },
          orderBy: { code: "asc" },
        }),
        orgId
          ? prisma.branches.findMany({
              where: { organization_id: orgId, status: "active" },
              select: { id: true, branch_code: true, name: true, timezone: true },
              orderBy: { name: "asc" },
            })
          : Promise.resolve([]),
      ]);

      return {
        organizationId: orgId,
        branchId: requestedBranchId,
        isPlatformAdmin: true,
        permissions: allPerms.map((p) => p.code),
        screens: screensRows.map((s) => ({
          code: s.code,
          name: s.name,
          route: s.route,
          moduleCode: s.app_modules.code,
          moduleName: s.app_modules.name,
          requiredPermissionCode: s.required_permission_code,
        })),
        accessibleBranches: allBranches.map((b) => ({
          id: b.id,
          branchCode: b.branch_code,
          name: b.name,
          timezone: b.timezone,
        })),
        roles: [
          {
            roleCode: session.isPlatformSuperAdmin ? "platform_super_admin" : "platform_admin",
            roleName: session.isPlatformSuperAdmin ? "Platform Super Admin" : "Platform Admin",
            scopeType: "organization",
            branchId: null,
          },
        ],
      };
    }

    if (!orgId) {
      return {
        organizationId: null,
        branchId: null,
        isPlatformAdmin: false,
        permissions: [],
        screens: [],
        accessibleBranches: [],
        roles: [],
      };
    }

    const now = new Date();
    const [permRows, roleRows, allOrgBranches, assignedBranchRows] = await Promise.all([
      prisma.$queryRaw<Array<{ permission_code: string }>>`
        SELECT p.code AS permission_code
        FROM public.permissions p
        WHERE p.is_active = true
          AND (
            app_security.has_permission_for_user(${session.userId}::uuid, ${orgId}::uuid, p.code, ${requestedBranchId}::uuid)
            OR (${requestedBranchId}::uuid IS NULL AND EXISTS (
              SELECT 1
              FROM public.employee_branch_assignments eba
              JOIN public.employees e
                ON e.organization_id = eba.organization_id AND e.id = eba.employee_id
              WHERE eba.organization_id = ${orgId}::uuid
                AND e.user_id = ${session.userId}::uuid
                AND e.status = 'active'
                AND eba.status = 'active'
                AND eba.assigned_from <= now()
                AND (eba.assigned_until IS NULL OR eba.assigned_until > now())
                AND app_security.has_permission_for_user(${session.userId}::uuid, ${orgId}::uuid, p.code, eba.branch_id)
            ))
          )
        ORDER BY p.code
      `,
      prisma.user_role_assignments.findMany({
        where: {
          organization_id: orgId,
          user_id: session.userId,
          is_active: true,
          valid_from: { lte: now },
          OR: [{ valid_until: null }, { valid_until: { gt: now } }],
        },
        include: { roles: { select: { code: true, name: true, is_active: true } } },
      }),
      prisma.branches.findMany({
        where: { organization_id: orgId, status: "active" },
        select: { id: true, branch_code: true, name: true, timezone: true },
        orderBy: { name: "asc" },
      }),
      prisma.employee_branch_assignments.findMany({
        where: {
          organization_id: orgId,
          status: "active",
          assigned_from: { lte: now },
          OR: [{ assigned_until: null }, { assigned_until: { gt: now } }],
          employees: { user_id: session.userId, status: "active" },
        },
        include: { branches: { select: { id: true, branch_code: true, name: true, timezone: true, status: true } } },
      }),
    ]);

    const activeRoles = roleRows.filter((r) => r.roles.is_active);
    const hasOrgScopeRole = activeRoles.some((r) => r.scope_type === "organization");
    const assignedBranchIds = new Set(assignedBranchRows.map((a) => a.branches.id));
    const roleBranchIds = new Set(
      activeRoles.filter((r) => r.scope_type === "branch" && r.branch_id).map((r) => r.branch_id!),
    );

    const accessibleBranches = (
      hasOrgScopeRole
        ? allOrgBranches
        : allOrgBranches.filter((b) => assignedBranchIds.has(b.id) || roleBranchIds.has(b.id))
    ).map((b) => ({
      id: b.id,
      branchCode: b.branch_code,
      name: b.name,
      timezone: b.timezone,
    }));

    const permissions = permRows.map((r) => r.permission_code);
    const permSet = new Set(permissions);

    const screens: AllowedNavScreen[] = screensRows
      .filter((s) => !s.required_permission_code || permSet.has(s.required_permission_code))
      .map((s) => ({
        code: s.code,
        name: s.name,
        route: s.route,
        moduleCode: s.app_modules.code,
        moduleName: s.app_modules.name,
        requiredPermissionCode: s.required_permission_code,
      }));

    return {
      organizationId: orgId,
      branchId: requestedBranchId,
      isPlatformAdmin: false,
      permissions,
      screens,
      accessibleBranches,
      roles: activeRoles.map((r) => ({
        roleCode: r.roles.code,
        roleName: r.roles.name,
        scopeType: r.scope_type as "organization" | "branch",
        branchId: r.branch_id,
      })),
    };
  });

/** @deprecated Use `getMyAuthorizationContextFn` to avoid N+1 permission lookups. */
export const getMyNavigationFn = createServerFn({ method: "GET" }).handler(
  async (): Promise<AllowedNavScreen[]> => {
    const ctx = await getMyAuthorizationContextFn({ data: {} });
    return ctx.screens;
  },
);

// -----------------------------------------------------------------------------
// Registries: Modules, Screens, Permissions
// -----------------------------------------------------------------------------
export const listModulesAndScreensFn = createServerFn({ method: "GET" }).handler(async () => {
  const session = await requireActiveSession();
  const orgId = resolveActiveOrgId(session);
  await requirePermission(session, orgId, "roles.view");
  const prisma = getPrisma();
  const modules = await prisma.app_modules.findMany({
    where: { is_active: true },
    include: { app_screens: { where: { is_active: true }, orderBy: { sort_order: "asc" } } },
    orderBy: { sort_order: "asc" },
  });
  return modules;
});

export const listPermissionsFn = createServerFn({ method: "GET" }).handler(async () => {
  const session = await requireActiveSession();
  const orgId = resolveActiveOrgId(session);
  await requirePermission(session, orgId, "permissions.view");
  const prisma = getPrisma();
  const perms = await prisma.permissions.findMany({
    where: { is_active: true },
    include: { app_modules: { select: { code: true, name: true, sort_order: true } } },
    orderBy: [{ app_modules: { sort_order: "asc" } }, { code: "asc" }],
  });
  return perms.map((p) => ({
    id: p.id,
    code: p.code,
    action: p.action,
    description: p.description,
    isSensitive: p.is_sensitive,
    moduleCode: p.app_modules.code,
    moduleName: p.app_modules.name,
  }));
});

// -----------------------------------------------------------------------------
// Roles (System + Custom)
// -----------------------------------------------------------------------------
export const listRolesFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid().optional() }).strict().parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "roles.view");
    const prisma = getPrisma();

    const roles = await prisma.roles.findMany({
      where: {
        OR: [{ organization_id: null, is_system: true }, { organization_id: orgId }],
      },
      include: {
        role_permissions: { select: { permission_id: true } },
        _count: { select: { user_role_assignments: { where: { organization_id: orgId, is_active: true } } } },
      },
      orderBy: [{ is_system: "desc" }, { name: "asc" }],
    });

    return roles.map((r) => ({
      id: r.id,
      code: r.code,
      name: r.name,
      description: r.description,
      roleType: r.role_type,
      isSystem: r.is_system,
      isAssignable: r.is_assignable,
      isActive: r.is_active,
      permissionIds: r.role_permissions.map((rp) => rp.permission_id),
      assignedUsersCount: r._count.user_role_assignments,
    }));
  });

export const createCustomRoleFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => createCustomRoleSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "roles.manage");
    await assertCanDelegatePermissions(session, orgId, data.permissionIds);

    const prisma = getPrisma();
    const meta = getRequestMeta();

    const dup = await prisma.roles.findFirst({
      where: { organization_id: orgId, code: data.code },
      select: { id: true },
    });
    if (dup) throw AppError.conflict(`Role code '${data.code}' already exists in this organization.`);

    return prisma.$transaction(async (tx) => {
      const role = await tx.roles.create({
        data: {
          organization_id: orgId,
          code: data.code,
          name: data.name,
          description: data.description ?? null,
          role_type: "custom",
          is_system: false,
          is_assignable: true,
          is_active: true,
        },
      });
      if (data.permissionIds.length > 0) {
        await tx.role_permissions.createMany({
          data: Array.from(new Set(data.permissionIds)).map((permissionId) => ({
            role_id: role.id,
            permission_id: permissionId,
          })),
        });
      }
      await logAuditEvent(
        {
          organizationId: orgId,
          actorUserId: session.userId,
          action: "role.created",
          entityType: "role",
          entityId: role.id,
          ...meta,
        },
        tx,
      );
      await logSecurityEvent(
        {
          organizationId: orgId,
          actorUserId: session.userId,
          eventType: "role_modified",
          severity: "medium",
          metadata: { roleId: role.id, roleCode: role.code, action: "created" },
          ...meta,
        },
        { db: tx },
      );
      return { id: role.id };
    });
  });

export const updateCustomRoleFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => updateCustomRoleSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "roles.manage");
    const prisma = getPrisma();
    const meta = getRequestMeta();

    const existing = await prisma.roles.findUnique({ where: { id: data.roleId } });
    if (!existing) throw AppError.notFound("Role");
    if (existing.is_system) {
      await logSecurityEvent({
        organizationId: orgId,
        actorUserId: session.userId,
        eventType: "privilege_escalation_attempt",
        severity: "high",
        metadata: { attemptedSystemRoleEdit: existing.code },
        ...meta,
      });
      throw AppError.forbidden("System roles are protected and cannot be modified by organization administrators.");
    }
    if (existing.organization_id !== orgId) {
      throw AppError.forbidden("You cannot edit roles belonging to another organization.");
    }

    return prisma.$transaction(async (tx) => {
      const updated = await tx.roles.update({
        where: { id: existing.id },
        data: { name: data.name, description: data.description ?? null, is_active: data.isActive },
      });
      await logAuditEvent(
        {
          organizationId: orgId,
          actorUserId: session.userId,
          action: "role.updated",
          entityType: "role",
          entityId: updated.id,
          ...meta,
        },
        tx,
      );
      return { id: updated.id };
    });
  });

export const setRolePermissionsFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => setRolePermissionsSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "permissions.assign");
    const prisma = getPrisma();
    const meta = getRequestMeta();

    const role = await prisma.roles.findUnique({ where: { id: data.roleId } });
    if (!role) throw AppError.notFound("Role");
    if (role.is_system && !session.isPlatformSuperAdmin) {
      throw AppError.forbidden("System role permissions cannot be modified by organization admins.");
    }
    if (role.organization_id !== null && role.organization_id !== orgId) {
      throw AppError.forbidden("Cross-organization role modification is forbidden.");
    }

    await assertCanDelegatePermissions(session, orgId, data.permissionIds);

    return prisma.$transaction(async (tx) => {
      await tx.role_permissions.deleteMany({ where: { role_id: role.id } });
      const uniqueIds = Array.from(new Set(data.permissionIds));
      if (uniqueIds.length > 0) {
        await tx.role_permissions.createMany({
          data: uniqueIds.map((permissionId) => ({ role_id: role.id, permission_id: permissionId })),
        });
      }
      await logSecurityEvent(
        {
          organizationId: orgId,
          actorUserId: session.userId,
          eventType: "role_modified",
          severity: "high",
          metadata: { roleId: role.id, permissionCount: uniqueIds.length },
          ...meta,
        },
        { db: tx },
      );
      return { ok: true };
    });
  });

// -----------------------------------------------------------------------------
// Role Assignments & Overrides
// -----------------------------------------------------------------------------
export const assignUserRoleFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => assignUserRoleSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "permissions.assign");
    const { roleCode } = await assertCanAssignRole(session, orgId, data.roleId, data.userId);
    const prisma = getPrisma();
    const meta = getRequestMeta();

    const targetMembership = await prisma.organization_memberships.findFirst({
      where: {
        organization_id: orgId,
        user_id: data.userId,
        status: { in: ["active", "pending"] },
      },
      select: { id: true },
    });
    if (!targetMembership) {
      throw AppError.notFound("Target user membership in this organization");
    }
    if (data.scopeType === "branch") {
      if (!data.branchId) throw AppError.validation("Branch ID is required for branch-scoped roles.");
      const branch = await prisma.branches.findFirst({
        where: { id: data.branchId, organization_id: orgId },
        select: { id: true },
      });
      if (!branch) throw AppError.notFound("Target branch in this organization");
    }

    return prisma.$transaction(async (tx) => {
      const assignment = await tx.user_role_assignments.create({
        data: {
          organization_id: orgId,
          user_id: data.userId,
          role_id: data.roleId,
          scope_type: data.scopeType,
          branch_id: data.scopeType === "branch" ? data.branchId! : null,
          assigned_by: session.userId,
          valid_until: data.validUntil ? new Date(data.validUntil) : null,
          is_active: true,
        },
      });
      await logSecurityEvent(
        {
          organizationId: orgId,
          branchId: data.branchId ?? null,
          actorUserId: session.userId,
          targetUserId: data.userId,
          eventType: "role_assigned",
          severity: "medium",
          metadata: { roleId: data.roleId, roleCode, scopeType: data.scopeType },
          ...meta,
        },
        { db: tx },
      );
      await logAuditEvent(
        {
          organizationId: orgId,
          branchId: data.branchId ?? null,
          actorUserId: session.userId,
          action: "rbac.role_assigned",
          entityType: "user_role_assignment",
          entityId: assignment.id,
          ...meta,
          changes: [{ fieldName: "roleCode", newValue: roleCode }],
        },
        tx,
      );
      return { id: assignment.id };
    });
  });

export const revokeUserRoleFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => revokeAssignmentSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "permissions.assign");
    const prisma = getPrisma();
    const meta = getRequestMeta();

    return prisma.$transaction(async (tx) => {
      const existing = await tx.user_role_assignments.findFirst({
        where: { id: data.assignmentId, organization_id: orgId, is_active: true },
        include: { roles: { select: { code: true } } },
      });
      if (!existing) throw AppError.notFound("Active role assignment");

      if (existing.roles.code === "org_owner" || existing.roles.code === "org_admin") {
        const callerIsOrgOwner = session.memberships.some(
          (m) =>
            m.organizationId === orgId &&
            m.membershipStatus === "active" &&
            m.roles.some((r) => r.roleCode === "org_owner"),
        );
        if (!session.isPlatformSuperAdmin && !callerIsOrgOwner) {
          await logSecurityEvent({
            organizationId: orgId,
            actorUserId: session.userId,
            targetUserId: existing.user_id,
            eventType: "privilege_escalation_attempt",
            severity: "critical",
            metadata: { action: "revoke_privileged_role", roleCode: existing.roles.code },
            ...meta,
          });
          throw AppError.forbidden("Only an organization owner or platform super admin can revoke this role.");
        }
      }

      await tx.user_role_assignments.update({
        where: { id: existing.id },
        data: { is_active: false, revoked_at: new Date(), revoked_by: session.userId },
      });
      await logSecurityEvent(
        {
          organizationId: orgId,
          actorUserId: session.userId,
          targetUserId: existing.user_id,
          eventType: "role_revoked",
          severity: "medium",
          metadata: { assignmentId: existing.id, roleId: existing.role_id, roleCode: existing.roles.code },
          ...meta,
        },
        { db: tx },
      );
      await logAuditEvent(
        {
          organizationId: orgId,
          branchId: existing.branch_id,
          actorUserId: session.userId,
          action: "rbac.role_revoked",
          entityType: "user_role_assignment",
          entityId: existing.id,
          ...meta,
          changes: [{ fieldName: "is_active", oldValue: true, newValue: false }],
        },
        tx,
      );
      return { ok: true };
    });
  });

export const listPermissionOverridesFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid().optional() }).strict().parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "permissions.view");
    const prisma = getPrisma();

    const rows = await prisma.user_permission_overrides.findMany({
      where: { organization_id: orgId, revoked_at: null },
      include: {
        app_users_user_permission_overrides_user_idToapp_users: { select: { full_name: true, email: true } },
        permissions: { select: { code: true } },
        branches: { select: { name: true } },
      },
      orderBy: { created_at: "desc" },
    });

    return rows.map((o) => ({
      id: o.id,
      userName: o.app_users_user_permission_overrides_user_idToapp_users.full_name,
      userEmail: o.app_users_user_permission_overrides_user_idToapp_users.email,
      permissionCode: o.permissions.code,
      effect: o.effect,
      scopeType: o.scope_type,
      branchName: o.branches?.name ?? null,
      reason: o.reason,
      expiresAt: o.expires_at?.toISOString() ?? null,
    }));
  });

export const createPermissionOverrideFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => createPermissionOverrideSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "permissions.override");
    const meta = getRequestMeta();

    if (data.userId === session.userId && !session.isPlatformSuperAdmin) {
      await logSecurityEvent({
        organizationId: orgId,
        actorUserId: session.userId,
        targetUserId: data.userId,
        eventType: "privilege_escalation_attempt",
        severity: "critical",
        metadata: { action: "self_permission_override", permissionId: data.permissionId },
        ...meta,
      });
      throw AppError.forbidden("You cannot modify your own permission overrides.");
    }
    if (data.effect === "grant") {
      await assertCanDelegatePermissions(session, orgId, [data.permissionId]);
    }
    const prisma = getPrisma();

    const targetMembership = await prisma.organization_memberships.findFirst({
      where: {
        organization_id: orgId,
        user_id: data.userId,
        status: { in: ["active", "pending"] },
      },
      select: { id: true },
    });
    if (!targetMembership) {
      throw AppError.notFound("Target user membership in this organization");
    }
    if (data.scopeType === "branch") {
      if (!data.branchId) throw AppError.validation("Branch ID is required for branch-scoped overrides.");
      const branch = await prisma.branches.findFirst({
        where: { id: data.branchId, organization_id: orgId },
        select: { id: true },
      });
      if (!branch) throw AppError.notFound("Target branch in this organization");
    }

    return prisma.$transaction(async (tx) => {
      const override = await tx.user_permission_overrides.create({
        data: {
          organization_id: orgId,
          user_id: data.userId,
          permission_id: data.permissionId,
          effect: data.effect,
          scope_type: data.scopeType,
          branch_id: data.scopeType === "branch" ? data.branchId! : null,
          reason: data.reason,
          granted_by: session.userId,
          expires_at: data.expiresAt ? new Date(data.expiresAt) : null,
        },
      });
      await logSecurityEvent(
        {
          organizationId: orgId,
          branchId: data.branchId ?? null,
          actorUserId: session.userId,
          targetUserId: data.userId,
          eventType: "override_changed",
          severity: "high",
          metadata: { overrideId: override.id, effect: data.effect, permissionId: data.permissionId, reason: data.reason },
          ...meta,
        },
        { db: tx },
      );
      await logAuditEvent(
        {
          organizationId: orgId,
          branchId: data.branchId ?? null,
          actorUserId: session.userId,
          action: "rbac.override_created",
          entityType: "user_permission_override",
          entityId: override.id,
          ...meta,
          changes: [{ fieldName: "effect", newValue: data.effect }],
        },
        tx,
      );
      return { id: override.id };
    });
  });

export const revokePermissionOverrideFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => revokeAssignmentSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "permissions.override");
    const prisma = getPrisma();
    const meta = getRequestMeta();

    return prisma.$transaction(async (tx) => {
      const existing = await tx.user_permission_overrides.findFirst({
        where: { id: data.assignmentId, organization_id: orgId, revoked_at: null },
      });
      if (!existing) throw AppError.notFound("Active permission override");

      await tx.user_permission_overrides.update({
        where: { id: existing.id },
        data: { revoked_at: new Date(), revoked_by: session.userId },
      });
      await logSecurityEvent(
        {
          organizationId: orgId,
          actorUserId: session.userId,
          targetUserId: existing.user_id,
          eventType: "override_changed",
          severity: "medium",
          metadata: { overrideId: existing.id, action: "revoked" },
          ...meta,
        },
        { db: tx },
      );
      return { ok: true };
    });
  });

export const listAssignableUsersFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid().optional() }).strict().parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "permissions.view");
    const prisma = getPrisma();

    const memberships = await prisma.organization_memberships.findMany({
      where: { organization_id: orgId, status: { in: ["active", "pending"] } },
      include: { app_users: { select: { id: true, full_name: true, email: true } } },
      orderBy: { created_at: "desc" },
      take: 200,
    });
    return memberships.map((m) => ({
      id: m.app_users.id,
      fullName: m.app_users.full_name,
      email: m.app_users.email,
      membershipType: m.membership_type,
      status: m.status,
    }));
  });

export const getEffectivePermissionsTraceFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => effectivePermissionsQuerySchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "permissions.view");
    const prisma = getPrisma();

    const perms = await prisma.permissions.findMany({
      where: { is_active: true },
      orderBy: { code: "asc" },
    });

    const results = await Promise.all(
      perms.map(async (p) => {
        const decision = await checkUserPermission(
          data.userId,
          orgId,
          p.code,
          data.branchId ?? null,
        );
        return {
          code: p.code,
          isSensitive: p.is_sensitive,
          allowed: decision.allowed,
          source: decision.source,
          reason: decision.reason,
        };
      }),
    );

    return results;
  });
