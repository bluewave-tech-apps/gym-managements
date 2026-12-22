import { createServerFn } from "@tanstack/react-start";
import { AppError } from "@/lib/errors";
import { getPrisma } from "@/server/db/client";
import { checkUserPermission, requireActiveSession, requirePermission } from "@/server/auth/authorization";
import { resolveActiveOrgId } from "@/server/auth/context";
import { getRequestMeta } from "@/server/auth/cookies";
import { logAuditEvent } from "@/server/lib/audit";
import { generateInvitationToken, hashInvitationToken } from "@/server/lib/security";
import { listParamsSchema } from "@/features/organization/schemas";
import {
  createTrainerSchema,
  memberStatusSchema,
  registerMemberSchema,
  updateMemberSchema,
  updateTrainerSchema,
} from "@/features/members/schemas";
import type { PaginatedResult } from "@/types/api";

export interface MemberRow {
  id: string;
  memberNumber: string;
  fullName: string;
  email: string | null;
  status: string;
  hasAuthAccount: boolean;
  emergencyContactName: string | null;
  emergencyContactPhone: string | null;
  joinedAt: string | null;
}

export const listMembersFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => listParamsSchema.parse(input ?? {}))
  .handler(async ({ data }): Promise<PaginatedResult<MemberRow>> => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "members.view", data.branchId ?? null);

    const canViewSensitive =
      session.isPlatformAdmin ||
      (await checkUserPermission(session.userId, orgId, "members.view_sensitive", data.branchId ?? null))
        .allowed;

    const prisma = getPrisma();
    const where = {
      organization_id: orgId,
      ...(data.status ? { status: data.status } : {}),
      ...(data.query
        ? {
            OR: [
              { member_number: { contains: data.query, mode: "insensitive" as const } },
              { app_users_members_user_idToapp_users: { full_name: { contains: data.query, mode: "insensitive" as const } } },
            ],
          }
        : {}),
    };

    const [totalItems, rows] = await Promise.all([
      prisma.members.count({ where }),
      prisma.members.findMany({
        where,
        include: {
          app_users_members_user_idToapp_users: { select: { full_name: true, email: true } },
        },
        orderBy: { created_at: "desc" },
        skip: (data.page - 1) * data.pageSize,
        take: data.pageSize,
      }),
    ]);

    const totalPages = Math.max(1, Math.ceil(totalItems / data.pageSize));
    return {
      items: rows.map((m) => ({
        id: m.id,
        memberNumber: m.member_number,
        fullName: m.app_users_members_user_idToapp_users?.full_name ?? "(Pending verification)",
        email: canViewSensitive ? (m.app_users_members_user_idToapp_users?.email ?? null) : null,
        status: m.status,
        hasAuthAccount: Boolean(m.user_id),
        emergencyContactName: canViewSensitive ? m.emergency_contact_name : null,
        emergencyContactPhone: canViewSensitive ? m.emergency_contact_phone : null,
        joinedAt: m.joined_at?.toISOString() ?? null,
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
 * Register a gym member. Mandatory Auth account is linked via verified member
 * invitation (never auto-grants any employee role).
 */
export const registerMemberFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => registerMemberSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "members.create");
    const prisma = getPrisma();
    const meta = getRequestMeta();

    const dup = await prisma.members.findUnique({
      where: {
        organization_id_member_number: { organization_id: orgId, member_number: data.memberNumber },
      },
      select: { id: true },
    });
    if (dup) throw AppError.conflict(`Member number '${data.memberNumber}' already exists.`);

    const rawToken = data.sendInvitation ? generateInvitationToken() : null;
    const tokenHash = rawToken ? hashInvitationToken(rawToken) : null;
    const orgSettings = await prisma.organization_settings.findUnique({
      where: { organization_id: orgId },
      select: { invitation_ttl_hours: true },
    });
    const ttlHours = orgSettings?.invitation_ttl_hours ?? 168;

    return prisma.$transaction(async (tx) => {
      const member = await tx.members.create({
        data: {
          organization_id: orgId,
          member_number: data.memberNumber,
          date_of_birth: data.dateOfBirth ? new Date(data.dateOfBirth) : null,
          gender: data.gender ?? null,
          emergency_contact_name: data.emergencyContactName ?? null,
          emergency_contact_phone: data.emergencyContactPhone ?? null,
          status: "pending",
          created_by: session.userId,
        },
      });

      if (tokenHash) {
        await tx.user_invitations.create({
          data: {
            organization_id: orgId,
            email: data.email,
            invitation_type: "member",
            member_id: member.id,
            invited_by: session.userId,
            token_hash: tokenHash,
            expires_at: new Date(Date.now() + ttlHours * 3600_000),
            status: "pending",
          },
        });
      }

      await logAuditEvent(
        {
          organizationId: orgId,
          actorUserId: session.userId,
          action: "member.registered",
          entityType: "member",
          entityId: member.id,
          ...meta,
        },
        tx,
      );

      return {
        memberId: member.id,
        status: member.status,
        invitationPath: rawToken ? `/invitations/accept?token=${rawToken}` : null,
      };
    });
  });

export const updateMemberFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => updateMemberSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "members.update");
    const prisma = getPrisma();
    const meta = getRequestMeta();

    return prisma.$transaction(async (tx) => {
      const existing = await tx.members.findFirst({ where: { id: data.memberId, organization_id: orgId } });
      if (!existing) throw AppError.notFound("Member");

      const updated = await tx.members.update({
        where: { id: existing.id },
        data: {
          date_of_birth: data.dateOfBirth ? new Date(data.dateOfBirth) : existing.date_of_birth,
          gender: data.gender ?? existing.gender,
          emergency_contact_name: data.emergencyContactName ?? existing.emergency_contact_name,
          emergency_contact_phone: data.emergencyContactPhone ?? existing.emergency_contact_phone,
        },
      });
      await logAuditEvent(
        {
          organizationId: orgId,
          actorUserId: session.userId,
          action: "member.updated",
          entityType: "member",
          entityId: updated.id,
          ...meta,
        },
        tx,
      );
      return { id: updated.id };
    });
  });

