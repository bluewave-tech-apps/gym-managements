import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { AppError, ErrorCodes } from "@/lib/errors";
import { getPrisma } from "@/server/db/client";
import { requireActiveSession } from "@/server/auth/authorization";
import { resolveActiveOrgId } from "@/server/auth/context";
import { getRequestMeta } from "@/server/auth/cookies";
import { logAuditEvent } from "@/server/lib/audit";
import {
  TRAINING_PERM_GROUPS,
  hasAnyTrainingPermission,
  requireAnyTrainingPermission,
} from "@/server/training-programs/permissions";
import { getExerciseMediaSignedUrl, uploadExerciseMedia } from "@/server/training-programs/media";
import {
  createCatalogItemSchema,
  createExerciseSchema,
  updateExerciseSchema,
} from "@/features/training-programs/schemas";

export const listExerciseCatalogsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid().optional() }).strict().parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requireAnyTrainingPermission(session, orgId, TRAINING_PERM_GROUPS.exercisesView);
    const prisma = getPrisma();

    const [categories, muscleGroups, equipment, equipmentCategories] = await Promise.all([
      prisma.exercise_categories.findMany({
        where: { is_active: true, OR: [{ organization_id: null }, { organization_id: orgId }] },
        orderBy: [{ sort_order: "asc" }, { name: "asc" }],
      }),
      prisma.muscle_groups.findMany({
        where: { is_active: true, OR: [{ organization_id: null }, { organization_id: orgId }] },
        orderBy: [{ sort_order: "asc" }, { name: "asc" }],
      }),
      prisma.exercise_equipment.findMany({
        where: { is_active: true, OR: [{ organization_id: null }, { organization_id: orgId }] },
        orderBy: { name: "asc" },
      }),
      prisma.equipment_categories.findMany({
        where: { is_active: true, OR: [{ organization_id: null }, { organization_id: orgId }] },
        orderBy: { name: "asc" },
      }),
    ]);

    return {
      categories: categories.map((c) => ({
        id: c.id,
        code: c.code,
        name: c.name,
        nameAr: c.name_ar,
        isGlobal: c.organization_id === null,
        isSystem: c.is_system,
      })),
      muscleGroups: muscleGroups.map((m) => ({
        id: m.id,
        code: m.code,
        name: m.name,
        nameAr: m.name_ar,
        bodyRegion: m.body_region,
        isGlobal: m.organization_id === null,
        isSystem: m.is_system,
      })),
      equipment: equipment.map((e) => ({
        id: e.id,
        code: e.code,
        name: e.name,
        nameAr: e.name_ar,
        equipmentCategoryId: e.equipment_category_id,
        isGlobal: e.organization_id === null,
        isSystem: e.is_system,
      })),
      equipmentCategories: equipmentCategories.map((ec) => ({
        id: ec.id,
        code: ec.code,
        name: ec.name,
      })),
    };
  });

export const createExerciseCatalogItemFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => createCatalogItemSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);

    const permMap = {
      category: TRAINING_PERM_GROUPS.exercisesManageCategories,
      muscle_group: TRAINING_PERM_GROUPS.exercisesManageMuscles,
      equipment: TRAINING_PERM_GROUPS.exercisesManageEquipment,
      goal: TRAINING_PERM_GROUPS.goalsManage,
    } as const;
    await requireAnyTrainingPermission(session, orgId, permMap[data.kind]);

    if (data.isGlobal) {
      await requireAnyTrainingPermission(
        session,
        orgId,
        TRAINING_PERM_GROUPS.exercisesManageGlobal,
      );
    }

    const ownerOrgId = data.isGlobal ? null : orgId;
    const prisma = getPrisma();
    const meta = getRequestMeta();

    return prisma.$transaction(async (tx) => {
      let id = "";
      if (data.kind === "category") {
        const row = await tx.exercise_categories.create({
          data: {
            organization_id: ownerOrgId,
            code: data.code,
            name: data.name,
            name_ar: data.nameAr ?? null,
            description: data.description ?? null,
            sort_order: data.sortOrder,
            is_system: false,
            created_by: session.userId,
          },
        });
        id = row.id;
      } else if (data.kind === "muscle_group") {
        const row = await tx.muscle_groups.create({
          data: {
            organization_id: ownerOrgId,
            code: data.code,
            name: data.name,
            name_ar: data.nameAr ?? null,
            body_region: data.bodyRegion ?? "full_body",
            sort_order: data.sortOrder,
            is_system: false,
            created_by: session.userId,
          },
        });
        id = row.id;
      } else if (data.kind === "equipment") {
        const row = await tx.exercise_equipment.create({
          data: {
            organization_id: ownerOrgId,
            equipment_category_id: data.equipmentCategoryId ?? null,
            code: data.code,
            name: data.name,
            name_ar: data.nameAr ?? null,
            description: data.description ?? null,
            is_system: false,
            created_by: session.userId,
          },
        });
        id = row.id;
      } else {
        const row = await tx.training_goals.create({
          data: {
            organization_id: ownerOrgId,
            code: data.code,
            name: data.name,
            name_ar: data.nameAr ?? null,
            description: data.description ?? null,
            sort_order: data.sortOrder,
            is_system: false,
            created_by: session.userId,
          },
        });
        id = row.id;
      }

      await logAuditEvent(
        {
          organizationId: orgId,
          actorUserId: session.userId,
          action: `training_${data.kind}.created`,
          entityType: `training_${data.kind}`,
          entityId: id,
          ...meta,
        },
        tx,
      );
      return { id };
    });
  });

