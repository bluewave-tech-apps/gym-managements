import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { AppError } from "@/lib/errors";
import { getPrisma } from "@/server/db/client";
import {
  checkUserPermission,
  requireActiveSession,
  requirePermission,
} from "@/server/auth/authorization";
import { resolveActiveOrgId } from "@/server/auth/context";
import { getRequestMeta } from "@/server/auth/cookies";
import {
  assertCurrencyChangeAllowed,
  assertSupportedCurrency,
} from "@/server/finance/currency";
import { logAuditEvent, logSecurityEvent } from "@/server/lib/audit";
import {
  createBranchSchema,
  createOrganizationSchema,
  listParamsSchema,
  suspendOrganizationSchema,
  toggleBranchStatusSchema,
  updateBranchSchema,
  updateOrganizationCurrencySchema,
  updateOrganizationSchema,
  updateOrgSettingsSchema,
} from "@/features/organization/schemas";
import { branchClosureSchema } from "@/features/scheduling/schemas";
import { dateToIsoDate, dbTimeToHm } from "@/server/scheduling/timezone";
import type { JsonObject, PaginatedResult } from "@/types/api";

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

    await assertSupportedCurrency(prisma, data.currencyCode);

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

      await assertSupportedCurrency(tx, data.currencyCode);
      if (existing.currency_code !== data.currencyCode) {
        const openShiftsCount = await tx.cash_shifts.count({
          where: { organization_id: orgId, status: "open" },
        });
        assertCurrencyChangeAllowed({
          currentCurrencyCode: existing.currency_code,
          nextCurrencyCode: data.currencyCode,
          openShiftsCount,
        });
      }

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

async function requireAnyOrgCurrencyPermission(
  session: Awaited<ReturnType<typeof requireActiveSession>>,
  orgId: string,
  mode: "view" | "update",
): Promise<void> {
  if (session.isPlatformSuperAdmin || session.isPlatformAdmin) return;
  const codes =
    mode === "view"
      ? ["organization.view", "organization.manage", "financial_settings.view", "financial_settings.update"]
      : ["organization.manage", "financial_settings.update"];
  for (const code of codes) {
    const decision = await checkUserPermission(session.userId, orgId, code, null);
    if (decision.allowed) return;
  }
  throw AppError.forbidden();
}

export const getOrganizationCurrencyChangeImpactFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid().optional() }).strict().parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requireAnyOrgCurrencyPermission(session, orgId, "view");
    const prisma = getPrisma();

    const [org, openShiftsCount, plansCount, subscriptionsCount, paymentsCount] = await Promise.all([
      prisma.organizations.findUnique({ where: { id: orgId }, select: { currency_code: true } }),
      prisma.cash_shifts.count({ where: { organization_id: orgId, status: "open" } }),
      prisma.membership_plans.count({ where: { organization_id: orgId } }),
      prisma.membership_subscriptions.count({ where: { organization_id: orgId } }),
      prisma.payments.count({ where: { organization_id: orgId } }),
    ]);
    if (!org) throw AppError.notFound("Organization");

    return {
      currentCurrencyCode: org.currency_code,
      openShiftsCount,
      hasFinancialRecords: plansCount > 0 || subscriptionsCount > 0 || paymentsCount > 0,
    };
  });

export const updateOrganizationCurrencyFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => updateOrganizationCurrencySchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requireAnyOrgCurrencyPermission(session, orgId, "update");
    const meta = getRequestMeta();
    const prisma = getPrisma();

    return prisma.$transaction(async (tx) => {
      const existing = await tx.organizations.findUnique({
        where: { id: orgId },
        select: { id: true, currency_code: true },
      });
      if (!existing) throw AppError.notFound("Organization");

      const currency = await assertSupportedCurrency(tx, data.currencyCode);
      if (existing.currency_code === currency.code) {
        return { currencyCode: currency.code, changed: false };
      }

      const openShiftsCount = await tx.cash_shifts.count({
        where: { organization_id: orgId, status: "open" },
      });
      assertCurrencyChangeAllowed({
        currentCurrencyCode: existing.currency_code,
        nextCurrencyCode: currency.code,
        openShiftsCount,
      });

      await tx.organizations.update({
        where: { id: orgId },
        data: { currency_code: currency.code },
      });

      await logAuditEvent(
        {
          organizationId: orgId,
          actorUserId: session.userId,
          action: "organization.currency_updated",
          entityType: "organization",
          entityId: orgId,
          changes: [
            {
              fieldName: "currency_code",
              oldValue: existing.currency_code,
              newValue: currency.code,
            },
          ],
          ...meta,
        },
        tx,
      );

      return { currencyCode: currency.code, changed: true };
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
  address: string | null;
  timezone: string;
  operatingHours: JsonObject;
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
        address: b.address,
        timezone: b.timezone,
        operatingHours: (b.operating_hours ?? {}) as JsonObject,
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
          ...(data.operatingHours !== undefined
            ? { operating_hours: data.operatingHours as never }
            : {}),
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

// -----------------------------------------------------------------------------
// Branch Closures, Holidays & Special Operating Hours
// -----------------------------------------------------------------------------
export const listBranchClosuresFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid().optional(),
        branchId: z.string().uuid().optional(),
      })
      .strict()
      .parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "branches.view", data.branchId ?? null);

    const rows = await getPrisma().branch_closures.findMany({
      where: {
        organization_id: orgId,
        ...(data.branchId ? { branch_id: data.branchId } : {}),
      },
      include: { branches: { select: { name: true, branch_code: true } } },
      orderBy: [{ start_date: "desc" }],
    });

    return rows.map((r) => ({
      id: r.id,
      branchId: r.branch_id,
      branchName: r.branches.name,
      closureType: r.closure_type,
      title: r.title,
      description: r.description,
      startDate: dateToIsoDate(r.start_date),
      endDate: dateToIsoDate(r.end_date),
      isFullDay: r.is_full_day,
      specialOpenTime: r.special_open_time ? dbTimeToHm(r.special_open_time) : null,
      specialCloseTime: r.special_close_time ? dbTimeToHm(r.special_close_time) : null,
      isRecurringYearly: r.is_recurring_yearly,
      status: r.status,
    }));
  });

export const upsertBranchClosureFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => branchClosureSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "branches.update", data.branchId);
    const meta = getRequestMeta();

    return getPrisma().$transaction(async (tx) => {
      const payload = {
        closure_type: data.closureType,
        title: data.title,
        description: data.description ?? null,
        start_date: new Date(`${data.startDate}T00:00:00Z`),
        end_date: new Date(`${data.endDate}T00:00:00Z`),
        is_full_day: data.isFullDay,
        special_open_time:
          !data.isFullDay && data.specialOpenTime
            ? new Date(`1970-01-01T${data.specialOpenTime}:00Z`)
            : null,
        special_close_time:
          !data.isFullDay && data.specialCloseTime
            ? new Date(`1970-01-01T${data.specialCloseTime}:00Z`)
            : null,
        is_recurring_yearly: data.isRecurringYearly,
        status: data.status,
        updated_by: session.userId,
      };

      const saved = data.id
        ? await tx.branch_closures.update({
            where: { id: data.id },
            data: payload,
          })
        : await tx.branch_closures.create({
            data: {
              organization_id: orgId,
              branch_id: data.branchId,
              created_by: session.userId,
              ...payload,
            },
          });

      await logAuditEvent(
        {
          organizationId: orgId,
          branchId: data.branchId,
          actorUserId: session.userId,
          action: data.id ? "branch_closure.updated" : "branch_closure.created",
          entityType: "branch_closure",
          entityId: saved.id,
          ...meta,
        },
        tx,
      );
      return { id: saved.id };
    });
  });

export const deleteBranchClosureFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid().optional(),
        id: z.string().uuid(),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const meta = getRequestMeta();

    return getPrisma().$transaction(async (tx) => {
      const existing = await tx.branch_closures.findFirst({
        where: { organization_id: orgId, id: data.id },
      });
      if (!existing) throw AppError.notFound("Branch closure");
      await requirePermission(session, orgId, "branches.update", existing.branch_id);

      await tx.branch_closures.delete({ where: { id: existing.id } });
      await logAuditEvent(
        {
          organizationId: orgId,
          branchId: existing.branch_id,
          actorUserId: session.userId,
          action: "branch_closure.deleted",
          entityType: "branch_closure",
          entityId: existing.id,
          ...meta,
        },
        tx,
      );
      return { ok: true };
    });
  });
