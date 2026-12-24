import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { AppError } from "@/lib/errors";
import { getPrisma } from "@/server/db/client";
import { getSupabaseAdmin } from "@/server/supabase/admin";
import { checkUserPermission, requireActiveSession, requirePermission } from "@/server/auth/authorization";
import { assertCanAssignRole, resolveActiveOrgId } from "@/server/auth/context";
import { getRequestMeta } from "@/server/auth/cookies";
import { logAuditEvent, logSecurityEvent } from "@/server/lib/audit";
import { generateInvitationToken, hashInvitationToken } from "@/server/lib/security";
import { listParamsSchema } from "@/features/organization/schemas";
import {
  assignBranchSchema,
  createEmployeeSchema,
  employeeStatusSchema,
  endBranchAssignmentSchema,
  invitationActionSchema,
  reviewRegistrationRequestSchema,
  updateEmployeeSchema,
} from "@/features/employees/schemas";
import type { PaginatedResult } from "@/types/api";

export interface EmployeeRow {
  id: string;
  employeeNumber: string;
  fullName: string;
  email: string | null;
  jobTitle: string;
  employmentType: string;
  primaryBranchName: string | null;
  branchCount: number;
  status: string;
  hireDate: string | null;
}

export const listEmployeesFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => listParamsSchema.parse(input ?? {}))
  .handler(async ({ data }): Promise<PaginatedResult<EmployeeRow>> => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "employees.view", data.branchId ?? null);

    const canViewSensitive =
      session.isPlatformAdmin ||
      (await checkUserPermission(session.userId, orgId, "employees.view_sensitive", data.branchId ?? null))
        .allowed;

    const prisma = getPrisma();
    const where = {
      organization_id: orgId,
      ...(data.status ? { status: data.status } : {}),
      ...(data.branchId ? { primary_branch_id: data.branchId } : {}),
      ...(data.query
        ? {
            OR: [
              { employee_number: { contains: data.query, mode: "insensitive" as const } },
              { job_title: { contains: data.query, mode: "insensitive" as const } },
              { app_users: { full_name: { contains: data.query, mode: "insensitive" as const } } },
            ],
          }
        : {}),
    };

    const [totalItems, rows] = await Promise.all([
      prisma.employees.count({ where }),
      prisma.employees.findMany({
        where,
        include: {
          app_users: { select: { full_name: true, email: true } },
          branches: { select: { name: true } },
          employee_branch_assignments: { where: { status: "active" }, select: { id: true } },
        },
        orderBy: { created_at: "desc" },
        skip: (data.page - 1) * data.pageSize,
        take: data.pageSize,
      }),
    ]);

    const totalPages = Math.max(1, Math.ceil(totalItems / data.pageSize));
    return {
      items: rows.map((e) => ({
        id: e.id,
        employeeNumber: e.employee_number,
        fullName: e.app_users?.full_name ?? "(Pending invitation)",
        email: canViewSensitive ? (e.app_users?.email ?? null) : null,
        jobTitle: e.job_title,
        employmentType: e.employment_type,
        primaryBranchName: e.branches?.name ?? null,
        branchCount: e.employee_branch_assignments.length,
        status: e.status,
        hireDate: e.hire_date ? e.hire_date.toISOString().slice(0, 10) : null,
      })),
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

/**
 * Create employee via Flow A (invitation) or Flow B (admin-created Supabase Auth account).
 * Never exposes service-role keys to client; validates every branch belongs to org and
 * runs anti-privilege-escalation checks for every requested role.
 */
export const createEmployeeFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => createEmployeeSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "employees.create", data.primaryBranchId);

    if (data.onboardingMode === "invite") {
      await requirePermission(session, orgId, "employees.invite", data.primaryBranchId);
    }
    if (data.roleIds.length > 0) {
      await requirePermission(session, orgId, "employees.roles.assign");
      for (const roleId of data.roleIds) {
        await assertCanAssignRole(session, orgId, roleId);
      }
    }

    const prisma = getPrisma();
    const meta = getRequestMeta();
    const branchIds = Array.from(new Set([data.primaryBranchId, ...data.additionalBranchIds]));

    const validBranches = await prisma.branches.count({
      where: { organization_id: orgId, id: { in: branchIds }, status: "active" },
    });
    if (validBranches !== branchIds.length) {
      throw AppError.validation("One or more selected branches do not belong to this organization.");
    }

    const dup = await prisma.employees.findUnique({
      where: {
        organization_id_employee_number: { organization_id: orgId, employee_number: data.employeeNumber },
      },
      select: { id: true },
    });
    if (dup) throw AppError.conflict(`Employee number '${data.employeeNumber}' already exists.`);

    const orgSettings = await prisma.organization_settings.findUnique({
      where: { organization_id: orgId },
      select: { invitation_ttl_hours: true },
    });
    const ttlHours = orgSettings?.invitation_ttl_hours ?? 168;

    // Flow B: Admin-created Auth account
    let linkedUserId: string | null = null;
    if (data.onboardingMode === "admin_create") {
      const admin = getSupabaseAdmin();
      const { data: created, error } = await admin.auth.admin.createUser({
        email: data.email,
        email_confirm: false,
        user_metadata: { full_name: data.fullName },
      });
      if (error || !created.user) {
        // Security: NEVER silently link an existing global app_users record across tenants
        // and never reveal whether the email already exists in another organization.
        throw AppError.conflict(
          "Unable to create a new auth account for this email. Use Invitation onboarding instead.",
        );
      }
      linkedUserId = created.user.id;
      const siteOrigin = process.env.SITE_URL?.trim() || "http://localhost:3205";
      await admin.auth.admin.generateLink({
        type: "recovery",
        email: data.email,
        options: { redirectTo: `${siteOrigin.replace(/\/$/, "")}/reset-password` },
      });
    }

    // Flow A: Generate CSPRNG token & store SHA-256 hash only
    const rawInviteToken = data.onboardingMode === "invite" ? generateInvitationToken() : null;
    const tokenHash = rawInviteToken ? hashInvitationToken(rawInviteToken) : null;

    const result = await prisma.$transaction(async (tx) => {
      const employee = await tx.employees.create({
        data: {
          organization_id: orgId,
          user_id: linkedUserId,
          employee_number: data.employeeNumber,
          primary_branch_id: data.primaryBranchId,
          job_title: data.jobTitle,
          employment_type: data.employmentType,
          hire_date: data.hireDate ? new Date(data.hireDate) : null,
          status: data.onboardingMode === "admin_create" && linkedUserId ? "active" : "pending",
        },
      });

      for (const branchId of branchIds) {
        await tx.employee_branch_assignments.create({
          data: {
            organization_id: orgId,
            employee_id: employee.id,
            branch_id: branchId,
            is_primary: branchId === data.primaryBranchId,
            status: data.onboardingMode === "admin_create" && linkedUserId ? "active" : "pending",
            assigned_by: session.userId,
          },
        });
      }

      if (data.onboardingMode === "admin_create" && linkedUserId) {
        const membership = await tx.organization_memberships.findUnique({
          where: { organization_id_user_id: { organization_id: orgId, user_id: linkedUserId } },
        });
        if (!membership) {
          await tx.organization_memberships.create({
            data: {
              organization_id: orgId,
              user_id: linkedUserId,
              membership_type: "employee",
              status: "active",
              joined_at: new Date(),
            },
          });
        } else if (membership.membership_type === "member") {
          await tx.organization_memberships.update({
            where: { id: membership.id },
            data: { membership_type: "both", status: "active" },
          });
        }
        for (const roleId of data.roleIds) {
          await tx.user_role_assignments.create({
            data: {
              organization_id: orgId,
              user_id: linkedUserId,
              role_id: roleId,
              scope_type: "branch",
              branch_id: data.primaryBranchId,
              assigned_by: session.userId,
              is_active: true,
            },
          });
        }
      } else if (tokenHash) {
        await tx.user_invitations.create({
          data: {
            organization_id: orgId,
            email: data.email,
            invitation_type: "employee",
            employee_id: employee.id,
            intended_role_ids: data.roleIds,
            intended_branch_ids: branchIds,
            invited_by: session.userId,
            token_hash: tokenHash,
            expires_at: new Date(Date.now() + ttlHours * 3600_000),
            status: "pending",
          },
        });
        await logSecurityEvent(
          {
            organizationId: orgId,
            actorUserId: session.userId,
            eventType: "invitation_created",
            severity: "info",
            metadata: { invitationType: "employee", employeeId: employee.id },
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
          action: `employee.created_${data.onboardingMode}`,
          entityType: "employee",
          entityId: employee.id,
          ...meta,
        },
        tx,
      );

      return {
        employeeId: employee.id,
        status: employee.status,
        invitationPath: rawInviteToken ? `/invitations/accept?token=${rawInviteToken}` : null,
      };
    });

    return result;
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
      const existing = await tx.employees.findFirst({ where: { id: data.employeeId, organization_id: orgId } });
      if (!existing) throw AppError.notFound("Employee");

      const updated = await tx.employees.update({
        where: { id: data.employeeId },
        data: {
          job_title: data.jobTitle,
          employment_type: data.employmentType,
          hire_date: data.hireDate ? new Date(data.hireDate) : existing.hire_date,
        },
      });
      await logAuditEvent(
        {
          organizationId: orgId,
          branchId: updated.primary_branch_id,
          actorUserId: session.userId,
          action: "employee.updated",
          entityType: "employee",
          entityId: updated.id,
          ...meta,
          changes: [{ fieldName: "job_title", oldValue: existing.job_title, newValue: updated.job_title }],
        },
        tx,
      );
      return { id: updated.id };
    });
  });