export const listExercisesFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid().optional(),
        search: z.string().max(100).optional(),
        scope: z.enum(["all", "global", "custom"]).default("all"),
        status: z.enum(["active", "archived", "all"]).default("active"),
        categoryId: z.string().uuid().optional(),
        equipmentId: z.string().uuid().optional(),
        exerciseType: z.string().optional(),
        difficultyLevel: z.string().optional(),
        page: z.number().int().min(1).default(1),
        pageSize: z.number().int().min(1).max(100).default(24),
      })
      .strict()
      .parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requireAnyTrainingPermission(session, orgId, TRAINING_PERM_GROUPS.exercisesView);
    const prisma = getPrisma();

    const scopeWhere =
      data.scope === "global"
        ? { organization_id: null }
        : data.scope === "custom"
          ? { organization_id: orgId }
          : { OR: [{ organization_id: null }, { organization_id: orgId }] };

    const where = {
      AND: [
        scopeWhere,
        data.status === "all" ? {} : { status: data.status },
        data.categoryId ? { category_id: data.categoryId } : {},
        data.equipmentId ? { equipment_id: data.equipmentId } : {},
        data.exerciseType ? { exercise_type: data.exerciseType } : {},
        data.difficultyLevel ? { difficulty_level: data.difficultyLevel } : {},
        data.search
          ? {
              OR: [
                { name: { contains: data.search, mode: "insensitive" as const } },
                { name_ar: { contains: data.search, mode: "insensitive" as const } },
                { code: { contains: data.search, mode: "insensitive" as const } },
              ],
            }
          : {},
      ],
    };

    const [total, rows] = await Promise.all([
      prisma.exercises.count({ where }),
      prisma.exercises.findMany({
        where,
        include: {
          exercise_categories: { select: { id: true, name: true, name_ar: true } },
          exercise_equipment: { select: { id: true, name: true, name_ar: true } },
          exercise_muscle_groups: {
            include: { muscle_groups: { select: { id: true, name: true, name_ar: true } } },
          },
        },
        orderBy: [{ organization_id: "asc" }, { name: "asc" }],
        skip: (data.page - 1) * data.pageSize,
        take: data.pageSize,
      }),
    ]);

    const items = await Promise.all(
      rows.map(async (r) => ({
        id: r.id,
        code: r.code,
        name: r.name,
        nameAr: r.name_ar,
        description: r.description,
        isGlobal: r.organization_id === null,
        sourceGlobalExerciseId: r.source_global_exercise_id,
        categoryId: r.category_id,
        categoryName: r.exercise_categories.name,
        equipmentId: r.equipment_id,
        equipmentName: r.exercise_equipment?.name ?? null,
        exerciseType: r.exercise_type,
        difficultyLevel: r.difficulty_level,
        defaultMeasurementType: r.default_measurement_type,
        status: r.status,
        imageUrl: await getExerciseMediaSignedUrl(r.image_path),
        videoUrl: r.video_url,
        primaryMuscles: r.exercise_muscle_groups
          .filter((m) => m.muscle_role === "primary")
          .map((m) => m.muscle_groups.name),
        secondaryMuscles: r.exercise_muscle_groups
          .filter((m) => m.muscle_role === "secondary")
          .map((m) => m.muscle_groups.name),
      })),
    );

    return {
      items,
      total,
      page: data.page,
      pageSize: data.pageSize,
      totalPages: Math.max(1, Math.ceil(total / data.pageSize)),
    };
  });

