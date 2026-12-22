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
}

export const getMyNavigationFn = createServerFn({ method: "GET" }).handler(
  async (): Promise<AllowedNavScreen[]> => {
    const session = await requireActiveSession({ allowPendingMfa: true });
    const orgId = session.activeOrganizationId;
    const prisma = getPrisma();

    const screens = await prisma.app_screens.findMany({
      where: { is_active: true, app_modules: { is_active: true } },
      include: { app_modules: { select: { code: true, name: true, sort_order: true } } },
      orderBy: [{ app_modules: { sort_order: "asc" } }, { sort_order: "asc" }],
    });

    if (session.isPlatformAdmin || session.isPlatformSuperAdmin) {
      return screens.map((s) => ({
        code: s.code,
        name: s.name,
        route: s.route,
        moduleCode: s.app_modules.code,
        moduleName: s.app_modules.name,
      }));
    }

    if (!orgId) return [];

    const allowed: AllowedNavScreen[] = [];
    for (const s of screens) {
      if (!s.required_permission_code) {
        allowed.push({
          code: s.code,
          name: s.name,
          route: s.route,
          moduleCode: s.app_modules.code,
          moduleName: s.app_modules.name,
        });
        continue;
      }
      const decision = await checkUserPermission(session.userId, orgId, s.required_permission_code, null);
      if (decision.allowed) {
        allowed.push({
          code: s.code,
          name: s.name,
          route: s.route,
          moduleCode: s.app_modules.code,
          moduleName: s.app_modules.name,
        });
      }
    }
    return allowed;
  },
);

// -----------------------------------------------------------------------------
// Registries: Modules, Screens, Permissions
// -----------------------------------------------------------------------------
export const listModulesAndScreensFn = createServerFn({ method: "GET" }).handler(async () => {
  await requireActiveSession();
  const prisma = getPrisma();
  const modules = await prisma.app_modules.findMany({
    where: { is_active: true },
    include: { app_screens: { where: { is_active: true }, orderBy: { sort_order: "asc" } } },
    orderBy: { sort_order: "asc" },
  });
  return modules;
});

export const listPermissionsFn = createServerFn({ method: "GET" }).handler(async () => {
  await requireActiveSession();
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
      });
      if (!existing) throw AppError.notFound("Active role assignment");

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
          metadata: { assignmentId: existing.id, roleId: existing.role_id },
          ...meta,
        },
        { db: tx },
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
    if (data.effect === "grant") {
      await assertCanDelegatePermissions(session, orgId, [data.permissionId]);
    }
    const prisma = getPrisma();
    const meta = getRequestMeta();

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
