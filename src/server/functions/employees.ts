import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { AppError } from "@/lib/errors";
import { getPrisma } from "@/server/db/client";
import { getSupabaseAdmin } from "@/server/supabase/admin";
import { createSupabaseAuthClient } from "@/server/supabase/auth-client";
import {
  checkUserPermission,
  evaluatePermission,
  requireActiveSession,
  requirePermission,
} from "@/server/auth/authorization";
import {
  assertCanAssignRole,
  assertCanDelegatePermissions,
  isOrgOwnerOrPlatformSuper,
  resolveActiveOrgId,
} from "@/server/auth/context";
import { getRequestMeta } from "@/server/auth/cookies";
import { logAuditEvent, logSecurityEvent } from "@/server/lib/audit";
import { getSiteOrigin, isNonProductionEnv, sendTransactionalEmail } from "@/server/lib/email";
import {
  buildEmployeeApprovalEmail,
  buildEmployeeInvitationEmail,
  buildEmployeePasswordResetEmail,
  buildEmployeeSetupLinkEmail,
} from "@/server/lib/email-templates";
import {
  generateTemporaryPassword,
  TEMP_PASSWORD_TTL_HOURS,
} from "@/server/lib/password-policy";
import { generateInvitationToken, hashInvitationToken } from "@/server/lib/security";
import {
  approveEmployeeSchema,
  assignBranchSchema,
  createEmployeeSchema,
  employeeStatusSchema,
  endBranchAssignmentSchema,
  invitationActionSchema,
  listEmployeesParamsSchema,
  listInvitationsParamsSchema,
  resendInvitationSchema,
  resetEmployeeMfaSchema,
  resetEmployeePasswordSchema,
  reviewRegistrationRequestSchema,
  updateEmployeeSchema,
  type RoleAssignmentInput,
} from "@/features/employees/schemas";
import type { PaginatedResult } from "@/types/api";