export const getExerciseFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z
      .object({ organizationId: z.string().uuid().optional(), exerciseId: z.string().uuid() })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requireAnyTrainingPermission(session, orgId, TRAINING_PERM_GROUPS.exercisesView);

    const ex = await getPrisma().exercises.findFirst({
      where: {
        id: data.exerciseId,
        OR: [{ organization_id: null }, { organization_id: orgId }],
      },
      include: {
        exercise_categories: { select: { id: true, name: true, name_ar: true } },
        exercise_equipment: { select: { id: true, name: true, name_ar: true } },
        exercise_muscle_groups: {
          include: { muscle_groups: { select: { id: true, name: true, name_ar: true } } },
        },
        _count: {
          select: {
            training_session_exercises: true,
            member_program_exercises: true,
            member_exercise_logs: true,
          },
        },
      },
    });
    if (!ex) throw AppError.notFound("Exercise");

    const canManageGlobal = await hasAnyTrainingPermission(
      session,
      orgId,
      TRAINING_PERM_GROUPS.exercisesManageGlobal,
    );

    return {
      id: ex.id,
      code: ex.code,
      name: ex.name,
      nameAr: ex.name_ar,
      description: ex.description,
      instructions: ex.instructions,
      safetyInstructions: ex.safety_instructions,
      isGlobal: ex.organization_id === null,
      canEdit: ex.organization_id === null ? canManageGlobal : true,
      sourceGlobalExerciseId: ex.source_global_exercise_id,
      categoryId: ex.category_id,
      categoryName: ex.exercise_categories.name,
      equipmentId: ex.equipment_id,
      equipmentName: ex.exercise_equipment?.name ?? null,
      exerciseType: ex.exercise_type,
      difficultyLevel: ex.difficulty_level,
      defaultMeasurementType: ex.default_measurement_type,
      imageUrl: await getExerciseMediaSignedUrl(ex.image_path),
      videoSignedUrl: await getExerciseMediaSignedUrl(ex.video_path),
      videoUrl: ex.video_url,
      status: ex.status,
      archivedAt: ex.archived_at?.toISOString() ?? null,
      primaryMuscleGroupIds: ex.exercise_muscle_groups
        .filter((m) => m.muscle_role === "primary")
        .map((m) => m.muscle_group_id),
      secondaryMuscleGroupIds: ex.exercise_muscle_groups
        .filter((m) => m.muscle_role === "secondary")
        .map((m) => m.muscle_group_id),
      primaryMuscles: ex.exercise_muscle_groups
        .filter((m) => m.muscle_role === "primary")
        .map((m) => m.muscle_groups.name),
      secondaryMuscles: ex.exercise_muscle_groups
        .filter((m) => m.muscle_role === "secondary")
        .map((m) => m.muscle_groups.name),
      usageCount:
        ex._count.training_session_exercises +
        ex._count.member_program_exercises +
        ex._count.member_exercise_logs,
      createdAt: ex.created_at.toISOString(),
      updatedAt: ex.updated_at.toISOString(),
    };
  });

export const createExerciseFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => createExerciseSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);

    if (data.isGlobal) {
      await requireAnyTrainingPermission(
        session,
        orgId,
        TRAINING_PERM_GROUPS.exercisesManageGlobal,
      );
    } else {
      await requireAnyTrainingPermission(session, orgId, TRAINING_PERM_GROUPS.exercisesCreate);
    }

    const prisma = getPrisma();
    const meta = getRequestMeta();
    const ownerOrgId = data.isGlobal ? null : orgId;

    const category = await prisma.exercise_categories.findFirst({
      where: {
        id: data.categoryId,
        is_active: true,
        OR: [{ organization_id: null }, { organization_id: orgId }],
      },
    });
    if (!category) throw new AppError(ErrorCodes.VALIDATION, "Invalid exercise category.");

    if (data.equipmentId) {
      const eq = await prisma.exercise_equipment.findFirst({
        where: {
          id: data.equipmentId,
          is_active: true,
          OR: [{ organization_id: null }, { organization_id: orgId }],
        },
      });
      if (!eq) throw new AppError(ErrorCodes.VALIDATION, "Invalid exercise equipment.");
    }

    const uniqueSecondary = data.secondaryMuscleGroupIds.filter(
      (id) => !data.primaryMuscleGroupIds.includes(id),
    );

    return prisma.$transaction(async (tx) => {
      const ex = await tx.exercises.create({
        data: {
          organization_id: ownerOrgId,
          category_id: data.categoryId,
          equipment_id: data.equipmentId ?? null,
          code: data.code,
          name: data.name,
          name_ar: data.nameAr ?? null,
          description: data.description ?? null,
          instructions: data.instructions ?? null,
          safety_instructions: data.safetyInstructions ?? null,
          exercise_type: data.exerciseType,
          difficulty_level: data.difficultyLevel,
          default_measurement_type: data.defaultMeasurementType,
          video_url: data.videoUrl ?? null,
          status: "active",
          created_by: session.userId,
          updated_by: session.userId,
        },
      });

      const muscleRows = [
        ...data.primaryMuscleGroupIds.map((id) => ({
          exercise_id: ex.id,
          muscle_group_id: id,
          muscle_role: "primary",
        })),
        ...uniqueSecondary.map((id) => ({
          exercise_id: ex.id,
          muscle_group_id: id,
          muscle_role: "secondary",
        })),
      ];
      if (muscleRows.length > 0) {
        await tx.exercise_muscle_groups.createMany({ data: muscleRows, skipDuplicates: true });
      }

      await logAuditEvent(
        {
          organizationId: orgId,
          actorUserId: session.userId,
          action: data.isGlobal ? "exercise.global_created" : "exercise.created",
          entityType: "exercise",
          entityId: ex.id,
          ...meta,
        },
        tx,
      );
      return { id: ex.id };
    });
  });

