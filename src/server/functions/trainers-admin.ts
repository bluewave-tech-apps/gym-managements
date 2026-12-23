import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { AppError } from "@/lib/errors";
import { getPrisma } from "@/server/db/client";
import { requireActiveSession, requirePermission } from "@/server/auth/authorization";
import { resolveActiveOrgId } from "@/server/auth/context";
import { getRequestMeta } from "@/server/auth/cookies";
import { logAuditEvent } from "@/server/lib/audit";
import { dateToIsoDate, dbTimeToHm } from "@/server/scheduling/timezone";

export const listTrainersDetailedFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid().optional(),
        branchId: z.string().uuid().nullable().optional(),
        status: z.enum(["active", "inactive"]).nullable().optional(),
      })
      .strict()
      .parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);

    const rows = await getPrisma().trainers.findMany({
      where: {
        organization_id: orgId,
        ...(data.status ? { status: data.status } : {}),
        ...(data.branchId
          ? { trainer_branch_assignments: { some: { branch_id: data.branchId, status: "active" } } }
          : {}),
      },
      include: {
        employees: {
          include: {
            app_users: { select: { full_name: true, email: true } },
            branches: { select: { name: true } },
          },
        },
        trainer_branch_assignments: {
          where: { status: "active" },
          include: { branches: { select: { id: true, name: true } } },
        },
        trainer_program_qualifications: {
          where: { status: "active" },
          include: { training_programs: { select: { id: true, name: true } } },
        },
      },
      orderBy: { created_at: "desc" },
    });

    return rows.map((t) => ({
      id: t.id,
      employeeId: t.employee_id,
      name: t.employees.app_users?.full_name ?? t.employees.employee_number,
      email: t.employees.app_users?.email ?? null,
      primaryBranchName: t.employees.branches?.name ?? null,
      specialization: t.specialization,
      experienceYears: t.experience_years,
      status: t.status,
      branches: t.trainer_branch_assignments.map((b) => ({
        branchId: b.branch_id,
        branchName: b.branches.name,
        isPrimary: b.is_primary,
      })),
      qualifications: t.trainer_program_qualifications.map((q) => ({
        programId: q.program_id,
        programName: q.training_programs.name,
      })),
    }));
  });

export const getTrainerDetailsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid().optional(), trainerId: z.string().uuid() }).strict().parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "trainers.view");

    const t = await getPrisma().trainers.findFirst({
      where: { organization_id: orgId, id: data.trainerId },
      include: {
        employees: { include: { app_users: { select: { full_name: true, email: true } } } },
        trainer_branch_assignments: { include: { branches: { select: { id: true, name: true } } } },
        trainer_availabilities: { orderBy: [{ day_of_week: "asc" }, { specific_date: "desc" }] },
        trainer_certifications: { orderBy: { expiry_date: "asc" } },
        trainer_program_qualifications: { include: { training_programs: { select: { id: true, name: true } } } },
      },
    });
    if (!t) throw AppError.notFound("Trainer");

    return {
      id: t.id,
      employeeId: t.employee_id,
      name: t.employees.app_users?.full_name ?? t.employees.employee_number,
      email: t.employees.app_users?.email ?? null,
      specialization: t.specialization,
      experienceYears: t.experience_years,
      bio: t.bio,
      status: t.status,
      branches: t.trainer_branch_assignments.map((b) => ({
        id: b.id,
        branchId: b.branch_id,
        branchName: b.branches.name,
        isPrimary: b.is_primary,
        status: b.status,
      })),
      availabilities: t.trainer_availabilities.map((a) => ({
        id: a.id,
        branchId: a.branch_id,
        dayOfWeek: a.day_of_week,
        specificDate: a.specific_date ? dateToIsoDate(a.specific_date) : null,
        startTime: dbTimeToHm(a.start_time),
        endTime: dbTimeToHm(a.end_time),
        availabilityType: a.availability_type,
        notes: a.notes,
      })),
      certifications: t.trainer_certifications.map((c) => ({
        id: c.id,
        category: c.category,
        name: c.name,
        issuingBody: c.issuing_body,
        issuedDate: dateToIsoDate(c.issued_date),
        expiryDate: c.expiry_date ? dateToIsoDate(c.expiry_date) : null,
        status: c.status,
      })),
      qualifications: t.trainer_program_qualifications.map((q) => ({
        id: q.id,
        programId: q.program_id,
        programName: q.training_programs.name,
        status: q.status,
      })),
    };
  });

