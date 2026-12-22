import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { AppError } from "@/lib/errors";
import { getPrisma } from "@/server/db/client";
import { requireActiveSession, requirePermission } from "@/server/auth/authorization";
import { resolveActiveOrgId } from "@/server/auth/context";
import { getRequestMeta } from "@/server/auth/cookies";
import { logAuditEvent, logSecurityEvent } from "@/server/lib/audit";
import {
  createBranchSchema,
  createOrganizationSchema,
  listParamsSchema,
  suspendOrganizationSchema,
  toggleBranchStatusSchema,
  updateBranchSchema,
  updateOrganizationSchema,
  updateOrgSettingsSchema,
} from "@/features/organization/schemas";
import type { PaginatedResult } from "@/types/api";

export const getOrganizationDetailsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid().optional() }).strict().parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "organization.view");

    const prisma = getPrisma();
    const org = await prisma.organizations.findUnique({
      where: { id: orgId },
      include: { organization_settings: true },
    });
    if (!org) throw AppError.notFound("Organization");
    return org;
  });

export const createOrganizationFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => createOrganizationSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    if (!session.isPlatformAdmin && !session.isPlatformSuperAdmin) {
      throw AppError.forbidden("Only platform administrators can create organizations.");
    }
    const meta = getRequestMeta();
    const prisma = getPrisma();

    const exists = await prisma.organizations.findUnique({ where: { slug: data.slug }, select: { id: true } });
    if (exists) throw AppError.conflict("An organization with this slug already exists.");

    const created = await prisma.$transaction(async (tx) => {
      const org = await tx.organizations.create({
        data: {
          name: data.name,
          legal_name: data.legalName ?? null,
          slug: data.slug,
          email: data.email ?? null,
          phone: data.phone ?? null,
          timezone: data.timezone,
          currency_code: data.currencyCode,
          status: "active",
        },
      });
      await tx.organization_settings.create({
        data: { organization_id: org.id, updated_by: session.userId },
      });
      const hq = await tx.branches.create({
        data: {
          organization_id: org.id,
          branch_code: data.hqBranchCode,
          name: data.hqBranchName,
          timezone: data.timezone,
          status: "active",
        },
      });
      await logAuditEvent(
        {
          organizationId: org.id,
          branchId: hq.id,
          actorUserId: session.userId,
          action: "organization.created",
          entityType: "organization",
          entityId: org.id,
          ...meta,
        },
        tx,
      );
      return { organizationId: org.id, hqBranchId: hq.id, slug: org.slug };
    });

    return created;
  });

export const updateOrganizationFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => updateOrganizationSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "organization.manage");
    const meta = getRequestMeta();
    const prisma = getPrisma();

    return prisma.$transaction(async (tx) => {
      const existing = await tx.organizations.findUnique({ where: { id: orgId } });
      if (!existing) throw AppError.notFound("Organization");

      const updated = await tx.organizations.update({
        where: { id: orgId },
        data: {
          name: data.name,
          legal_name: data.legalName ?? null,
          email: data.email ?? null,
          phone: data.phone ?? null,
          timezone: data.timezone,
          currency_code: data.currencyCode,
        },
      });

      const changes = [];
      if (existing.name !== updated.name) changes.push({ fieldName: "name", oldValue: existing.name, newValue: updated.name });
      if (existing.timezone !== updated.timezone) changes.push({ fieldName: "timezone", oldValue: existing.timezone, newValue: updated.timezone });
      if (existing.currency_code !== updated.currency_code) changes.push({ fieldName: "currency_code", oldValue: existing.currency_code, newValue: updated.currency_code });

      await logAuditEvent(
        {
          organizationId: orgId,
          actorUserId: session.userId,
          action: "organization.updated",
          entityType: "organization",
          entityId: orgId,
          ...meta,
          changes,
        },
        tx,
      );
      return updated;
    });
  });