export const updateExerciseFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => updateExerciseSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();
    const meta = getRequestMeta();

    const existing = await prisma.exercises.findFirst({
      where: {
        id: data.exerciseId,
        OR: [{ organization_id: null }, { organization_id: orgId }],
      },
    });
    if (!existing) throw AppError.notFound("Exercise");

    if (existing.organization_id === null) {
      await requireAnyTrainingPermission(
        session,
        orgId,
        TRAINING_PERM_GROUPS.exercisesManageGlobal,
      );
    } else {
      await requireAnyTrainingPermission(session, orgId, TRAINING_PERM_GROUPS.exercisesUpdate);
    }

    return prisma.$transaction(async (tx) => {
      await tx.exercises.update({
        where: { id: existing.id },
        data: {
          category_id: data.categoryId ?? existing.category_id,
          equipment_id: data.equipmentId !== undefined ? data.equipmentId : existing.equipment_id,
          name: data.name ?? existing.name,
          name_ar: data.nameAr !== undefined ? data.nameAr : existing.name_ar,
          description: data.description !== undefined ? data.description : existing.description,
          instructions: data.instructions !== undefined ? data.instructions : existing.instructions,
          safety_instructions:
            data.safetyInstructions !== undefined
              ? data.safetyInstructions
              : existing.safety_instructions,
          exercise_type: data.exerciseType ?? existing.exercise_type,
          difficulty_level: data.difficultyLevel ?? existing.difficulty_level,
          default_measurement_type:
            data.defaultMeasurementType ?? existing.default_measurement_type,
          video_url: data.videoUrl !== undefined ? data.videoUrl : existing.video_url,
          updated_by: session.userId,
        },
      });

      if (data.primaryMuscleGroupIds) {
        const uniqueSecondary = (data.secondaryMuscleGroupIds ?? []).filter(
          (id) => !data.primaryMuscleGroupIds?.includes(id),
        );
        await tx.exercise_muscle_groups.deleteMany({ where: { exercise_id: existing.id } });
        await tx.exercise_muscle_groups.createMany({
          data: [
            ...data.primaryMuscleGroupIds.map((id) => ({
              exercise_id: existing.id,
              muscle_group_id: id,
              muscle_role: "primary",
            })),
            ...uniqueSecondary.map((id) => ({
              exercise_id: existing.id,
              muscle_group_id: id,
              muscle_role: "secondary",
            })),
          ],
          skipDuplicates: true,
        });
      }

      await logAuditEvent(
        {
          organizationId: orgId,
          actorUserId: session.userId,
          action: "exercise.updated",
          entityType: "exercise",
          entityId: existing.id,
          ...meta,
        },
        tx,
      );
      return { id: existing.id };
    });
  });