/**
 * Suspend, reinstate, or terminate an employee.
 * Termination atomically ends all active branch assignments & employee role
 * assignments while preserving full history AND any linked member profile (`both`).
 */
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

      const terminationDate =
        data.status === "terminated"
          ? new Date(data.terminationDate ?? new Date().toISOString().slice(0, 10))
          : null;

      await tx.employees.update({
        where: { id: existing.id },
        data: {
          status: data.status,
          termination_date: terminationDate,
          termination_reason: data.status === "terminated" ? data.reason : existing.termination_reason,
        },
      });

      if (data.status === "terminated" && existing.user_id) {
        const now = new Date();
        await tx.employee_branch_assignments.updateMany({
          where: { organization_id: orgId, employee_id: existing.id, status: "active" },
          data: { status: "inactive", assigned_until: now },
        });

        // Revoke non-member roles only (preserve member role if membership_type='both')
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

      await logAuditEvent(
        {
          organizationId: orgId,
          branchId: existing.primary_branch_id,
          actorUserId: session.userId,
          action: `employee.status_${data.status}`,
          entityType: "employee",
          entityId: existing.id,
          ...meta,
          changes: [{ fieldName: "status", oldValue: existing.status, newValue: data.status }],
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
      const branch = await tx.branches.findFirst({ where: { id: data.branchId, organization_id: orgId, status: "active" } });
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

      const assignment = await tx.employee_branch_assignments.create({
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
          entityType: "employee_branch_assignment",
          entityId: assignment.id,
          ...meta,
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
          entityType: "employee_branch_assignment",
          entityId: assignment.id,
          ...meta,
        },
        tx,
      );
      return { ok: true };
    });
  });

