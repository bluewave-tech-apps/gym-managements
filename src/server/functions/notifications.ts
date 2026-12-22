import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { AppError } from "@/lib/errors";
import { getPrisma } from "@/server/db/client";
import { checkUserPermission, requireActiveSession, requirePermission } from "@/server/auth/authorization";
import { resolveActiveOrgId } from "@/server/auth/context";
import type { JsonObject } from "@/types/api";

export const listNotificationsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid().optional(),
        branchId: z.string().uuid().nullable().optional(),
        definitionCode: z.string().max(64).optional(),
        page: z.number().int().min(1).default(1),
        pageSize: z.number().int().min(1).max(100).default(25),
      })
      .strict()
      .parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const allowed =
      session.isPlatformAdmin ||
      (await checkUserPermission(session.userId, orgId, "membership_reports.view", data.branchId ?? null))
        .allowed ||
      (await checkUserPermission(session.userId, orgId, "settings.view")).allowed;
    if (!allowed) throw AppError.forbidden("You do not have permission to view notifications.");

    const prisma = getPrisma();
    const where = {
      organization_id: orgId,
      ...(data.branchId ? { branch_id: data.branchId } : {}),
      ...(data.definitionCode ? { definition_code: data.definitionCode } : {}),
    };

    const [totalItems, rows] = await Promise.all([
      prisma.notifications.count({ where }),
      prisma.notifications.findMany({
        where,
        orderBy: { created_at: "desc" },
        skip: (data.page - 1) * data.pageSize,
        take: data.pageSize,
      }),
    ]);

    return {
      items: rows.map((n) => ({
        id: n.id,
        definitionCode: n.definition_code,
        entityType: n.entity_type,
        entityId: n.entity_id,
        channel: n.channel,
        status: n.status,
        dedupeKey: n.dedupe_key,
        payload: (n.payload as JsonObject | null) ?? {},
        createdAt: n.created_at.toISOString(),
      })),
      totalItems,
    };
  });

export const listNotificationDefinitionsFn = createServerFn({ method: "GET" }).handler(async () => {
  const session = await requireActiveSession();
  const orgId = resolveActiveOrgId(session, undefined);
  await requirePermission(session, orgId, "settings.manage");
  const prisma = getPrisma();
  const rows = await prisma.notification_definitions.findMany({ orderBy: { code: "asc" } });
  return rows.map((r) => ({
    id: r.id,
    code: r.code,
    name: r.name,
    channel: r.channel,
    subjectTemplate: r.subject_template,
    bodyTemplate: r.body_template,
    isActive: r.is_active,
  }));
});

export const updateNotificationDefinitionFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        id: z.string().uuid(),
        channel: z.enum(["in_app", "email", "sms", "whatsapp", "push"]),
        isActive: z.boolean(),
        bodyTemplate: z.string().trim().min(5).max(2000),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, undefined);
    await requirePermission(session, orgId, "settings.manage");
    const prisma = getPrisma();
    const updated = await prisma.notification_definitions.update({
      where: { id: data.id },
      data: { channel: data.channel, is_active: data.isActive, body_template: data.bodyTemplate },
    });
    return { id: updated.id };
  });
