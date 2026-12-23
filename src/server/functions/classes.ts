import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { AppError } from "@/lib/errors";
import { getPrisma } from "@/server/db/client";
import { requireActiveSession, requirePermission } from "@/server/auth/authorization";
import { resolveActiveOrgId } from "@/server/auth/context";
import { getRequestMeta } from "@/server/auth/cookies";
import { logAuditEvent } from "@/server/lib/audit";

export const listClassCatalogsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid().optional() }).strict().parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();
    const [categories, types] = await Promise.all([
      prisma.class_categories.findMany({
        where: { is_active: true, OR: [{ organization_id: null }, { organization_id: orgId }] },
        orderBy: { name: "asc" },
      }),
      prisma.class_types.findMany({
        where: { is_active: true, OR: [{ organization_id: null }, { organization_id: orgId }] },
        orderBy: { name: "asc" },
      }),
    ]);
    return {
      categories: categories.map((c) => ({ id: c.id, code: c.code, name: c.name })),
      types: types.map((t) => ({ id: t.id, code: t.code, name: t.name })),
    };
  });

export const listClassesFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid().optional(),
        status: z.enum(["draft", "active", "inactive", "cancelled", "archived"]).nullable().optional(),
      })
      .strict()
      .parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);

    const rows = await getPrisma().classes.findMany({
      where: {
        organization_id: orgId,
        ...(data.status ? { status: data.status } : {}),
      },
      include: {
        training_programs: { select: { id: true, name: true } },
        class_categories: { select: { id: true, name: true } },
        class_types: { select: { id: true, name: true } },
        _count: { select: { class_sessions: true, class_schedules: true } },
      },
      orderBy: { name: "asc" },
    });

    return rows.map((c) => ({
      id: c.id,
      code: c.code,
      name: c.name,
      description: c.description,
      trainingProgramId: c.training_program_id,
      programName: c.training_programs.name,
      categoryName: c.class_categories.name,
      typeName: c.class_types.name,
      durationMinutes: c.duration_minutes,
      minCapacity: c.min_capacity,
      maxCapacity: c.max_capacity,
      requiresFacility: c.requires_facility,
      pricingMode: c.pricing_mode,
      dropInPrice: c.drop_in_price ? Number(c.drop_in_price) : null,
      status: c.status,
      seriesCount: c._count.class_schedules,
      sessionCount: c._count.class_sessions,
    }));
  });

export const getClassDetailsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid().optional(), classId: z.string().uuid() }).strict().parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);

    const c = await getPrisma().classes.findFirst({
      where: { organization_id: orgId, id: data.classId },
      include: {
        training_programs: { select: { id: true, name: true } },
        class_categories: { select: { id: true, name: true } },
        class_types: { select: { id: true, name: true } },
        class_required_equipment: {
          include: {
            equipment_categories: { select: { id: true, name: true } },
            facility_types: { select: { id: true, name: true } },
          },
        },
        class_trainers: {
          include: {
            trainers: {
              include: { employees: { include: { app_users: { select: { full_name: true } } } } },
            },
          },
        },
      },
    });
    if (!c) throw AppError.notFound("Class");
    return {
      id: c.id,
      code: c.code,
      name: c.name,
      description: c.description,
      trainingProgramId: c.training_program_id,
      programName: c.training_programs.name,
      categoryName: c.class_categories.name,
      typeName: c.class_types.name,
      durationMinutes: c.duration_minutes,
      minCapacity: c.min_capacity,
      maxCapacity: c.max_capacity,
      requiresFacility: c.requires_facility,
      pricingMode: c.pricing_mode,
      status: c.status,
      requiredEquipment: c.class_required_equipment.map((e) => ({
        id: e.id,
        equipmentCategoryId: e.equipment_category_id,
        equipmentName: e.equipment_categories.name,
        minQuantity: e.min_quantity,
        preferredFacilityTypeName: e.facility_types?.name ?? null,
      })),
      eligibleTrainers: c.class_trainers.map((t) => ({
        trainerId: t.trainer_id,
        isPrimary: t.is_primary,
        name: t.trainers.employees.app_users?.full_name ?? t.trainers.employees.employee_number,
      })),
    };
  });

export const createClassFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid().optional(),
        trainingProgramId: z.string().uuid(),
        categoryId: z.string().uuid(),
        classTypeId: z.string().uuid(),
        code: z.string().trim().toUpperCase().min(1).max(32),
        name: z.string().trim().min(2).max(140),
        description: z.string().max(1000).optional(),
        durationMinutes: z.number().int().min(5).max(480),
        minCapacity: z.number().int().min(1).max(1000).default(1),
        maxCapacity: z.number().int().min(1).max(1000),
        requiresFacility: z.boolean().default(true),
        pricingMode: z.enum(["membership_included", "paid", "free"]).default("membership_included"),
        dropInPrice: z.number().nonnegative().nullable().optional(),
        status: z.enum(["draft", "active", "inactive"]).default("active"),
      })
      .strict()
      .superRefine((v, ctx) => {
        if (v.maxCapacity < v.minCapacity) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["maxCapacity"],
            message: "Max capacity must be >= min capacity.",
          });
        }
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "classes.create");
    const meta = getRequestMeta();

    return getPrisma().$transaction(async (tx) => {
      const c = await tx.classes.create({
        data: {
          organization_id: orgId,
          training_program_id: data.trainingProgramId,
          category_id: data.categoryId,
          class_type_id: data.classTypeId,
          code: data.code,
          name: data.name,
          description: data.description ?? null,
          duration_minutes: data.durationMinutes,
          min_capacity: data.minCapacity,
          max_capacity: data.maxCapacity,
          requires_facility: data.requiresFacility,
          pricing_mode: data.pricingMode,
          drop_in_price: data.pricingMode === "paid" ? (data.dropInPrice ?? 0) : null,
          status: data.status,
        },
      });
      await logAuditEvent(
        {
          organizationId: orgId,
          actorUserId: session.userId,
          action: "class.created",
          entityType: "class",
          entityId: c.id,
          ...meta,
        },
        tx,
      );
      return { id: c.id };
    });
  });

export const updateClassFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid().optional(),
        classId: z.string().uuid(),
        name: z.string().trim().min(2).max(140).optional(),
        durationMinutes: z.number().int().min(5).max(480).optional(),
        minCapacity: z.number().int().min(1).max(1000).optional(),
        maxCapacity: z.number().int().min(1).max(1000).optional(),
        requiresFacility: z.boolean().optional(),
        status: z.enum(["draft", "active", "inactive", "archived"]).optional(),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "classes.update");

    await getPrisma().classes.update({
      where: { id: data.classId },
      data: {
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.durationMinutes !== undefined ? { duration_minutes: data.durationMinutes } : {}),
        ...(data.minCapacity !== undefined ? { min_capacity: data.minCapacity } : {}),
        ...(data.maxCapacity !== undefined ? { max_capacity: data.maxCapacity } : {}),
        ...(data.requiresFacility !== undefined ? { requires_facility: data.requiresFacility } : {}),
        ...(data.status !== undefined ? { status: data.status } : {}),
      },
    });
    return { id: data.classId };
  });