// Invitations queue -----------------------------------------------------------
export const listInvitationsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => listParamsSchema.parse(input ?? {}))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "employees.invite");

    const prisma = getPrisma();
    const rows = await prisma.user_invitations.findMany({
      where: { organization_id: orgId, ...(data.status ? { status: data.status } : {}) },
      orderBy: { created_at: "desc" },
      take: data.pageSize,
    });

    return rows.map((inv) => ({
      id: inv.id,
      email: inv.email,
      invitationType: inv.invitation_type,
      status: inv.status,
      expiresAt: inv.expires_at.toISOString(),
      resendCount: inv.resend_count,
      createdAt: inv.created_at.toISOString(),
    }));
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
      const updated = await tx.user_invitations.updateMany({
        where: { id: data.invitationId, organization_id: orgId, status: "pending" },
        data: { status: "revoked", revoked_at: new Date(), revoked_by: session.userId },
      });
      if (updated.count !== 1) throw AppError.notFound("Pending invitation");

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

// Flow C: Self-registration requests review queue -----------------------------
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
          select: { full_name: true, email: true },
        },
        branches: { select: { id: true, name: true } },
      },
      orderBy: { created_at: "desc" },
    });

    return rows.map((r) => ({
      id: r.id,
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

    if (data.decision === "approve") {
      if (!data.employeeNumber || !data.primaryBranchId) {
        throw AppError.validation("Employee number and primary branch are required to approve.");
      }
      for (const roleId of data.roleIds) {
        await assertCanAssignRole(session, orgId, roleId);
      }
    } else if (!data.rejectionReason) {
      throw AppError.validation("A rejection reason is required.");
    }

    return prisma.$transaction(async (tx) => {
      const req = await tx.employee_registration_requests.findFirst({
        where: { id: data.requestId, organization_id: orgId, status: "pending" },
      });
      if (!req) throw AppError.notFound("Pending registration request");

      // Prevent self-approval of an employee's own registration request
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
          },
          tx,
        );
        return { status: "rejected" };
      }

      // Approve: verify requested branches belong to this organization
      const branchIds = Array.from(new Set([data.primaryBranchId!, ...data.additionalBranchIds]));
      const validBranches = await tx.branches.findMany({
        where: { organization_id: orgId, id: { in: branchIds } },
        select: { id: true },
      });
      if (validBranches.length !== branchIds.length) {
        throw AppError.validation("One or more selected branches do not belong to this organization.");
      }

      const employee = await tx.employees.create({
        data: {
          organization_id: orgId,
          user_id: req.applicant_user_id,
          employee_number: data.employeeNumber!,
          primary_branch_id: data.primaryBranchId!,
          job_title: data.jobTitle ?? req.requested_job_title,
          status: "active",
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
            joined_at: new Date(),
          },
        });
      } else if (existingMem.membership_type === "member") {
        await tx.organization_memberships.update({
          where: { id: existingMem.id },
          data: { membership_type: "both", status: "active" },
        });
      }

      for (const roleId of data.roleIds) {
        await tx.user_role_assignments.create({
          data: {
            organization_id: orgId,
            user_id: req.applicant_user_id,
            role_id: roleId,
            scope_type: "branch",
            branch_id: data.primaryBranchId!,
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
          reviewed_at: new Date(),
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
        },
        tx,
      );
      return { status: "approved", employeeId: employee.id };
    });
  });