export const setOrganizationStatusFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => suspendOrganizationSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    if (!session.isPlatformAdmin && !session.isPlatformSuperAdmin) {
      throw AppError.forbidden("Only platform administrators can change organization status.");
    }
    const meta = getRequestMeta();
    const prisma = getPrisma();

    return prisma.$transaction(async (tx) => {
      const existing = await tx.organizations.findUnique({ where: { id: data.organizationId } });
      if (!existing) throw AppError.notFound("Organization");

      const updated = await tx.organizations.update({
        where: { id: data.organizationId },
        data: {
          status: data.status,
          status_reason: data.reason,
          suspended_at: data.status === "suspended" ? new Date() : existing.suspended_at,
          archived_at: data.status === "archived" ? new Date() : existing.archived_at,
        },
      });

      await logAuditEvent(
        {
          organizationId: data.organizationId,
          actorUserId: session.userId,
          action: `organization.status_${data.status}`,
          entityType: "organization",
          entityId: data.organizationId,
          ...meta,
          changes: [{ fieldName: "status", oldValue: existing.status, newValue: data.status }],
        },
        tx,
      );

      if (data.status === "suspended") {
        await logSecurityEvent(
          {
            organizationId: data.organizationId,
            actorUserId: session.userId,
            eventType: "org_suspended",
            severity: "high",
            metadata: { reason: data.reason },
            ...meta,
          },
          { db: tx },
        );
      }

      return updated;
    });
  });

export const updateOrganizationSettingsFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => updateOrgSettingsSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "settings.manage");
    const meta = getRequestMeta();
    const prisma = getPrisma();

    return prisma.$transaction(async (tx) => {
      const updated = await tx.organization_settings.upsert({
        where: { organization_id: orgId },
        create: {
          organization_id: orgId,
          allow_employee_self_registration: data.allowEmployeeSelfRegistration,
          require_mfa_for_privileged: data.requireMfaForPrivileged,
          require_mfa_for_all_staff: data.requireMfaForAllStaff,
          password_min_length: data.passwordMinLength,
          password_require_complexity: data.passwordRequireComplexity,
          invitation_ttl_hours: data.invitationTtlHours,
          session_idle_timeout_minutes: data.sessionIdleTimeoutMinutes,
          audit_retention_days: data.auditRetentionDays,
          default_locale: data.defaultLocale,
          updated_by: session.userId,
        },
        update: {
          allow_employee_self_registration: data.allowEmployeeSelfRegistration,
          require_mfa_for_privileged: data.requireMfaForPrivileged,
          require_mfa_for_all_staff: data.requireMfaForAllStaff,
          password_min_length: data.passwordMinLength,
          password_require_complexity: data.passwordRequireComplexity,
          invitation_ttl_hours: data.invitationTtlHours,
          session_idle_timeout_minutes: data.sessionIdleTimeoutMinutes,
          audit_retention_days: data.auditRetentionDays,
          default_locale: data.defaultLocale,
          updated_by: session.userId,
        },
      });
      await logAuditEvent(
        {
          organizationId: orgId,
          actorUserId: session.userId,
          action: "organization_settings.updated",
          entityType: "organization_settings",
          entityId: orgId,
          ...meta,
        },
        tx,
      );
      return updated;
    });
  });

// -----------------------------------------------------------------------------
// Branches
// -----------------------------------------------------------------------------
export interface BranchRow {
  id: string;
  branchCode: string;
  name: string;
  city: string | null;
  countryCode: string | null;
  phone: string | null;
  email: string | null;
  timezone: string;
  status: string;
  createdAt: string;
}