export const createTrainerProfileFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid().optional(),
        employeeId: z.string().uuid(),
        branchIds: z.array(z.string().uuid()).min(1),
        specialization: z.string().trim().max(120).optional(),
        experienceYears: z.number().int().min(0).max(80).nullable().optional(),
        bio: z.string().max(1000).optional(),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "trainers.create");
    const meta = getRequestMeta();

    return getPrisma().$transaction(async (tx) => {
      const existing = await tx.trainers.findFirst({
        where: { organization_id: orgId, employee_id: data.employeeId },
      });
      if (existing) throw AppError.conflict("A trainer profile already exists for this employee.");

      const trainer = await tx.trainers.create({
        data: {
          organization_id: orgId,
          employee_id: data.employeeId,
          specialization: data.specialization ?? null,
          experience_years: data.experienceYears ?? null,
          bio: data.bio ?? null,
          status: "active",
        },
      });

      for (let i = 0; i < data.branchIds.length; i++) {
        await tx.trainer_branch_assignments.create({
          data: {
            organization_id: orgId,
            trainer_id: trainer.id,
            branch_id: data.branchIds[i]!,
            is_primary: i === 0,
            status: "active",
          },
        });
      }

      await logAuditEvent(
        {
          organizationId: orgId,
          branchId: data.branchIds[0] ?? null,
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

export const addTrainerBranchFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid().optional(),
        trainerId: z.string().uuid(),
        branchId: z.string().uuid(),
        isPrimary: z.boolean().default(false),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "trainers.assign_branch", data.branchId);

    const prisma = getPrisma();
    const existing = await prisma.trainer_branch_assignments.findFirst({
      where: { organization_id: orgId, trainer_id: data.trainerId, branch_id: data.branchId, status: "active" },
    });
    if (existing) return { id: existing.id };

    const created = await prisma.trainer_branch_assignments.create({
      data: {
        organization_id: orgId,
        trainer_id: data.trainerId,
        branch_id: data.branchId,
        is_primary: data.isPrimary,
        status: "active",
      },
    });
    return { id: created.id };
  });

export const addTrainerAvailabilityFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid().optional(),
        trainerId: z.string().uuid(),
        branchId: z.string().uuid().nullable().optional(),
        dayOfWeek: z.number().int().min(0).max(6).nullable().optional(),
        specificDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
        startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
        endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
        availabilityType: z.enum(["available", "unavailable"]),
        notes: z.string().max(300).optional(),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "trainers.manage_availability", data.branchId ?? null);

    if ((data.dayOfWeek !== null && data.dayOfWeek !== undefined) === Boolean(data.specificDate)) {
      throw AppError.validation("Specify either a recurring day of week OR a specific date.");
    }
    if (data.endTime <= data.startTime) {
      throw AppError.validation("End time must be after start time.");
    }

    const created = await getPrisma().trainer_availabilities.create({
      data: {
        organization_id: orgId,
        trainer_id: data.trainerId,
        branch_id: data.branchId ?? null,
        day_of_week: data.dayOfWeek ?? null,
        specific_date: data.specificDate ? new Date(`${data.specificDate}T00:00:00Z`) : null,
        start_time: new Date(`1970-01-01T${data.startTime}:00Z`),
        end_time: new Date(`1970-01-01T${data.endTime}:00Z`),
        availability_type: data.availabilityType,
        notes: data.notes ?? null,
      },
    });
    return { id: created.id };
  });

export const addTrainerQualificationFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid().optional(),
        trainerId: z.string().uuid(),
        programId: z.string().uuid(),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "training_programs.assign_trainers");

    const row = await getPrisma().trainer_program_qualifications.upsert({
      where: { trainer_id_program_id: { trainer_id: data.trainerId, program_id: data.programId } },
      update: { status: "active", verified_by: session.userId },
      create: {
        organization_id: orgId,
        trainer_id: data.trainerId,
        program_id: data.programId,
        status: "active",
        verified_by: session.userId,
      },
    });
    return { id: row.id };
  });

export const listEmployeesForTrainerFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid().optional() }).strict().parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "trainers.view");

    const rows = await getPrisma().employees.findMany({
      where: { organization_id: orgId },
      include: { app_users: { select: { full_name: true, email: true } } },
      orderBy: { created_at: "desc" },
      take: 200,
    });
    return rows.map((e) => ({
      id: e.id,
      employeeNumber: e.employee_number,
      name: e.app_users?.full_name ?? e.employee_number,
      email: e.app_users?.email ?? null,
    }));
  });
