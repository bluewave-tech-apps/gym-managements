import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { AppError } from "@/lib/errors";
import { getPrisma } from "@/server/db/client";
import { requireActiveSession } from "@/server/auth/authorization";
import { resolveActiveOrgId } from "@/server/auth/context";
import { getRequestMeta } from "@/server/auth/cookies";
import { logAuditEvent } from "@/server/lib/audit";
import {
  TRAINING_PERM_GROUPS,
  requireAnyTrainingPermission,
} from "@/server/training-programs/permissions";

export const listProgramCatalogsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid().optional() }).strict().parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requireAnyTrainingPermission(session, orgId, TRAINING_PERM_GROUPS.programsView);
    const prisma = getPrisma();

    const [categories, levels] = await Promise.all([
      prisma.training_program_categories.findMany({
        where: { is_active: true, OR: [{ organization_id: null }, { organization_id: orgId }] },
        orderBy: { name: "asc" },
      }),
      prisma.training_levels.findMany({
        where: { is_active: true, OR: [{ organization_id: null }, { organization_id: orgId }] },
        orderBy: { sort_order: "asc" },
      }),
    ]);

    return {
      categories: categories.map((c) => ({ id: c.id, code: c.code, name: c.name })),
      levels: levels.map((l) => ({ id: l.id, code: l.code, name: l.name })),
    };
  });

export const ensureDefaultProgramCategoryFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid().optional(),
        code: z.string().trim().toLowerCase().regex(/^[a-z][a-z0-9_]{1,49}$/),
        name: z.string().trim().min(2).max(100),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requireAnyTrainingPermission(session, orgId, TRAINING_PERM_GROUPS.programsCreate);
    const prisma = getPrisma();
    const existing = await prisma.training_program_categories.findFirst({
      where: { code: data.code, OR: [{ organization_id: null }, { organization_id: orgId }] },
    });
    if (existing) return { id: existing.id, name: existing.name };
    const created = await prisma.training_program_categories.create({
      data: { organization_id: orgId, code: data.code, name: data.name, is_system: false, is_active: true },
    });
    return { id: created.id, name: created.name };
  });

export const listTrainingProgramsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid().optional() }).strict().parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requireAnyTrainingPermission(session, orgId, TRAINING_PERM_GROUPS.programsView);

    const prisma = getPrisma();
    const rows = await prisma.training_programs.findMany({
      where: { organization_id: orgId },
      include: {
        training_program_categories: { select: { name: true } },
        training_levels: { select: { name: true } },
        _count: {
          select: {
            classes: true,
          },
        },
      },
      orderBy: { created_at: "desc" },
    });

    const programIds = rows.map((p) => p.id);
    const versionCounts =
      programIds.length > 0
        ? await prisma.training_program_versions.groupBy({
            by: ["program_id"],
            where: {
              organization_id: orgId,
              program_id: { in: programIds },
            },
            _count: { id: true },
          })
        : [];
    const versionCountByProgram = new Map<string, number>(
      versionCounts.map((v) => [v.program_id, v._count.id]),
    );

    return rows.map((p) => ({
      id: p.id,
      code: p.code,
      name: p.name,
      description: p.description,
      programKind: p.program_kind,
      categoryName: p.training_program_categories.name,
      levelName: p.training_levels?.name ?? null,
      accessModel: p.access_model,
      status: p.status,
      classCount: p._count.classes,
      versionCount: versionCountByProgram.get(p.id) ?? 0,
      currentPublishedVersionId: p.current_published_version_id,
      createdAt: p.created_at.toISOString(),
    }));
  });

export const getTrainingProgramFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid().optional(), programId: z.string().uuid() }).strict().parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requireAnyTrainingPermission(session, orgId, TRAINING_PERM_GROUPS.programsView);

    const p = await getPrisma().training_programs.findFirst({
      where: { organization_id: orgId, id: data.programId },
      include: {
        training_program_categories: { select: { id: true, name: true } },
        training_levels: { select: { id: true, name: true } },
        classes: { select: { id: true, code: true, name: true, status: true, duration_minutes: true, max_capacity: true } },
      },
    });
    if (!p) throw AppError.notFound("Training program");
    return {
      id: p.id,
      code: p.code,
      name: p.name,
      description: p.description,
      categoryName: p.training_program_categories.name,
      levelName: p.training_levels?.name ?? null,
      accessModel: p.access_model,
      status: p.status,
      classes: p.classes,
    };
  });

export const createTrainingProgramFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid().optional(),
        categoryId: z.string().uuid(),
        levelId: z.string().uuid().nullable().optional(),
        code: z.string().trim().toUpperCase().min(1).max(32),
        name: z.string().trim().min(2).max(140),
        description: z.string().max(1000).optional(),
        accessModel: z.enum(["free", "membership_included", "paid"]).default("membership_included"),
        standalonePrice: z.number().nonnegative().nullable().optional(),
        publishImmediately: z.boolean().default(true),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requireAnyTrainingPermission(session, orgId, TRAINING_PERM_GROUPS.programsCreate);
    const meta = getRequestMeta();

    return getPrisma().$transaction(async (tx) => {
      const p = await tx.training_programs.create({
        data: {
          organization_id: orgId,
          category_id: data.categoryId,
          level_id: data.levelId ?? null,
          code: data.code,
          name: data.name,
          description: data.description ?? null,
          access_model: data.accessModel,
          standalone_price: data.accessModel === "paid" ? (data.standalonePrice ?? 0) : null,
          status: data.publishImmediately ? "published" : "draft",
          published_at: data.publishImmediately ? new Date() : null,
          created_by: session.userId,
        },
      });
      await logAuditEvent(
        {
          organizationId: orgId,
          actorUserId: session.userId,
          action: "training_program.created",
          entityType: "training_program",
          entityId: p.id,
          ...meta,
        },
        tx,
      );
      return { id: p.id };
    });
  });