export const listBranchesFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => listParamsSchema.parse(input ?? {}))
  .handler(async ({ data }): Promise<PaginatedResult<BranchRow>> => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "branches.view");

    const prisma = getPrisma();
    const where = {
      organization_id: orgId,
      ...(data.status ? { status: data.status } : {}),
      ...(data.query
        ? {
            OR: [
              { name: { contains: data.query, mode: "insensitive" as const } },
              { branch_code: { contains: data.query, mode: "insensitive" as const } },
            ],
          }
        : {}),
    };

    const [totalItems, rows] = await Promise.all([
      prisma.branches.count({ where }),
      prisma.branches.findMany({
        where,
        orderBy: { created_at: "desc" },
        skip: (data.page - 1) * data.pageSize,
        take: data.pageSize,
      }),
    ]);

    const totalPages = Math.max(1, Math.ceil(totalItems / data.pageSize));
    return {
      items: rows.map((b) => ({
        id: b.id,
        branchCode: b.branch_code,
        name: b.name,
        city: b.city,
        countryCode: b.country_code,
        phone: b.phone,
        email: b.email,
        timezone: b.timezone,
        status: b.status,
        createdAt: b.created_at.toISOString(),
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

export const createBranchFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => createBranchSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "branches.create");
    const meta = getRequestMeta();
    const prisma = getPrisma();

    const dup = await prisma.branches.findUnique({
      where: { organization_id_branch_code: { organization_id: orgId, branch_code: data.branchCode } },
      select: { id: true },
    });
    if (dup) throw AppError.conflict(`Branch code '${data.branchCode}' already exists in this organization.`);

    return prisma.$transaction(async (tx) => {
      const branch = await tx.branches.create({
        data: {
          organization_id: orgId,
          branch_code: data.branchCode,
          name: data.name,
          phone: data.phone ?? null,
          email: data.email ?? null,
          address: data.address ?? null,
          city: data.city ?? null,
          country_code: data.countryCode ?? null,
          timezone: data.timezone,
          status: "active",
        },
      });
      await logAuditEvent(
        {
          organizationId: orgId,
          branchId: branch.id,
          actorUserId: session.userId,
          action: "branch.created",
          entityType: "branch",
          entityId: branch.id,
          ...meta,
        },
        tx,
      );
      return { id: branch.id, branchCode: branch.branch_code, name: branch.name };
    });
  });

export const updateBranchFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => updateBranchSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "branches.update", data.branchId);
    const meta = getRequestMeta();
    const prisma = getPrisma();

    return prisma.$transaction(async (tx) => {
      const existing = await tx.branches.findFirst({ where: { id: data.branchId, organization_id: orgId } });
      if (!existing) throw AppError.notFound("Branch");

      const updated = await tx.branches.update({
        where: { id: data.branchId },
        data: {
          name: data.name,
          phone: data.phone ?? null,
          email: data.email ?? null,
          address: data.address ?? null,
          city: data.city ?? null,
          country_code: data.countryCode ?? null,
          timezone: data.timezone,
        },
      });
      await logAuditEvent(
        {
          organizationId: orgId,
          branchId: updated.id,
          actorUserId: session.userId,
          action: "branch.updated",
          entityType: "branch",
          entityId: updated.id,
          ...meta,
          changes: [{ fieldName: "name", oldValue: existing.name, newValue: updated.name }],
        },
        tx,
      );
      return { id: updated.id };
    });
  });

export const toggleBranchStatusFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => toggleBranchStatusSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "branches.manage");
    const meta = getRequestMeta();
    const prisma = getPrisma();

    return prisma.$transaction(async (tx) => {
      const existing = await tx.branches.findFirst({ where: { id: data.branchId, organization_id: orgId } });
      if (!existing) throw AppError.notFound("Branch");

      if (data.status !== "active") {
        const activeCount = await tx.branches.count({
          where: { organization_id: orgId, status: "active" },
        });
        if (activeCount <= 1 && existing.status === "active") {
          throw AppError.validation("Cannot deactivate the only active branch in an organization.");
        }
      }

      const updated = await tx.branches.update({
        where: { id: data.branchId },
        data: {
          status: data.status,
          archived_at: data.status === "archived" ? new Date() : existing.archived_at,
        },
      });

      await logAuditEvent(
        {
          organizationId: orgId,
          branchId: updated.id,
          actorUserId: session.userId,
          action: `branch.status_${data.status}`,
          entityType: "branch",
          entityId: updated.id,
          ...meta,
          changes: [{ fieldName: "status", oldValue: existing.status, newValue: data.status }],
        },
        tx,
      );
      return { id: updated.id, status: updated.status };
    });
  });