/**
 * Suspend / freeze / reinstate member profile WITHOUT deleting or blocking
 * their global Supabase Auth account (decoupled identity vs gym membership).
 */
export const setMemberStatusFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => memberStatusSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "members.suspend");
    const prisma = getPrisma();
    const meta = getRequestMeta();

    return prisma.$transaction(async (tx) => {
      const existing = await tx.members.findFirst({ where: { id: data.memberId, organization_id: orgId } });
      if (!existing) throw AppError.notFound("Member");
      if (data.status === "active" && !existing.user_id) {
        throw AppError.validation("A verified Auth account is required before activating a member.");
      }

      const updated = await tx.members.update({
        where: { id: existing.id },
        data: { status: data.status, status_reason: data.reason },
      });
      await logAuditEvent(
        {
          organizationId: orgId,
          actorUserId: session.userId,
          action: `member.status_${data.status}`,
          entityType: "member",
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
// Trainers (professional extension of employees; zero identity duplication)
// -----------------------------------------------------------------------------
export const listTrainersFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => listParamsSchema.parse(input ?? {}))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "trainers.view");
    const prisma = getPrisma();

    const rows = await prisma.trainers.findMany({
      where: { organization_id: orgId, ...(data.status ? { status: data.status } : {}) },
      include: {
        employees: {
          select: {
            employee_number: true,
            job_title: true,
            app_users: { select: { full_name: true } },
          },
        },
      },
      orderBy: { created_at: "desc" },
      take: data.pageSize,
    });

    return rows.map((t) => ({
      id: t.id,
      employeeId: t.employee_id,
      employeeNumber: t.employees.employee_number,
      fullName: t.employees.app_users?.full_name ?? "(Pending)",
      specialization: t.specialization,
      experienceYears: t.experience_years,
      status: t.status,
    }));
  });

export const createTrainerFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => createTrainerSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "trainers.create");
    const prisma = getPrisma();
    const meta = getRequestMeta();

    const employee = await prisma.employees.findFirst({
      where: { id: data.employeeId, organization_id: orgId },
      select: { id: true },
    });
    if (!employee) throw AppError.notFound("Employee in this organization");

    const dup = await prisma.trainers.findUnique({
      where: { organization_id_employee_id: { organization_id: orgId, employee_id: data.employeeId } },
      select: { id: true },
    });
    if (dup) throw AppError.conflict("This employee already has a trainer profile.");

    return prisma.$transaction(async (tx) => {
      const trainer = await tx.trainers.create({
        data: {
          organization_id: orgId,
          employee_id: data.employeeId,
          specialization: data.specialization ?? null,
          experience_years: data.experienceYears ?? null,
          bio: data.bio ?? null,
          certification_details: data.certifications,
          status: "active",
        },
      });
      await logAuditEvent(
        {
          organizationId: orgId,
          actorUserId: session.userId,
          action: "trainer.created",
          entityType: "trainer",
          entityId: trainer.id,
          ...meta,
        },
        tx,
      );
      return { id: trainer.id };
    });
  });

export const updateTrainerFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => updateTrainerSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "trainers.update");
    const prisma = getPrisma();
    const meta = getRequestMeta();

    return prisma.$transaction(async (tx) => {
      const existing = await tx.trainers.findFirst({ where: { id: data.trainerId, organization_id: orgId } });
      if (!existing) throw AppError.notFound("Trainer");

      const updated = await tx.trainers.update({
        where: { id: existing.id },
        data: {
          specialization: data.specialization ?? null,
          experience_years: data.experienceYears ?? null,
          bio: data.bio ?? null,
          certification_details: data.certifications,
          status: data.status,
        },
      });
      await logAuditEvent(
        {
          organizationId: orgId,
          actorUserId: session.userId,
          action: "trainer.updated",
          entityType: "trainer",
          entityId: updated.id,
          ...meta,
        },
        tx,
      );
      return { id: updated.id };
    });
  });