export interface EmployeeRow {
  id: string;
  userId: string | null;
  employeeNumber: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  jobTitle: string;
  departmentName: string | null;
  employmentType: string;
  primaryBranchId: string | null;
  primaryBranchName: string | null;
  branchCount: number;
  roles: Array<{ id: string; code: string; name: string; scopeType: string }>;
  status: string;
  approvalStatus: string;
  activationMethod: string;
  invitationStatus: string | null;
  invitationId: string | null;
  mfaEnrolled: boolean | null;
  mustChangePassword: boolean;
  hireDate: string | null;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface EmployeesSummary {
  total: number;
  active: number;
  pending: number;
  suspended: number;
  mfaPending: number;
}

export interface EmployeesListResult extends PaginatedResult<EmployeeRow> {
  summary: EmployeesSummary;
}

export interface EmployeeFormOptions {
  branches: Array<{ id: string; name: string; branchCode: string }>;
  departments: Array<{ id: string; name: string; code: string }>;
  jobTitles: Array<{ id: string; name: string; departmentId: string | null }>;
  roles: Array<{
    id: string;
    code: string;
    name: string;
    description: string | null;
    isSystem: boolean;
    permissionIds: string[];
    permissionCodes: string[];
  }>;
  permissions: Array<{
    id: string;
    code: string;
    description: string | null;
    moduleCode: string;
    moduleName: string;
    isSensitive: boolean;
  }>;
  passwordPolicy: { minLength: number; requireComplexity: boolean };
  invitationTtlHours: number;
}

async function allocateEmployeeNumber(
  orgId: string,
  peek: boolean,
  tx?: ReturnType<typeof getPrisma>,
): Promise<string> {
  const db = tx ?? getPrisma();
  const rows = await db.$queryRaw<Array<{ next_number: string }>>`
    SELECT app_security.next_employee_number(${orgId}::uuid, ${peek}) AS next_number
  `;
  return rows[0]?.next_number ?? "EMP-0001";
}

function normalizeRoleAssignments(
  roleAssignments: RoleAssignmentInput[],
  legacyRoleIds: string[],
  primaryBranchId: string,
): RoleAssignmentInput[] {
  if (roleAssignments.length > 0) {
    const seen = new Set<string>();
    const out: RoleAssignmentInput[] = [];
    for (const ra of roleAssignments) {
      const key = `${ra.roleId}:${ra.scopeType}:${ra.branchId ?? ""}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(ra);
    }
    return out;
  }
  return Array.from(new Set(legacyRoleIds)).map((roleId) => ({
    roleId,
    scopeType: "branch" as const,
    branchId: primaryBranchId,
  }));
}

async function checkEmployeeViewOrManagePermission(
  session: Awaited<ReturnType<typeof requireActiveSession>>,
  orgId: string,
): Promise<void> {
  if (session.isPlatformAdmin || session.isPlatformSuperAdmin) return;
  for (const code of ["employees.view", "employees.create", "employees.requests.review", "employees.invite"]) {
    const res = await checkUserPermission(session.userId, orgId, code, null);
    if (res.allowed) return;
  }
  throw AppError.forbidden();
}

export const getNextEmployeeNumberFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid().optional() }).strict().parse(input ?? {}),
  )
  .handler(async ({ data }): Promise<{ employeeNumber: string }> => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await checkEmployeeViewOrManagePermission(session, orgId);
    const employeeNumber = await allocateEmployeeNumber(orgId, true);
    return { employeeNumber };
  });

export const getEmployeeFormOptionsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid().optional() }).strict().parse(input ?? {}),
  )
  .handler(async ({ data }): Promise<EmployeeFormOptions> => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await checkEmployeeViewOrManagePermission(session, orgId);

    const prisma = getPrisma();
    const [branches, departments, jobTitles, roles, permissions, settings] = await Promise.all([
      prisma.branches.findMany({
        where: { organization_id: orgId, status: "active" },
        select: { id: true, name: true, branch_code: true },
        orderBy: { name: "asc" },
      }),
      prisma.departments.findMany({
        where: { organization_id: orgId, status: "active" },
        select: { id: true, name: true, code: true },
        orderBy: { name: "asc" },
      }),
      prisma.job_titles.findMany({
        where: { organization_id: orgId, status: "active" },
        select: { id: true, name: true, department_id: true },
        orderBy: { name: "asc" },
      }),
      prisma.roles.findMany({
        where: {
          is_active: true,
          is_assignable: true,
          OR: [{ organization_id: null }, { organization_id: orgId }],
          NOT: {
            AND: [
              { is_system: true },
              { code: { in: ["platform_super_admin", "platform_admin", "member"] } },
            ],
          },
        },
        include: {
          role_permissions: {
            include: { permissions: { select: { id: true, code: true } } },
          },
        },
        orderBy: [{ is_system: "desc" }, { name: "asc" }],
      }),
      prisma.permissions.findMany({
        where: { is_active: true },
        include: { app_modules: { select: { code: true, name: true } } },
        orderBy: { code: "asc" },
      }),
      prisma.organization_settings.findUnique({
        where: { organization_id: orgId },
        select: {
          password_min_length: true,
          password_require_complexity: true,
          invitation_ttl_hours: true,
        },
      }),
    ]);

    return {
      branches: branches.map((b) => ({ id: b.id, name: b.name, branchCode: b.branch_code })),
      departments: departments.map((d) => ({ id: d.id, name: d.name, code: d.code })),
      jobTitles: jobTitles.map((j) => ({ id: j.id, name: j.name, departmentId: j.department_id })),
      roles: roles.map((r) => ({
        id: r.id,
        code: r.code,
        name: r.name,
        description: r.description,
        isSystem: r.is_system,
        permissionIds: r.role_permissions.map((rp) => rp.permissions.id),
        permissionCodes: r.role_permissions.map((rp) => rp.permissions.code),
      })),
      permissions: permissions.map((p) => ({
        id: p.id,
        code: p.code,
        description: p.description,
        moduleCode: p.app_modules.code,
        moduleName: p.app_modules.name,
        isSensitive: p.is_sensitive,
      })),
      passwordPolicy: {
        minLength: settings?.password_min_length ?? 10,
        requireComplexity: settings?.password_require_complexity ?? true,
      },
      invitationTtlHours: settings?.invitation_ttl_hours ?? 168,
    };
  });

export const listEmployeesFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => listEmployeesParamsSchema.parse(input ?? {}))
  .handler(async ({ data }): Promise<EmployeesListResult> => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "employees.view", data.branchId ?? null);

    const canViewSensitive =
      session.isPlatformAdmin ||
      (await checkUserPermission(session.userId, orgId, "employees.view_sensitive", data.branchId ?? null))
        .allowed;

    const prisma = getPrisma();
    const now = new Date();

    const baseWhere = { organization_id: orgId };
    const where = {
      organization_id: orgId,
      ...(data.status ? { status: data.status } : {}),
      ...(data.approvalStatus ? { approval_status: data.approvalStatus } : {}),
      ...(data.branchId
        ? {
            OR: [
              { primary_branch_id: data.branchId },
              { employee_branch_assignments: { some: { branch_id: data.branchId, status: "active" } } },
            ],
          }
        : {}),
      ...(data.query
        ? {
            AND: [
              {
                OR: [
                  { employee_number: { contains: data.query, mode: "insensitive" as const } },
                  { job_title: { contains: data.query, mode: "insensitive" as const } },
                  { app_users: { full_name: { contains: data.query, mode: "insensitive" as const } } },
                  { app_users: { email: { contains: data.query, mode: "insensitive" as const } } },
                  { departments: { name: { contains: data.query, mode: "insensitive" as const } } },
                  {
                    user_invitations: {
                      some: {
                        OR: [
                          { invitee_full_name: { contains: data.query, mode: "insensitive" as const } },
                          { email: { contains: data.query, mode: "insensitive" as const } },
                        ],
                      },
                    },
                  },
                ],
              },
            ],
          }
        : {}),
    };

    const orderBy =
      data.sortBy === "employee_number"
        ? { employee_number: data.sortDir }
        : data.sortBy === "status"
          ? { status: data.sortDir }
          : data.sortBy === "hire_date"
            ? { hire_date: data.sortDir }
            : data.sortBy === "full_name"
              ? { app_users: { full_name: data.sortDir } }
              : { created_at: data.sortDir };

    const [rows, totalOrg, activeOrg, pendingOrg, suspendedOrg] = await Promise.all([
      prisma.employees.findMany({
        where,
        include: {
          app_users: {
            select: {
              id: true,
              full_name: true,
              email: true,
              phone: true,
              last_login_at: true,
              must_change_password: true,
            },
          },
          branches: { select: { id: true, name: true } },
          departments: { select: { name: true } },
          employee_branch_assignments: { where: { status: "active" }, select: { id: true } },
          user_invitations: {
            orderBy: { created_at: "desc" },
            take: 1,
            select: {
              id: true,
              status: true,
              expires_at: true,
              invitee_full_name: true,
              invitee_phone: true,
              email: true,
            },
          },
        },
        orderBy,
      }),
      prisma.employees.count({ where: baseWhere }),
      prisma.employees.count({ where: { ...baseWhere, status: "active" } }),
      prisma.employees.count({ where: { ...baseWhere, status: "pending" } }),
      prisma.employees.count({ where: { ...baseWhere, status: "suspended" } }),
    ]);

    const userIds = rows.map((e) => e.user_id).filter((id): id is string => Boolean(id));
    const [roleAssignments, verifiedFactors] = await Promise.all([
      userIds.length > 0
        ? prisma.user_role_assignments.findMany({
            where: {
              organization_id: orgId,
              user_id: { in: userIds },
              is_active: true,
              valid_from: { lte: now },
              OR: [{ valid_until: null }, { valid_until: { gt: now } }],
            },
            include: { roles: { select: { id: true, code: true, name: true } } },
          })
        : Promise.resolve([]),
      userIds.length > 0
        ? prisma.mfa_factors.findMany({
            where: { user_id: { in: userIds }, status: "verified", factor_type: "totp" },
            select: { user_id: true },
          })
        : Promise.resolve([]),
    ]);

    const mfaUserSet = new Set(verifiedFactors.map((f) => f.user_id));
    const rolesByUser = new Map<string, EmployeeRow["roles"]>();
    for (const ra of roleAssignments) {
      const list = rolesByUser.get(ra.user_id) ?? [];
      list.push({
        id: ra.roles.id,
        code: ra.roles.code,
        name: ra.roles.name,
        scopeType: ra.scope_type,
      });
      rolesByUser.set(ra.user_id, list);
    }

    const mappedAll: EmployeeRow[] = rows.map((e) => {
      const latestInvite = e.user_invitations[0] ?? null;
      const effectiveInviteStatus = latestInvite
        ? latestInvite.status === "pending" && latestInvite.expires_at.getTime() <= now.getTime()
          ? "expired"
          : latestInvite.status
        : null;
      const mfaEnrolled = e.user_id ? mfaUserSet.has(e.user_id) : null;
      return {
        id: e.id,
        userId: e.user_id,
        employeeNumber: e.employee_number,
        fullName:
          e.app_users?.full_name ?? latestInvite?.invitee_full_name ?? "(Pending invitation)",
        email: canViewSensitive
          ? (e.app_users?.email ?? latestInvite?.email ?? null)
          : null,
        phone: canViewSensitive
          ? (e.app_users?.phone ?? latestInvite?.invitee_phone ?? null)
          : null,
        jobTitle: e.job_title,
        departmentName: e.departments?.name ?? null,
        employmentType: e.employment_type,
        primaryBranchId: e.primary_branch_id,
        primaryBranchName: e.branches?.name ?? null,
        branchCount: e.employee_branch_assignments.length,
        roles: e.user_id ? (rolesByUser.get(e.user_id) ?? []) : [],
        status: e.status,
        approvalStatus: e.approval_status,
        activationMethod: e.activation_method,
        invitationStatus: effectiveInviteStatus,
        invitationId: latestInvite?.id ?? null,
        mfaEnrolled,
        mustChangePassword: Boolean(e.app_users?.must_change_password),
        hireDate: e.hire_date ? e.hire_date.toISOString().slice(0, 10) : null,
        lastLoginAt: e.app_users?.last_login_at ? e.app_users.last_login_at.toISOString() : null,
        createdAt: e.created_at.toISOString(),
      };
    });

    const filtered = mappedAll.filter((row) => {
      if (data.roleId && !row.roles.some((r) => r.id === data.roleId)) return false;
      if (data.invitationStatus && row.invitationStatus !== data.invitationStatus) return false;
      if (data.mfaStatus === "enrolled" && row.mfaEnrolled !== true) return false;
      if (data.mfaStatus === "not_enrolled" && row.mfaEnrolled === true) return false;
      return true;
    });

    const totalItems = filtered.length;
    const totalPages = Math.max(1, Math.ceil(totalItems / data.pageSize));
    const offset = (data.page - 1) * data.pageSize;
    const mfaPending = mappedAll.filter((r) => r.userId && r.status === "active" && !r.mfaEnrolled).length;

    return {
      items: filtered.slice(offset, offset + data.pageSize),
      summary: {
        total: totalOrg,
        active: activeOrg,
        pending: pendingOrg,
        suspended: suspendedOrg,
        mfaPending,
      },
      pagination: {
        page: data.page,
        pageSize: data.pageSize,
        totalItems,
        totalPages,
        hasNextPage: data.page < totalPages,
        hasPreviousPage: data.page > 1,
      },
    };
  });

export const getEmployeeDetailFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid().optional(),
        employeeId: z.string().uuid(),
        branchId: z.string().uuid().optional().nullable(),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "employees.view");

    const canViewSensitive =
      session.isPlatformAdmin ||
      (await checkUserPermission(session.userId, orgId, "employees.view_sensitive", null)).allowed;

    const prisma = getPrisma();
    const now = new Date();

    const employee = await prisma.employees.findFirst({
      where: { id: data.employeeId, organization_id: orgId },
      include: {
        app_users: {
          select: {
            id: true,
            email: true,
            full_name: true,
            display_name: true,
            phone: true,
            status: true,
            must_change_password: true,
            temp_password_expires_at: true,
            password_changed_at: true,
            last_login_at: true,
            last_seen_at: true,
          },
        },
        app_users_employees_approved_byToapp_users: { select: { full_name: true } },
        branches: { select: { id: true, name: true, branch_code: true } },
        departments: { select: { id: true, name: true, code: true } },
        job_titles: { select: { id: true, name: true } },
        employee_branch_assignments: {
          include: {
            branches: { select: { id: true, name: true, branch_code: true, status: true } },
            app_users: { select: { full_name: true } },
          },
          orderBy: [{ status: "asc" }, { is_primary: "desc" }, { created_at: "desc" }],
        },
        user_invitations: {
          include: {
            app_users_user_invitations_invited_byToapp_users: { select: { full_name: true } },
            app_users_user_invitations_last_resent_byToapp_users: { select: { full_name: true } },
          },
          orderBy: { created_at: "desc" },
        },
        employee_status_history: {
          include: { app_users: { select: { full_name: true } } },
          orderBy: { created_at: "desc" },
          take: 30,
        },
      },
    });

    if (!employee) throw AppError.notFound("Employee");

    const userId = employee.user_id;
    const latestInvite = employee.user_invitations[0] ?? null;

    const [
      membership,
      org,
      roleAssignments,
      overrides,
      allPermissions,
      mfaFactors,
      auditLogs,
      securityEvents,
    ] = await Promise.all([
      userId
        ? prisma.organization_memberships.findUnique({
            where: { organization_id_user_id: { organization_id: orgId, user_id: userId } },
            select: { status: true, membership_type: true, joined_at: true },
          })
        : Promise.resolve(null),
      prisma.organizations.findUnique({
        where: { id: orgId },
        select: { status: true },
      }),
      userId
        ? prisma.user_role_assignments.findMany({
            where: { organization_id: orgId, user_id: userId, is_active: true },
            include: {
              roles: {
                include: {
                  role_permissions: {
                    include: { permissions: { select: { id: true, code: true, is_sensitive: true } } },
                  },
                },
              },
              branches: { select: { id: true, name: true } },
            },
            orderBy: { created_at: "desc" },
          })
        : Promise.resolve([]),
      userId
        ? prisma.user_permission_overrides.findMany({
            where: { organization_id: orgId, user_id: userId, revoked_at: null },
            include: {
              permissions: { select: { id: true, code: true, description: true, is_sensitive: true } },
              branches: { select: { id: true, name: true } },
              app_users_user_permission_overrides_granted_byToapp_users: {
                select: { full_name: true },
              },
            },
            orderBy: { created_at: "desc" },
          })
        : Promise.resolve([]),
      prisma.permissions.findMany({
        where: { is_active: true },
        include: { app_modules: { select: { code: true, name: true } } },
        orderBy: { code: "asc" },
      }),
      userId
        ? prisma.mfa_factors.findMany({
            where: { user_id: userId },
            select: { id: true, friendly_name: true, factor_type: true, status: true, created_at: true },
          })
        : Promise.resolve([]),
      prisma.audit_logs.findMany({
        where: {
          organization_id: orgId,
          OR: [
            { entity_id: employee.id },
            ...(userId ? [{ entity_id: userId }] : []),
          ],
        },
        include: {
          app_users: { select: { full_name: true, email: true } },
          audit_log_changes: true,
        },
        orderBy: { created_at: "desc" },
        take: 40,
      }),
      userId
        ? prisma.security_events.findMany({
            where: {
              organization_id: orgId,
              OR: [{ target_user_id: userId }, { actor_user_id: userId }],
            },
            orderBy: { created_at: "desc" },
            take: 30,
          })
        : Promise.resolve([]),
    ]);

    const evalBranchId = data.branchId ?? employee.primary_branch_id ?? null;
    const inheritedSet = new Set<string>();
    for (const ra of roleAssignments) {
      if (!ra.roles.is_active) continue;
      for (const rp of ra.roles.role_permissions) {
        inheritedSet.add(rp.permissions.code);
      }
    }

    const effectivePermissions = allPermissions.map((p) => {
      if (!userId) {
        return {
          code: p.code,
          description: p.description,
          moduleCode: p.app_modules.code,
          moduleName: p.app_modules.name,
          isSensitive: p.is_sensitive,
          inherited: false,
          overrideEffect: null as "grant" | "deny" | null,
          allowed: false,
          source: "unauthenticated" as const,
          reason: "Account not yet activated.",
        };
      }
      const decision = evaluatePermission({
        isAuthenticated: true,
        userStatus: (employee.app_users?.status ?? "deactivated") as "pending" | "active" | "suspended" | "deactivated",
        organizationStatus: (org?.status ?? "archived") as "pending_setup" | "active" | "suspended" | "archived",
        membershipStatus: (membership?.status ?? "revoked") as "pending" | "active" | "suspended" | "revoked",
        permissionCode: p.code,
        permissionIsActive: p.is_active,
        branchId: evalBranchId,
        branchIsActive: true,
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
        branchAssignments: employee.employee_branch_assignments.map((ba) => ({
          branchId: ba.branch_id,
          status: ba.status as "pending" | "active" | "inactive",
          assignedFrom: ba.assigned_from,
          assignedUntil: ba.assigned_until,
          branchIsActive: ba.branches.status === "active",
        })),
        now,
      });

      const matchingOverride = overrides.find(
        (o) =>
          o.permissions.code === p.code &&
          (!o.expires_at || o.expires_at > now) &&
          (o.scope_type === "organization" || o.branch_id === evalBranchId),
      );
      return {
        code: p.code,
        description: p.description,
        moduleCode: p.app_modules.code,
        moduleName: p.app_modules.name,
        isSensitive: p.is_sensitive,
        inherited: inheritedSet.has(p.code),
        overrideEffect: (matchingOverride?.effect as "grant" | "deny" | undefined) ?? null,
        allowed: decision.allowed,
        source: decision.source,
        reason: decision.reason,
      };
    });

    const verifiedMfaFactors = mfaFactors.filter((f) => f.status === "verified" && f.factor_type === "totp");

    return {
      profile: {
        id: employee.id,
        userId: employee.user_id,
        employeeNumber: employee.employee_number,
        fullName:
          employee.app_users?.full_name ?? latestInvite?.invitee_full_name ?? "(Pending invitation)",
        email: canViewSensitive
          ? (employee.app_users?.email ?? latestInvite?.email ?? null)
          : null,
        phone: canViewSensitive
          ? (employee.app_users?.phone ?? latestInvite?.invitee_phone ?? null)
          : null,
        jobTitle: employee.job_title,
        jobTitleId: employee.job_title_id,
        departmentId: employee.department_id,
        departmentName: employee.departments?.name ?? null,
        employmentType: employee.employment_type,
        primaryBranchId: employee.primary_branch_id,
        primaryBranchName: employee.branches?.name ?? null,
        hireDate: employee.hire_date ? employee.hire_date.toISOString().slice(0, 10) : null,
        terminationDate: employee.termination_date
          ? employee.termination_date.toISOString().slice(0, 10)
          : null,
        terminationReason: employee.termination_reason,
        notes: employee.notes,
        status: employee.status,
        approvalStatus: employee.approval_status,
        approvedByName: employee.app_users_employees_approved_byToapp_users?.full_name ?? null,
        approvedAt: employee.approved_at ? employee.approved_at.toISOString() : null,
        approvalNotes: employee.approval_notes,
        activationMethod: employee.activation_method,
        createdAt: employee.created_at.toISOString(),
      },
      security: {
        accountStatus: employee.app_users?.status ?? "pending",
        membershipStatus: membership?.status ?? "pending",
        membershipType: membership?.membership_type ?? "employee",
        mustChangePassword: Boolean(employee.app_users?.must_change_password),
        tempPasswordExpiresAt: employee.app_users?.temp_password_expires_at
          ? employee.app_users.temp_password_expires_at.toISOString()
          : null,
        passwordChangedAt: employee.app_users?.password_changed_at
          ? employee.app_users.password_changed_at.toISOString()
          : null,
        lastLoginAt: employee.app_users?.last_login_at
          ? employee.app_users.last_login_at.toISOString()
          : null,
        mfaEnrolled: verifiedMfaFactors.length > 0,
        mfaFactors: mfaFactors.map((f) => ({
          id: f.id,
          friendlyName: f.friendly_name,
          factorType: f.factor_type,
          status: f.status,
          createdAt: f.created_at.toISOString(),
        })),
      },
      branchAssignments: employee.employee_branch_assignments.map((ba) => ({
        id: ba.id,
        branchId: ba.branch_id,
        branchName: ba.branches.name,
        branchCode: ba.branches.branch_code,
        isPrimary: ba.is_primary,
        status: ba.status,
        assignedFrom: ba.assigned_from.toISOString(),
        assignedUntil: ba.assigned_until ? ba.assigned_until.toISOString() : null,
        assignedByName: ba.app_users?.full_name ?? null,
      })),
      roleAssignments: roleAssignments.map((ra) => ({
        id: ra.id,
        roleId: ra.role_id,
        roleCode: ra.roles.code,
        roleName: ra.roles.name,
        isSystem: ra.roles.is_system,
        scopeType: ra.scope_type,
        branchId: ra.branch_id,
        branchName: ra.branches?.name ?? null,
        assignedAt: ra.created_at.toISOString(),
        permissionCodes: ra.roles.role_permissions.map((rp) => rp.permissions.code),
      })),
      overrides: overrides.map((o) => ({
        id: o.id,
        permissionId: o.permission_id,
        permissionCode: o.permissions.code,
        permissionDescription: o.permissions.description,
        isSensitive: o.permissions.is_sensitive,
        effect: o.effect,
        scopeType: o.scope_type,
        branchId: o.branch_id,
        branchName: o.branches?.name ?? null,
        reason: o.reason,
        expiresAt: o.expires_at ? o.expires_at.toISOString() : null,
        grantedByName: o.app_users_user_permission_overrides_granted_byToapp_users?.full_name ?? null,
        createdAt: o.created_at.toISOString(),
      })),
      effectivePermissions,
      invitations: employee.user_invitations.map((inv) => ({
        id: inv.id,
        email: canViewSensitive ? inv.email : "(masked)",
        status:
          inv.status === "pending" && inv.expires_at.getTime() <= now.getTime()
            ? "expired"
            : inv.status,
        expiresAt: inv.expires_at.toISOString(),
        acceptedAt: inv.accepted_at ? inv.accepted_at.toISOString() : null,
        revokedAt: inv.revoked_at ? inv.revoked_at.toISOString() : null,
        resendCount: inv.resend_count,
        lastResentAt: inv.last_resent_at ? inv.last_resent_at.toISOString() : null,
        emailDeliveryStatus: inv.email_delivery_status,
        emailSentAt: inv.email_sent_at ? inv.email_sent_at.toISOString() : null,
        emailLastError: inv.email_last_error,
        invitedByName: inv.app_users_user_invitations_invited_byToapp_users.full_name,
        createdAt: inv.created_at.toISOString(),
      })),
      statusHistory: employee.employee_status_history.map((h) => ({
        id: h.id,
        fromStatus: h.from_status,
        toStatus: h.to_status,
        reason: h.reason,
        actorName: h.app_users?.full_name ?? null,
        createdAt: h.created_at.toISOString(),
      })),
      auditLogs: auditLogs.map((a) => ({
        id: a.id,
        action: a.action,
        entityType: a.entity_type,
        actorName: a.app_users?.full_name ?? "System",
        createdAt: a.created_at.toISOString(),
        changes: a.audit_log_changes.map((c) => ({
          fieldName: c.field_name,
          oldValue: c.old_value,
          newValue: c.new_value,
        })),
      })),
      securityEvents: securityEvents.map((s) => ({
        id: s.id,
        eventType: s.event_type,
        severity: s.severity,
        metadata: s.metadata,
        createdAt: s.created_at.toISOString(),
      })),
    };
  });

/**
 * Create employee via:
 *  - Flow A (`invite`): pending employee + hashed CSPRNG token + email via `send-email`
 *  - Flow B (`email_setup_link` | `temp_password`): admin-created Supabase Auth account,
 *    optional Save as Pending Approval, scoped roles, optional overrides, mandatory
 *    first-login password change & MFA enforcement.
 */
export const createEmployeeFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => createEmployeeSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "employees.create", data.primaryBranchId);

    const activationMethod =
      data.activationMethod ??
      (data.onboardingMode === "invite" ? "invite" : "email_setup_link");
    const isInvite = activationMethod === "invite";

    if (isInvite) {
      await requirePermission(session, orgId, "employees.invite", data.primaryBranchId);
    }

    const normalizedRoles = normalizeRoleAssignments(
      data.roleAssignments,
      data.roleIds,
      data.primaryBranchId,
    );

    if (normalizedRoles.length > 0) {
      await requirePermission(session, orgId, "employees.roles.assign");
      const uniqueRoleIds = Array.from(new Set(normalizedRoles.map((r) => r.roleId)));
      for (const roleId of uniqueRoleIds) {
        await assertCanAssignRole(session, orgId, roleId);
      }
    }

    if (data.permissionOverrides.length > 0) {
      await requirePermission(session, orgId, "permissions.override");
      await assertCanDelegatePermissions(
        session,
        orgId,
        data.permissionOverrides.map((o) => o.permissionId),
      );
    }

    const prisma = getPrisma();
    const meta = getRequestMeta();
    const branchIds = Array.from(
      new Set([
        data.primaryBranchId,
        ...data.additionalBranchIds,
        ...normalizedRoles.map((r) => r.branchId).filter((b): b is string => Boolean(b)),
        ...data.permissionOverrides.map((o) => o.branchId).filter((b): b is string => Boolean(b)),
      ]),
    );

    const [validBranches, orgInfo, orgSettings] = await Promise.all([
      prisma.branches.count({
        where: { organization_id: orgId, id: { in: branchIds }, status: "active" },
      }),
      prisma.organizations.findUnique({
        where: { id: orgId },
        select: { name: true, email: true },
      }),
      prisma.organization_settings.findUnique({
        where: { organization_id: orgId },
        select: {
          invitation_ttl_hours: true,
          password_min_length: true,
          password_require_complexity: true,
          default_locale: true,
        },
      }),
    ]);

    if (validBranches !== branchIds.length) {
      throw AppError.validation("One or more selected branches do not belong to this organization.");
    }

    if (isInvite) {
      const existingPending = await prisma.user_invitations.findFirst({
        where: {
          organization_id: orgId,
          email: data.email,
          invitation_type: "employee",
          status: "pending",
          expires_at: { gt: new Date() },
        },
        select: { id: true },
      });
      if (existingPending) {
        throw AppError.conflict(
          "An active pending invitation already exists for this email address. Resend or revoke it instead.",
        );
      }
    }

    const resolvedEmployeeNumber = data.employeeNumber?.trim()
      ? data.employeeNumber.trim()
      : await allocateEmployeeNumber(orgId, false);

    const dup = await prisma.employees.findUnique({
      where: {
        organization_id_employee_number: {
          organization_id: orgId,
          employee_number: resolvedEmployeeNumber,
        },
      },
      select: { id: true },
    });
    if (dup) {
      throw AppError.conflict(`Employee number '${resolvedEmployeeNumber}' already exists.`);
    }

    const ttlHours = orgSettings?.invitation_ttl_hours ?? 168;
    const locale: "en" | "ar" = orgSettings?.default_locale === "ar" ? "ar" : "en";
    const orgName = orgInfo?.name ?? "Gym Management";
    const supportEmail = process.env.EMAIL_SUPPORT_ADDRESS?.trim() || orgInfo?.email || null;
    const siteOrigin = getSiteOrigin();

    // Flow B: Admin-created Auth account
    let linkedUserId: string | null = null;
    let oneTimeTempPassword: string | null = null;
    let setupLinkUrl: string | null = null;
    let tempPasswordExpiresAt: Date | null = null;

    if (!isInvite) {
      const admin = getSupabaseAdmin();
      if (activationMethod === "temp_password") {
        oneTimeTempPassword = generateTemporaryPassword({
          minLength: orgSettings?.password_min_length ?? 10,
          requireComplexity: orgSettings?.password_require_complexity ?? true,
        });
        tempPasswordExpiresAt = new Date(Date.now() + TEMP_PASSWORD_TTL_HOURS * 3600_000);
      }

      const { data: created, error } = await admin.auth.admin.createUser({
        email: data.email,
        ...(oneTimeTempPassword ? { password: oneTimeTempPassword } : {}),
        email_confirm: activationMethod === "temp_password",
        user_metadata: { full_name: data.fullName },
      });
      if (error || !created.user) {
        throw AppError.conflict(
          "Unable to create a new auth account for this email. Use Invitation onboarding instead.",
        );
      }
      linkedUserId = created.user.id;

      if (activationMethod === "email_setup_link") {
        const { data: linkData, error: linkErr } = await admin.auth.admin.generateLink({
          type: "recovery",
          email: data.email,
          options: { redirectTo: `${siteOrigin}/reset-password` },
        });
        if (!linkErr && linkData?.properties?.action_link) {
          setupLinkUrl = linkData.properties.action_link;
        }
      }
    }

    const rawInviteToken = isInvite ? generateInvitationToken() : null;
    const tokenHash = rawInviteToken ? hashInvitationToken(rawInviteToken) : null;
    const inviteExpiresAt = new Date(Date.now() + ttlHours * 3600_000);
    const shouldStartPending = isInvite || data.saveAsPendingApproval;

    const txResult = await prisma.$transaction(async (tx) => {
      const now = new Date();
      const employee = await tx.employees.create({
        data: {
          organization_id: orgId,
          user_id: linkedUserId,
          employee_number: resolvedEmployeeNumber,
          primary_branch_id: data.primaryBranchId,
          department_id: data.departmentId ?? null,
          job_title_id: data.jobTitleId ?? null,
          job_title: data.jobTitle,
          employment_type: data.employmentType,
          hire_date: data.hireDate ? new Date(data.hireDate) : null,
          notes: data.notes ?? null,
          status: shouldStartPending ? "pending" : "active",
          approval_status: shouldStartPending ? "pending" : "approved",
          approved_by: shouldStartPending ? null : session.userId,
          approved_at: shouldStartPending ? null : now,
          activation_method: activationMethod,
          created_by: session.userId,
        },
      });

      for (const branchId of branchIds) {
        await tx.employee_branch_assignments.create({
          data: {
            organization_id: orgId,
            employee_id: employee.id,
            branch_id: branchId,
            is_primary: branchId === data.primaryBranchId,
            status: shouldStartPending ? "pending" : "active",
            assigned_by: session.userId,
          },
        });
      }

      await tx.employee_status_history.create({
        data: {
          organization_id: orgId,
          employee_id: employee.id,
          from_status: null,
          to_status: employee.status,
          reason: `Created via ${activationMethod}`,
          actor_user_id: session.userId,
          metadata: { activationMethod, saveAsPendingApproval: data.saveAsPendingApproval },
        },
      });

      let invitationId: string | null = null;

      if (!isInvite && linkedUserId) {
        await tx.app_users.updateMany({
          where: { id: linkedUserId },
          data: {
            ...(data.phone ? { phone: data.phone } : {}),
            must_change_password: true,
            temp_password_expires_at: tempPasswordExpiresAt,
          },
        });

        const membership = await tx.organization_memberships.findUnique({
          where: { organization_id_user_id: { organization_id: orgId, user_id: linkedUserId } },
        });
        if (!membership) {
          await tx.organization_memberships.create({
            data: {
              organization_id: orgId,
              user_id: linkedUserId,
              membership_type: "employee",
              status: data.saveAsPendingApproval ? "pending" : "active",
              joined_at: data.saveAsPendingApproval ? null : now,
            },
          });
        } else if (membership.membership_type === "member") {
          await tx.organization_memberships.update({
            where: { id: membership.id },
            data: {
              membership_type: "both",
              status: data.saveAsPendingApproval ? membership.status : "active",
            },
          });
        }

        for (const ra of normalizedRoles) {
          await tx.user_role_assignments.create({
            data: {
              organization_id: orgId,
              user_id: linkedUserId,
              role_id: ra.roleId,
              scope_type: ra.scopeType,
              branch_id: ra.scopeType === "branch" ? (ra.branchId ?? null) : null,
              assigned_by: session.userId,
              is_active: true,
            },
          });
          await logSecurityEvent(
            {
              organizationId: orgId,
              actorUserId: session.userId,
              targetUserId: linkedUserId,
              eventType: "role_assigned",
              severity: "info",
              metadata: { roleId: ra.roleId, scopeType: ra.scopeType, branchId: ra.branchId ?? null },
              ...meta,
            },
            { db: tx },
          );
        }

        for (const ov of data.permissionOverrides) {
          await tx.user_permission_overrides.create({
            data: {
              organization_id: orgId,
              user_id: linkedUserId,
              permission_id: ov.permissionId,
              effect: ov.effect,
              scope_type: ov.scopeType,
              branch_id: ov.scopeType === "branch" ? (ov.branchId ?? null) : null,
              reason: ov.reason,
              expires_at: ov.expiresAt ? new Date(ov.expiresAt) : null,
              granted_by: session.userId,
            },
          });
        }

        if (activationMethod === "temp_password") {
          await logSecurityEvent(
            {
              organizationId: orgId,
              actorUserId: session.userId,
              targetUserId: linkedUserId,
              eventType: "temp_password_issued",
              severity: "medium",
              metadata: {
                employeeId: employee.id,
                expiresAt: tempPasswordExpiresAt?.toISOString() ?? null,
              },
              ...meta,
            },
            { db: tx },
          );
        }
      } else if (tokenHash) {
        const inv = await tx.user_invitations.create({
          data: {
            organization_id: orgId,
            email: data.email,
            invitee_full_name: data.fullName,
            invitee_phone: data.phone ?? null,
            invitation_message: data.invitationMessage ?? null,
            invitation_type: "employee",
            employee_id: employee.id,
            intended_role_ids: Array.from(new Set(normalizedRoles.map((r) => r.roleId))),
            intended_branch_ids: branchIds,
            intended_role_assignments: normalizedRoles,
            intended_permission_overrides: data.permissionOverrides,
            invited_by: session.userId,
            token_hash: tokenHash,
            expires_at: inviteExpiresAt,
            status: "pending",
            email_delivery_status: "pending",
          },
        });
        invitationId = inv.id;

        await logSecurityEvent(
          {
            organizationId: orgId,
            actorUserId: session.userId,
            eventType: "invitation_created",
            severity: "info",
            metadata: { invitationType: "employee", employeeId: employee.id, invitationId: inv.id },
            ...meta,
          },
          { db: tx },
        );
      }

      await logAuditEvent(
        {
          organizationId: orgId,
          branchId: data.primaryBranchId,
          actorUserId: session.userId,
          action: `employee.created_${activationMethod}`,
          entityType: "employee",
          entityId: employee.id,
          ...meta,
          changes: [
            { fieldName: "employee_number", newValue: resolvedEmployeeNumber },
            { fieldName: "status", newValue: employee.status },
            { fieldName: "approval_status", newValue: employee.approval_status },
            { fieldName: "activation_method", newValue: activationMethod },
          ],
        },
        tx,
      );

      return {
        employeeId: employee.id,
        employeeNumber: resolvedEmployeeNumber,
        status: employee.status,
        approvalStatus: employee.approval_status,
        invitationId,
      };
    });

    // Deliver transactional emails OUTSIDE the DB transaction (never roll back on SMTP outage)
    let emailDelivered = false;
    let emailError: string | null = null;

    if (isInvite && rawInviteToken && txResult.invitationId) {
      const acceptUrl = `${siteOrigin}/invitations/accept?token=${rawInviteToken}`;
      const rendered = buildEmployeeInvitationEmail({
        orgName,
        inviteeName: data.fullName,
        inviterName: session.fullName,
        acceptUrl,
        expiresAt: inviteExpiresAt,
        message: data.invitationMessage,
        supportEmail,
        locale,
      });
      const sent = await sendTransactionalEmail({ to: data.email, ...rendered });
      emailDelivered = sent.ok;
      emailError = sent.ok ? null : sent.error;

      await prisma.user_invitations.update({
        where: { id: txResult.invitationId },
        data: {
          email_delivery_status: sent.ok ? "sent" : "failed",
          email_sent_at: sent.ok ? new Date() : null,
          email_last_error: sent.ok ? null : sent.error.slice(0, 500),
          email_message_id: sent.ok ? sent.messageId : null,
        },
      });
    } else if (activationMethod === "email_setup_link" && setupLinkUrl) {
      const rendered = buildEmployeeSetupLinkEmail({
        orgName,
        fullName: data.fullName,
        setupUrl: setupLinkUrl,
        supportEmail,
        locale,
      });
      const sent = await sendTransactionalEmail({ to: data.email, ...rendered });
      emailDelivered = sent.ok;
      emailError = sent.ok ? null : sent.error;
    }

    const exposeFallbackLink = !emailDelivered || isNonProductionEnv();

    return {
      employeeId: txResult.employeeId,
      employeeNumber: txResult.employeeNumber,
      status: txResult.status,
      approvalStatus: txResult.approvalStatus,
      activationMethod,
      emailDelivered,
      emailError,
      invitationPath:
        isInvite && rawInviteToken && exposeFallbackLink
          ? `/invitations/accept?token=${rawInviteToken}`
          : null,
      setupLink:
        activationMethod === "email_setup_link" && setupLinkUrl && exposeFallbackLink
          ? setupLinkUrl
          : null,
      // Returned ONCE; NEVER persisted in DB, logged, or emailed
      temporaryPassword: oneTimeTempPassword,
      tempPasswordExpiresAt: tempPasswordExpiresAt ? tempPasswordExpiresAt.toISOString() : null,
    };
  });

export const approveEmployeeFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => approveEmployeeSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "employees.requests.review");
    const prisma = getPrisma();
    const meta = getRequestMeta();

    const approved = await prisma.$transaction(async (tx) => {
      const existing = await tx.employees.findFirst({
        where: { id: data.employeeId, organization_id: orgId },
        include: { app_users: { select: { full_name: true, email: true, preferred_locale: true } } },
      });
      if (!existing) throw AppError.notFound("Employee");
      if (existing.approval_status === "approved" && existing.status === "active") {
        throw AppError.conflict("Employee is already approved and active.");
      }
      if (!existing.user_id) {
        throw AppError.validation(
          "Employee has not activated their account yet. Wait for invitation acceptance before approving.",
        );
      }
      if (existing.user_id === session.userId && !session.isPlatformSuperAdmin) {
        await logSecurityEvent(
          {
            organizationId: orgId,
            actorUserId: session.userId,
            targetUserId: existing.user_id,
            eventType: "self_approval_attempt",
            severity: "high",
            metadata: { entityType: "employee", employeeId: existing.id },
            ...meta,
          },
          { db: tx },
        );
        throw AppError.forbidden("You cannot approve your own employee record.");
      }

      const now = new Date();
      await tx.employees.update({
        where: { id: existing.id },
        data: {
          approval_status: "approved",
          approved_by: session.userId,
          approved_at: now,
          approval_notes: data.approvalNotes ?? null,
          status: "active",
        },
      });
      await tx.employee_branch_assignments.updateMany({
        where: { organization_id: orgId, employee_id: existing.id, status: "pending" },
        data: { status: "active" },
      });
      await tx.organization_memberships.updateMany({
        where: { organization_id: orgId, user_id: existing.user_id, status: "pending" },
        data: { status: "active", joined_at: now },
      });
      await tx.employee_status_history.create({
        data: {
          organization_id: orgId,
          employee_id: existing.id,
          from_status: existing.status,
          to_status: "active",
          reason: data.approvalNotes ?? "Approved by administrator",
          actor_user_id: session.userId,
        },
      });

      await logAuditEvent(
        {
          organizationId: orgId,
          branchId: existing.primary_branch_id,
          actorUserId: session.userId,
          action: "employee.approved",
          entityType: "employee",
          entityId: existing.id,
          ...meta,
          changes: [
            { fieldName: "approval_status", oldValue: existing.approval_status, newValue: "approved" },
            { fieldName: "status", oldValue: existing.status, newValue: "active" },
          ],
        },
        tx,
      );
      await logSecurityEvent(
        {
          organizationId: orgId,
          actorUserId: session.userId,
          targetUserId: existing.user_id,
          eventType: "employee_approved",
          severity: "info",
          metadata: { employeeId: existing.id },
          ...meta,
        },
        { db: tx },
      );

      return existing;
    });

    if (approved.app_users?.email) {
      const org = await prisma.organizations.findUnique({
        where: { id: orgId },
        select: { name: true, email: true },
      });
      const rendered = buildEmployeeApprovalEmail({
        orgName: org?.name ?? "Gym Management",
        fullName: approved.app_users.full_name,
        decision: "approved",
        loginUrl: `${getSiteOrigin()}/login`,
        supportEmail: process.env.EMAIL_SUPPORT_ADDRESS?.trim() || org?.email || null,
        locale: approved.app_users.preferred_locale === "ar" ? "ar" : "en",
      });
      await sendTransactionalEmail({ to: approved.app_users.email, ...rendered });
    }

    return { ok: true, employeeId: approved.id };
  });

export const updateEmployeeFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => updateEmployeeSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "employees.update");
    const prisma = getPrisma();
    const meta = getRequestMeta();

    return prisma.$transaction(async (tx) => {
      const existing = await tx.employees.findFirst({
        where: { id: data.employeeId, organization_id: orgId },
        include: { app_users: { select: { id: true, full_name: true, phone: true } } },
      });
      if (!existing) throw AppError.notFound("Employee");

      const updated = await tx.employees.update({
        where: { id: data.employeeId },
        data: {
          job_title: data.jobTitle,
          job_title_id: data.jobTitleId ?? existing.job_title_id,
          department_id: data.departmentId !== undefined ? data.departmentId : existing.department_id,
          employment_type: data.employmentType,
          hire_date: data.hireDate ? new Date(data.hireDate) : existing.hire_date,
          notes: data.notes !== undefined ? data.notes : existing.notes,
        },
      });

      const changes: Array<{ fieldName: string; oldValue: string | null; newValue: string | null }> = [];
      if (existing.job_title !== updated.job_title) {
        changes.push({ fieldName: "job_title", oldValue: existing.job_title, newValue: updated.job_title });
      }
      if (existing.employment_type !== updated.employment_type) {
        changes.push({
          fieldName: "employment_type",
          oldValue: existing.employment_type,
          newValue: updated.employment_type,
        });
      }
      if (existing.department_id !== updated.department_id) {
        changes.push({
          fieldName: "department_id",
          oldValue: existing.department_id,
          newValue: updated.department_id,
        });
      }

      if (existing.user_id && (data.fullName !== undefined || data.phone !== undefined)) {
        await tx.app_users.update({
          where: { id: existing.user_id },
          data: {
            ...(data.fullName ? { full_name: data.fullName } : {}),
            ...(data.phone !== undefined ? { phone: data.phone } : {}),
          },
        });
        if (data.phone !== undefined && existing.app_users?.phone !== data.phone) {
          changes.push({ fieldName: "phone", oldValue: existing.app_users?.phone ?? null, newValue: data.phone });
        }
      }

      await logAuditEvent(
        {
          organizationId: orgId,
          branchId: updated.primary_branch_id,
          actorUserId: session.userId,
          action: "employee.updated",
          entityType: "employee",
          entityId: updated.id,
          ...meta,
          changes,
        },
        tx,
      );
      return { id: updated.id };
    });
  });

export const setEmployeeStatusFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => employeeStatusSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const requiredPerm = data.status === "terminated" ? "employees.terminate" : "employees.suspend";
    await requirePermission(session, orgId, requiredPerm);
    const meta = getRequestMeta();
    const prisma = getPrisma();

    return prisma.$transaction(async (tx) => {
      const existing = await tx.employees.findFirst({ where: { id: data.employeeId, organization_id: orgId } });
      if (!existing) throw AppError.notFound("Employee");
      if (existing.status === "terminated") {
        throw AppError.conflict("Terminated employees cannot be modified.");
      }

      const todayIso = new Date().toISOString().slice(0, 10);
      const hireDateIso = existing.hire_date ? existing.hire_date.toISOString().slice(0, 10) : null;
      const previousTerminationDateIso = existing.termination_date
        ? existing.termination_date.toISOString().slice(0, 10)
        : null;

      let terminationDate: Date | null = null;
      let terminationDateIso: string | null = null;
      if (data.status === "terminated") {
        terminationDateIso = data.terminationDate ?? todayIso;
        if (hireDateIso && terminationDateIso < hireDateIso) {
          throw AppError.validation(
            `Termination date (${terminationDateIso}) cannot be earlier than hire date (${hireDateIso}).`,
          );
        }
        terminationDate = new Date(terminationDateIso);
      }

      await tx.employees.update({
        where: { id: existing.id },
        data: {
          status: data.status,
          termination_date: terminationDate,
          termination_reason: data.status === "terminated" ? data.reason : existing.termination_reason,
        },
      });

      await tx.employee_status_history.create({
        data: {
          organization_id: orgId,
          employee_id: existing.id,
          from_status: existing.status,
          to_status: data.status,
          reason: data.reason,
          actor_user_id: session.userId,
        },
      });

      if (data.status === "terminated") {
        const now = new Date();
        await tx.employee_branch_assignments.updateMany({
          where: {
            organization_id: orgId,
            employee_id: existing.id,
            status: { in: ["pending", "active"] },
          },
          data: { status: "inactive", assigned_until: now },
        });

        const revokedInvitations = await tx.user_invitations.updateMany({
          where: {
            organization_id: orgId,
            employee_id: existing.id,
            status: "pending",
          },
          data: {
            status: "revoked",
            revoked_at: now,
            revoked_by: session.userId,
          },
        });

        if (existing.user_id) {
          const memberRole = await tx.roles.findFirst({
            where: { code: "member", is_system: true, organization_id: null },
            select: { id: true },
          });
          await tx.user_role_assignments.updateMany({
            where: {
              organization_id: orgId,
              user_id: existing.user_id,
              is_active: true,
              ...(memberRole ? { role_id: { not: memberRole.id } } : {}),
            },
            data: { is_active: false, revoked_at: now, revoked_by: session.userId },
          });

          const membership = await tx.organization_memberships.findUnique({
            where: { organization_id_user_id: { organization_id: orgId, user_id: existing.user_id } },
          });
          if (membership) {
            if (membership.membership_type === "both") {
              await tx.organization_memberships.update({
                where: { id: membership.id },
                data: { membership_type: "member" },
              });
            } else {
              await tx.organization_memberships.update({
                where: { id: membership.id },
                data: { status: "revoked", status_reason: data.reason },
              });
            }
          }
        }

        if (revokedInvitations.count > 0) {
          await logSecurityEvent(
            {
              organizationId: orgId,
              actorUserId: session.userId,
              eventType: "invitation_revoked",
              severity: "low",
              metadata: {
                employeeId: existing.id,
                reason: "employee_terminated",
                count: revokedInvitations.count,
              },
              ...meta,
            },
            { db: tx },
          );
        }
      }

      const auditChanges: Array<{ fieldName: string; oldValue: string | null; newValue: string | null }> = [
        { fieldName: "status", oldValue: existing.status, newValue: data.status },
      ];
      if (data.status === "terminated") {
        auditChanges.push({
          fieldName: "termination_date",
          oldValue: previousTerminationDateIso,
          newValue: terminationDateIso,
        });
      }

      await logAuditEvent(
        {
          organizationId: orgId,
          branchId: existing.primary_branch_id,
          actorUserId: session.userId,
          action: `employee.status_${data.status}`,
          entityType: "employee",
          entityId: existing.id,
          ...meta,
          changes: auditChanges,
        },
        tx,
      );

      if (data.status === "suspended" || data.status === "terminated") {
        await logSecurityEvent(
          {
            organizationId: orgId,
            actorUserId: session.userId,
            targetUserId: existing.user_id,
            eventType: "account_suspended",
            severity: "medium",
            metadata: { employeeId: existing.id, status: data.status, reason: data.reason },
            ...meta,
          },
          { db: tx },
        );
      } else if (data.status === "active" && existing.status === "suspended") {
        await logSecurityEvent(
          {
            organizationId: orgId,
            actorUserId: session.userId,
            targetUserId: existing.user_id,
            eventType: "account_reactivated",
            severity: "info",
            metadata: { employeeId: existing.id, reason: data.reason },
            ...meta,
          },
          { db: tx },
        );
      }

      return { id: existing.id, status: data.status };
    });
  });

export const assignEmployeeBranchFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => assignBranchSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "employees.branches.assign", data.branchId);
    const meta = getRequestMeta();
    const prisma = getPrisma();

    return prisma.$transaction(async (tx) => {
      const employee = await tx.employees.findFirst({ where: { id: data.employeeId, organization_id: orgId } });
      if (!employee) throw AppError.notFound("Employee");
      const branch = await tx.branches.findFirst({
        where: { id: data.branchId, organization_id: orgId, status: "active" },
      });
      if (!branch) throw AppError.notFound("Active branch");

      if (data.isPrimary) {
        await tx.employee_branch_assignments.updateMany({
          where: { organization_id: orgId, employee_id: data.employeeId, is_primary: true, status: "active" },
          data: { is_primary: false },
        });
        await tx.employees.update({
          where: { id: data.employeeId },
          data: { primary_branch_id: data.branchId },
        });
      }

      const existingPair = await tx.employee_branch_assignments.findFirst({
        where: {
          organization_id: orgId,
          employee_id: data.employeeId,
          branch_id: data.branchId,
          status: "active",
        },
      });
      const assignment = existingPair
        ? await tx.employee_branch_assignments.update({
            where: { id: existingPair.id },
            data: {
              is_primary: data.isPrimary,
              assigned_until: data.assignedUntil ? new Date(data.assignedUntil) : existingPair.assigned_until,
            },
          })
        : await tx.employee_branch_assignments.create({
            data: {
              organization_id: orgId,
              employee_id: data.employeeId,
              branch_id: data.branchId,
              is_primary: data.isPrimary,
              assigned_until: data.assignedUntil ? new Date(data.assignedUntil) : null,
              status: "active",
              assigned_by: session.userId,
            },
          });

      await logAuditEvent(
        {
          organizationId: orgId,
          branchId: data.branchId,
          actorUserId: session.userId,
          action: "employee.branch_assigned",
          entityType: "employee",
          entityId: data.employeeId,
          ...meta,
          changes: [{ fieldName: "branch_id", newValue: data.branchId }],
        },
        tx,
      );
      return { id: assignment.id };
    });
  });

export const endEmployeeBranchAssignmentFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => endBranchAssignmentSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "employees.branches.assign");
    const prisma = getPrisma();
    const meta = getRequestMeta();

    return prisma.$transaction(async (tx) => {
      const assignment = await tx.employee_branch_assignments.findFirst({
        where: { id: data.assignmentId, organization_id: orgId, status: "active" },
      });
      if (!assignment) throw AppError.notFound("Active branch assignment");
      if (assignment.is_primary) {
        throw AppError.validation("Assign another primary branch before ending the current primary assignment.");
      }

      await tx.employee_branch_assignments.update({
        where: { id: assignment.id },
        data: { status: "inactive", assigned_until: new Date() },
      });
      await logAuditEvent(
        {
          organizationId: orgId,
          branchId: assignment.branch_id,
          actorUserId: session.userId,
          action: "employee.branch_unassigned",
          entityType: "employee",
          entityId: assignment.employee_id,
          ...meta,
          changes: [{ fieldName: "branch_id", oldValue: assignment.branch_id, newValue: null }],
        },
        tx,
      );
      return { ok: true };
    });
  });

// -----------------------------------------------------------------------------
// Admin Security Actions: Forced Password Reset & MFA Reset (aal2 + re-auth)
// -----------------------------------------------------------------------------
export const resetEmployeePasswordFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => resetEmployeePasswordSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "employees.reset_password");
    const prisma = getPrisma();
    const meta = getRequestMeta();

    const employee = await prisma.employees.findFirst({
      where: { id: data.employeeId, organization_id: orgId },
      include: { app_users: { select: { id: true, email: true, full_name: true, preferred_locale: true } } },
    });
    if (!employee || !employee.user_id || !employee.app_users) {
      throw AppError.notFound("Active employee user account");
    }

    // Prevent non-owners from resetting owner/admin passwords
    const isTop = await isOrgOwnerOrPlatformSuper(session, orgId);
    if (!isTop) {
      const targetPriv = await prisma.user_role_assignments.findFirst({
        where: {
          organization_id: orgId,
          user_id: employee.user_id,
          is_active: true,
          roles: { code: { in: ["org_owner", "org_admin"] } },
        },
        select: { id: true },
      });
      if (targetPriv) {
        await logSecurityEvent({
          organizationId: orgId,
          actorUserId: session.userId,
          targetUserId: employee.user_id,
          eventType: "privilege_escalation_attempt",
          severity: "high",
          metadata: { action: "reset_employee_password", employeeId: employee.id },
          ...meta,
        });
        throw AppError.forbidden("Only an Organization Owner can reset administrator passwords.");
      }
    }

    const [orgInfo, orgSettings] = await Promise.all([
      prisma.organizations.findUnique({ where: { id: orgId }, select: { name: true, email: true } }),
      prisma.organization_settings.findUnique({
        where: { organization_id: orgId },
        select: { password_min_length: true, password_require_complexity: true },
      }),
    ]);

    const admin = getSupabaseAdmin();
    let oneTimeTempPassword: string | null = null;
    let tempPasswordExpiresAt: Date | null = null;
    let resetLink: string | null = null;
    let emailDelivered = false;
    let emailError: string | null = null;

    if (data.mode === "temp_password") {
      oneTimeTempPassword = generateTemporaryPassword({
        minLength: orgSettings?.password_min_length ?? 10,
        requireComplexity: orgSettings?.password_require_complexity ?? true,
      });
      tempPasswordExpiresAt = new Date(Date.now() + TEMP_PASSWORD_TTL_HOURS * 3600_000);
      const { error } = await admin.auth.admin.updateUserById(employee.user_id, {
        password: oneTimeTempPassword,
      });
      if (error) throw AppError.internal("Unable to issue temporary password.");
    } else {
      const { data: linkData, error } = await admin.auth.admin.generateLink({
        type: "recovery",
        email: employee.app_users.email,
        options: { redirectTo: `${getSiteOrigin()}/reset-password` },
      });
      if (error || !linkData?.properties?.action_link) {
        throw AppError.internal("Unable to generate password reset link.");
      }
      resetLink = linkData.properties.action_link;
      const rendered = buildEmployeePasswordResetEmail({
        orgName: orgInfo?.name ?? "Gym Management",
        fullName: employee.app_users.full_name,
        resetUrl: resetLink,
        supportEmail: process.env.EMAIL_SUPPORT_ADDRESS?.trim() || orgInfo?.email || null,
        locale: employee.app_users.preferred_locale === "ar" ? "ar" : "en",
      });
      const sent = await sendTransactionalEmail({ to: employee.app_users.email, ...rendered });
      emailDelivered = sent.ok;
      emailError = sent.ok ? null : sent.error;
    }

    await prisma.$transaction(async (tx) => {
      await tx.app_users.update({
        where: { id: employee.user_id! },
        data: {
          must_change_password: true,
          temp_password_expires_at: tempPasswordExpiresAt,
        },
      });
      await logAuditEvent(
        {
          organizationId: orgId,
          branchId: employee.primary_branch_id,
          actorUserId: session.userId,
          action: "employee.password_reset_initiated",
          entityType: "employee",
          entityId: employee.id,
          ...meta,
          changes: [{ fieldName: "must_change_password", newValue: "true" }],
        },
        tx,
      );
      await logSecurityEvent(
        {
          organizationId: orgId,
          actorUserId: session.userId,
          targetUserId: employee.user_id!,
          eventType:
            data.mode === "temp_password" ? "temp_password_issued" : "employee_password_reset_initiated",
          severity: "high",
          metadata: { employeeId: employee.id, mode: data.mode, reason: data.reason },
          ...meta,
        },
        { db: tx },
      );
    });

    return {
      ok: true,
      mode: data.mode,
      emailDelivered,
      emailError,
      resetLink: resetLink && (!emailDelivered || isNonProductionEnv()) ? resetLink : null,
      temporaryPassword: oneTimeTempPassword,
      tempPasswordExpiresAt: tempPasswordExpiresAt ? tempPasswordExpiresAt.toISOString() : null,
    };
  });

export const resetEmployeeMfaFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => resetEmployeeMfaSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "employees.manage_mfa");
    const meta = getRequestMeta();

    // High-assurance requirement: acting admin MUST hold aal2 session
    if (session.aal !== "aal2") {
      throw AppError.mfaRequired("An MFA-verified (AAL2) session is required to reset employee MFA.");
    }

    // Re-authenticate acting admin password
    const verifyClient = createSupabaseAuthClient();
    const { data: reauth, error: reauthErr } = await verifyClient.auth.signInWithPassword({
      email: session.email,
      password: data.currentPassword,
    });
    if (reauthErr || !reauth.session) {
      throw AppError.validation("Administrator password is incorrect.", {
        currentPassword: ["Administrator password is incorrect."],
      });
    }

    const prisma = getPrisma();
    const employee = await prisma.employees.findFirst({
      where: { id: data.employeeId, organization_id: orgId },
      select: { id: true, user_id: true, primary_branch_id: true },
    });
    if (!employee || !employee.user_id) {
      throw AppError.notFound("Employee user account");
    }
    if (employee.user_id === session.userId) {
      throw AppError.validation(
        "Use Account Security Settings to manage your own MFA factors.",
      );
    }

    const admin = getSupabaseAdmin();
    const { data: listed, error: listErr } = await admin.auth.admin.mfa.listFactors({
      userId: employee.user_id,
    });
    if (listErr) {
      throw AppError.internal("Unable to load target employee MFA factors.");
    }

    let removedCount = 0;
    for (const factor of listed.factors ?? []) {
      const { error: delErr } = await admin.auth.admin.mfa.deleteFactor({
        userId: employee.user_id,
        id: factor.id,
      });
      if (!delErr) removedCount += 1;
    }

    await prisma.$transaction(async (tx) => {
      await logAuditEvent(
        {
          organizationId: orgId,
          branchId: employee.primary_branch_id,
          actorUserId: session.userId,
          action: "employee.mfa_reset",
          entityType: "employee",
          entityId: employee.id,
          ...meta,
          changes: [{ fieldName: "mfa_factors_removed", newValue: String(removedCount) }],
        },
        tx,
      );
      await logSecurityEvent(
        {
          organizationId: orgId,
          actorUserId: session.userId,
          targetUserId: employee.user_id!,
          eventType: "mfa_reset_by_admin",
          severity: "critical",
          metadata: { employeeId: employee.id, removedCount, reason: data.reason },
          ...meta,
        },
        { db: tx },
      );
    });

    return { ok: true, removedCount };
  });

// -----------------------------------------------------------------------------
// Invitations Queue (list, resend, revoke)
// -----------------------------------------------------------------------------
export const listInvitationsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => listInvitationsParamsSchema.parse(input ?? {}))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "employees.invite");

    const prisma = getPrisma();
    const now = new Date();
    const rows = await prisma.user_invitations.findMany({
      where: {
        organization_id: orgId,
        ...(data.query
          ? {
              OR: [
                { email: { contains: data.query, mode: "insensitive" } },
                { invitee_full_name: { contains: data.query, mode: "insensitive" } },
              ],
            }
          : {}),
      },
      include: {
        employees: { select: { id: true, employee_number: true } },
        app_users_user_invitations_invited_byToapp_users: { select: { full_name: true } },
      },
      orderBy: { created_at: "desc" },
    });

    const normalized = rows.map((inv) => {
      const effectiveStatus =
        inv.status === "pending" && inv.expires_at.getTime() <= now.getTime()
          ? "expired"
          : inv.status;
      return {
        id: inv.id,
        employeeId: inv.employee_id,
        employeeNumber: inv.employees?.employee_number ?? null,
        inviteeFullName: inv.invitee_full_name,
        email: inv.email,
        invitationType: inv.invitation_type,
        status: effectiveStatus,
        expiresAt: inv.expires_at.toISOString(),
        resendCount: inv.resend_count,
        lastResentAt: inv.last_resent_at ? inv.last_resent_at.toISOString() : null,
        emailDeliveryStatus: inv.email_delivery_status,
        emailSentAt: inv.email_sent_at ? inv.email_sent_at.toISOString() : null,
        emailLastError: inv.email_last_error,
        invitedByName: inv.app_users_user_invitations_invited_byToapp_users.full_name,
        createdAt: inv.created_at.toISOString(),
      };
    });

    const filtered = data.status ? normalized.filter((i) => i.status === data.status) : normalized;
    const totalItems = filtered.length;
    const totalPages = Math.max(1, Math.ceil(totalItems / data.pageSize));
    const offset = (data.page - 1) * data.pageSize;

    return {
      items: filtered.slice(offset, offset + data.pageSize),
      counts: {
        all: normalized.length,
        pending: normalized.filter((i) => i.status === "pending").length,
        accepted: normalized.filter((i) => i.status === "accepted").length,
        expired: normalized.filter((i) => i.status === "expired").length,
        revoked: normalized.filter((i) => i.status === "revoked").length,
      },
      pagination: {
        page: data.page,
        pageSize: data.pageSize,
        totalItems,
        totalPages,
        hasNextPage: data.page < totalPages,
        hasPreviousPage: data.page > 1,
      },
    };
  });

export const resendInvitationFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => resendInvitationSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "employees.invite");
    const prisma = getPrisma();
    const meta = getRequestMeta();

    const [invite, orgInfo, orgSettings] = await Promise.all([
      prisma.user_invitations.findFirst({
        where: { id: data.invitationId, organization_id: orgId },
      }),
      prisma.organizations.findUnique({ where: { id: orgId }, select: { name: true, email: true } }),
      prisma.organization_settings.findUnique({
        where: { organization_id: orgId },
        select: { invitation_ttl_hours: true, default_locale: true },
      }),
    ]);
    if (!invite) throw AppError.notFound("Invitation");
    if (invite.status === "accepted" || invite.status === "revoked") {
      throw AppError.conflict(`Cannot resend an invitation with status '${invite.status}'.`);
    }

    const rawToken = generateInvitationToken();
    const newHash = hashInvitationToken(rawToken);
    const ttlHours = orgSettings?.invitation_ttl_hours ?? 168;
    const expiresAt = new Date(Date.now() + ttlHours * 3600_000);
    const now = new Date();
    const message = data.message !== undefined ? data.message : invite.invitation_message;

    await prisma.$transaction(async (tx) => {
      await tx.user_invitations.update({
        where: { id: invite.id },
        data: {
          token_hash: newHash,
          status: "pending",
          expires_at: expiresAt,
          resend_count: { increment: 1 },
          last_resent_at: now,
          last_resent_by: session.userId,
          invitation_message: message,
          email_delivery_status: "pending",
        },
      });
      await logAuditEvent(
        {
          organizationId: orgId,
          actorUserId: session.userId,
          action: "invitation.resent",
          entityType: "employee",
          entityId: invite.employee_id ?? invite.id,
          ...meta,
          changes: [{ fieldName: "resend_count", oldValue: String(invite.resend_count), newValue: String(invite.resend_count + 1) }],
        },
        tx,
      );
      await logSecurityEvent(
        {
          organizationId: orgId,
          actorUserId: session.userId,
          eventType: "invitation_resent",
          severity: "info",
          metadata: { invitationId: invite.id, resendCount: invite.resend_count + 1 },
          ...meta,
        },
        { db: tx },
      );
    });

    const acceptUrl = `${getSiteOrigin()}/invitations/accept?token=${rawToken}`;
    const rendered = buildEmployeeInvitationEmail({
      orgName: orgInfo?.name ?? "Gym Management",
      inviteeName: invite.invitee_full_name ?? invite.email,
      inviterName: session.fullName,
      acceptUrl,
      expiresAt,
      message,
      supportEmail: process.env.EMAIL_SUPPORT_ADDRESS?.trim() || orgInfo?.email || null,
      locale: orgSettings?.default_locale === "ar" ? "ar" : "en",
    });
    const sent = await sendTransactionalEmail({ to: invite.email, ...rendered });

    await prisma.user_invitations.update({
      where: { id: invite.id },
      data: {
        email_delivery_status: sent.ok ? "sent" : "failed",
        email_sent_at: sent.ok ? new Date() : null,
        email_last_error: sent.ok ? null : sent.error.slice(0, 500),
        email_message_id: sent.ok ? sent.messageId : null,
      },
    });

    return {
      ok: true,
      emailDelivered: sent.ok,
      emailError: sent.ok ? null : sent.error,
      invitationPath: !sent.ok || isNonProductionEnv() ? `/invitations/accept?token=${rawToken}` : null,
    };
  });

export const revokeInvitationFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => invitationActionSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "employees.invite");
    const prisma = getPrisma();
    const meta = getRequestMeta();

    return prisma.$transaction(async (tx) => {
      const existing = await tx.user_invitations.findFirst({
        where: { id: data.invitationId, organization_id: orgId, status: "pending" },
      });
      if (!existing) throw AppError.notFound("Pending invitation");

      await tx.user_invitations.update({
        where: { id: existing.id },
        data: { status: "revoked", revoked_at: new Date(), revoked_by: session.userId },
      });

      await logAuditEvent(
        {
          organizationId: orgId,
          actorUserId: session.userId,
          action: "invitation.revoked",
          entityType: "employee",
          entityId: existing.employee_id ?? existing.id,
          ...meta,
          changes: [{ fieldName: "status", oldValue: "pending", newValue: "revoked" }],
        },
        tx,
      );
      await logSecurityEvent(
        {
          organizationId: orgId,
          actorUserId: session.userId,
          eventType: "invitation_revoked",
          severity: "low",
          metadata: { invitationId: data.invitationId },
          ...meta,
        },
        { db: tx },
      );
      return { ok: true };
    });
  });

// -----------------------------------------------------------------------------
// Flow C: Self-registration requests review queue
// -----------------------------------------------------------------------------
export const listRegistrationRequestsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid().optional(), status: z.string().optional() }).strict().parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "employees.requests.review");

    const prisma = getPrisma();
    const rows = await prisma.employee_registration_requests.findMany({
      where: { organization_id: orgId, ...(data.status ? { status: data.status } : {}) },
      include: {
        app_users_employee_registration_requests_applicant_user_idToapp_users: {
          select: { id: true, full_name: true, email: true },
        },
        branches: { select: { id: true, name: true } },
      },
      orderBy: { created_at: "desc" },
    });

    return rows.map((r) => ({
      id: r.id,
      applicantUserId: r.applicant_user_id,
      applicantName: r.app_users_employee_registration_requests_applicant_user_idToapp_users.full_name,
      applicantEmail: r.app_users_employee_registration_requests_applicant_user_idToapp_users.email,
      requestedJobTitle: r.requested_job_title,
      requestedBranchId: r.requested_branch_id,
      requestedBranchName: r.branches?.name ?? null,
      notes: r.notes,
      status: r.status,
      rejectionReason: r.rejection_reason,
      createdAt: r.created_at.toISOString(),
    }));
  });

export const reviewRegistrationRequestFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => reviewRegistrationRequestSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "employees.requests.review");
    const prisma = getPrisma();
    const meta = getRequestMeta();

    const normalizedRoles =
      data.decision === "approve" && data.primaryBranchId
        ? normalizeRoleAssignments(data.roleAssignments, data.roleIds, data.primaryBranchId)
        : [];

    if (data.decision === "approve") {
      if (!data.primaryBranchId) {
        throw AppError.validation("Primary branch is required to approve.");
      }
      if (normalizedRoles.length > 0) {
        await requirePermission(session, orgId, "employees.roles.assign");
        for (const roleId of Array.from(new Set(normalizedRoles.map((r) => r.roleId)))) {
          await assertCanAssignRole(session, orgId, roleId);
        }
      }
    } else if (!data.rejectionReason) {
      throw AppError.validation("A rejection reason is required.");
    }

    const employeeNumber =
      data.decision === "approve"
        ? data.employeeNumber?.trim() || (await allocateEmployeeNumber(orgId, false))
        : null;

    const result = await prisma.$transaction(async (tx) => {
      const req = await tx.employee_registration_requests.findFirst({
        where: { id: data.requestId, organization_id: orgId, status: "pending" },
        include: {
          app_users_employee_registration_requests_applicant_user_idToapp_users: {
            select: { email: true, full_name: true, preferred_locale: true },
          },
        },
      });
      if (!req) throw AppError.notFound("Pending registration request");

      const applicant = req.app_users_employee_registration_requests_applicant_user_idToapp_users;

      if (req.applicant_user_id === session.userId && !session.isPlatformSuperAdmin) {
        await logSecurityEvent({
          organizationId: orgId,
          actorUserId: session.userId,
          targetUserId: req.applicant_user_id,
          eventType: "self_approval_attempt",
          severity: "high",
          metadata: { entityType: "employee_registration_request", requestId: req.id },
          ...meta,
        });
        throw AppError.forbidden("You cannot review your own registration request.");
      }

      if (data.decision === "reject") {
        await tx.employee_registration_requests.update({
          where: { id: req.id },
          data: {
            status: "rejected",
            reviewed_by: session.userId,
            reviewed_at: new Date(),
            rejection_reason: data.rejectionReason!,
          },
        });
        await logAuditEvent(
          {
            organizationId: orgId,
            actorUserId: session.userId,
            action: "employee_registration_request.rejected",
            entityType: "employee_registration_request",
            entityId: req.id,
            ...meta,
            changes: [{ fieldName: "status", oldValue: "pending", newValue: "rejected" }],
          },
          tx,
        );
        return { status: "rejected" as const, applicant, employeeId: null };
      }

      const branchIds = Array.from(
        new Set([
          data.primaryBranchId!,
          ...data.additionalBranchIds,
          ...normalizedRoles.map((r) => r.branchId).filter((b): b is string => Boolean(b)),
        ]),
      );
      const validBranches = await tx.branches.findMany({
        where: { organization_id: orgId, id: { in: branchIds } },
        select: { id: true },
      });
      if (validBranches.length !== branchIds.length) {
        throw AppError.validation("One or more selected branches do not belong to this organization.");
      }

      const now = new Date();
      const employee = await tx.employees.create({
        data: {
          organization_id: orgId,
          user_id: req.applicant_user_id,
          employee_number: employeeNumber!,
          primary_branch_id: data.primaryBranchId!,
          job_title: data.jobTitle ?? req.requested_job_title,
          status: "active",
          approval_status: "approved",
          approved_by: session.userId,
          approved_at: now,
          activation_method: "self_registration",
          created_by: session.userId,
        },
      });

      for (const bId of branchIds) {
        await tx.employee_branch_assignments.create({
          data: {
            organization_id: orgId,
            employee_id: employee.id,
            branch_id: bId,
            is_primary: bId === data.primaryBranchId,
            status: "active",
            assigned_by: session.userId,
          },
        });
      }

      const existingMem = await tx.organization_memberships.findUnique({
        where: { organization_id_user_id: { organization_id: orgId, user_id: req.applicant_user_id } },
      });
      if (!existingMem) {
        await tx.organization_memberships.create({
          data: {
            organization_id: orgId,
            user_id: req.applicant_user_id,
            membership_type: "employee",
            status: "active",
            joined_at: now,
          },
        });
      } else if (existingMem.membership_type === "member") {
        await tx.organization_memberships.update({
          where: { id: existingMem.id },
          data: { membership_type: "both", status: "active" },
        });
      }

      for (const ra of normalizedRoles) {
        await tx.user_role_assignments.create({
          data: {
            organization_id: orgId,
            user_id: req.applicant_user_id,
            role_id: ra.roleId,
            scope_type: ra.scopeType,
            branch_id: ra.scopeType === "branch" ? (ra.branchId ?? null) : null,
            assigned_by: session.userId,
            is_active: true,
          },
        });
      }

      await tx.employee_registration_requests.update({
        where: { id: req.id },
        data: {
          status: "approved",
          reviewed_by: session.userId,
          reviewed_at: now,
          created_employee_id: employee.id,
        },
      });

      await logAuditEvent(
        {
          organizationId: orgId,
          branchId: data.primaryBranchId,
          actorUserId: session.userId,
          action: "employee_registration_request.approved",
          entityType: "employee_registration_request",
          entityId: req.id,
          ...meta,
          changes: [{ fieldName: "status", oldValue: "pending", newValue: "approved" }],
        },
        tx,
      );
      await logSecurityEvent(
        {
          organizationId: orgId,
          actorUserId: session.userId,
          targetUserId: req.applicant_user_id,
          eventType: "employee_approved",
          severity: "info",
          metadata: { requestId: req.id, employeeId: employee.id },
          ...meta,
        },
        { db: tx },
      );

      return { status: "approved" as const, applicant, employeeId: employee.id };
    });

    const org = await prisma.organizations.findUnique({
      where: { id: orgId },
      select: { name: true, email: true },
    });
    const rendered = buildEmployeeApprovalEmail({
      orgName: org?.name ?? "Gym Management",
      fullName: result.applicant.full_name,
      decision: result.status,
      loginUrl: `${getSiteOrigin()}/login`,
      reason: data.rejectionReason ?? null,
      supportEmail: process.env.EMAIL_SUPPORT_ADDRESS?.trim() || org?.email || null,
      locale: result.applicant.preferred_locale === "ar" ? "ar" : "en",
    });
    await sendTransactionalEmail({ to: result.applicant.email, ...rendered });

    return { status: result.status, employeeId: result.employeeId };
  });