export const cloneGlobalExerciseFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid().optional(),
        globalExerciseId: z.string().uuid(),
        customName: z.string().trim().min(2).max(140).optional(),
        customCode: z
          .string()
          .trim()
          .toLowerCase()
          .regex(/^[a-z][a-z0-9_-]{1,63}$/)
          .optional(),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requireAnyTrainingPermission(session, orgId, TRAINING_PERM_GROUPS.exercisesCreate);
    const prisma = getPrisma();
    const meta = getRequestMeta();

    const source = await prisma.exercises.findFirst({
      where: { id: data.globalExerciseId, organization_id: null },
      include: { exercise_muscle_groups: true },
    });
    if (!source) throw AppError.notFound("Global exercise");

    const code = data.customCode ?? `${source.code}_custom_${Date.now().toString(36).slice(-4)}`;
    const name = data.customName ?? `${source.name} (Custom)`;

    return prisma.$transaction(async (tx) => {
      const cloned = await tx.exercises.create({
        data: {
          organization_id: orgId,
          source_global_exercise_id: source.id,
          category_id: source.category_id,
          equipment_id: source.equipment_id,
          code: code.slice(0, 64),
          name: name.slice(0, 140),
          name_ar: source.name_ar,
          description: source.description,
          instructions: source.instructions,
          safety_instructions: source.safety_instructions,
          exercise_type: source.exercise_type,
          difficulty_level: source.difficulty_level,
          default_measurement_type: source.default_measurement_type,
          image_path: source.image_path,
          video_path: source.video_path,
          video_url: source.video_url,
          status: "active",
          created_by: session.userId,
          updated_by: session.userId,
        },
      });
      if (source.exercise_muscle_groups.length > 0) {
        await tx.exercise_muscle_groups.createMany({
          data: source.exercise_muscle_groups.map((m) => ({
            exercise_id: cloned.id,
            muscle_group_id: m.muscle_group_id,
            muscle_role: m.muscle_role,
          })),
          skipDuplicates: true,
        });
      }
      await logAuditEvent(
        {
          organizationId: orgId,
          actorUserId: session.userId,
          action: "exercise.cloned_from_global",
          entityType: "exercise",
          entityId: cloned.id,
          ...meta,
        },
        tx,
      );
      return { id: cloned.id };
    });
  });

export const setExerciseStatusFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid().optional(),
        exerciseId: z.string().uuid(),
        status: z.enum(["active", "archived"]),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();
    const meta = getRequestMeta();

    const ex = await prisma.exercises.findFirst({
      where: {
        id: data.exerciseId,
        OR: [{ organization_id: null }, { organization_id: orgId }],
      },
    });
    if (!ex) throw AppError.notFound("Exercise");

    if (ex.organization_id === null) {
      await requireAnyTrainingPermission(
        session,
        orgId,
        TRAINING_PERM_GROUPS.exercisesManageGlobal,
      );
    } else {
      await requireAnyTrainingPermission(session, orgId, TRAINING_PERM_GROUPS.exercisesArchive);
    }

    return prisma.$transaction(async (tx) => {
      await tx.exercises.update({
        where: { id: ex.id },
        data: {
          status: data.status,
          archived_at: data.status === "archived" ? new Date() : null,
          updated_by: session.userId,
        },
      });
      await logAuditEvent(
        {
          organizationId: orgId,
          actorUserId: session.userId,
          action: data.status === "archived" ? "exercise.archived" : "exercise.restored",
          entityType: "exercise",
          entityId: ex.id,
          ...meta,
        },
        tx,
      );
      return { id: ex.id, status: data.status };
    });
  });

export const uploadExerciseMediaFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid().optional(),
        exerciseId: z.string().uuid(),
        fileName: z.string().min(1).max(200),
        mimeType: z.string().min(3).max(80),
        base64Content: z.string().min(1).max(70_000_000, "File exceeds maximum allowed upload size."),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();

    const ex = await prisma.exercises.findFirst({
      where: {
        id: data.exerciseId,
        OR: [{ organization_id: null }, { organization_id: orgId }],
      },
    });
    if (!ex) throw AppError.notFound("Exercise");

    if (ex.organization_id === null) {
      await requireAnyTrainingPermission(
        session,
        orgId,
        TRAINING_PERM_GROUPS.exercisesManageGlobal,
      );
    } else {
      await requireAnyTrainingPermission(session, orgId, TRAINING_PERM_GROUPS.exercisesUpdate);
    }

    const uploaded = await uploadExerciseMedia({
      scopePrefix: ex.organization_id ?? "global",
      exerciseId: ex.id,
      fileName: data.fileName,
      mimeType: data.mimeType,
      base64Content: data.base64Content,
    });

    await prisma.exercises.update({
      where: { id: ex.id },
      data:
        uploaded.kind === "image"
          ? { image_path: uploaded.path, updated_by: session.userId }
          : { video_path: uploaded.path, updated_by: session.userId },
    });

    return {
      path: uploaded.path,
      kind: uploaded.kind,
      url: await getExerciseMediaSignedUrl(uploaded.path),
    };
  });
