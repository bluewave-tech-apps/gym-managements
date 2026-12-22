import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { AppError } from "@/lib/errors";
import { getPrisma } from "@/server/db/client";
import { requireActiveSession, requirePermission } from "@/server/auth/authorization";
import { resolveActiveOrgId } from "@/server/auth/context";
import { auditListQuerySchema, securityEventsQuerySchema } from "@/features/audit/schemas";
import type { PaginatedResult } from "@/types/api";

export interface AuditLogRow {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  actorName: string;
  source: string;
  requestId: string | null;
  changeCount: number;
  createdAt: string;
}

export const listAuditLogsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => auditListQuerySchema.parse(input ?? {}))
  .handler(async ({ data }): Promise<PaginatedResult<AuditLogRow>> => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "audit.view", data.branchId ?? null);
    const prisma = getPrisma();

    const where = {
      organization_id: orgId,
      ...(data.branchId ? { branch_id: data.branchId } : {}),
      ...(data.actorUserId ? { actor_user_id: data.actorUserId } : {}),
      ...(data.entityType ? { entity_type: data.entityType } : {}),
      ...(data.action ? { action: { contains: data.action, mode: "insensitive" as const } } : {}),
      ...(data.permissionOnly
        ? {
            OR: [
              { entity_type: { in: ["role", "user_role_assignment", "user_permission_override"] } },
              { action: { contains: "role", mode: "insensitive" as const } },
              { action: { contains: "permission", mode: "insensitive" as const } },
            ],
          }
        : {}),
    };

    const [totalItems, rows] = await Promise.all([
      prisma.audit_logs.count({ where }),
      prisma.audit_logs.findMany({
        where,
        include: {
          app_users: { select: { full_name: true } },
          _count: { select: { audit_log_changes: true } },
        },
        orderBy: { created_at: "desc" },
        skip: (data.page - 1) * data.pageSize,
        take: data.pageSize,
      }),
    ]);

    const totalPages = Math.max(1, Math.ceil(totalItems / data.pageSize));
    return {
      items: rows.map((l) => ({
        id: l.id,
        action: l.action,
        entityType: l.entity_type,
        entityId: l.entity_id,
        actorName: l.app_users?.full_name ?? "System",
        source: l.source,
        requestId: l.request_id,
        changeCount: l._count.audit_log_changes,
        createdAt: l.created_at.toISOString(),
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

export const getAuditLogDetailFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid().optional(), logId: z.string().uuid() }).strict().parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "audit.view");
    const prisma = getPrisma();

    const row = await prisma.audit_logs.findFirst({
      where: { id: data.logId, organization_id: orgId },
      include: {
        app_users: { select: { full_name: true, email: true } },
        audit_log_changes: true,
      },
    });
    if (!row) throw AppError.notFound("Audit log entry");
    return row;
  });

export interface SecurityEventRow {
  id: string;
  eventType: string;
  severity: string;
  actorName: string;
  targetName: string | null;
  requestId: string | null;
  createdAt: string;
}

export const listSecurityEventsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => securityEventsQuerySchema.parse(input ?? {}))
  .handler(async ({ data }): Promise<PaginatedResult<SecurityEventRow>> => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "security.view");
    const prisma = getPrisma();

    const where = {
      organization_id: orgId,
      ...(data.eventType ? { event_type: data.eventType } : {}),
      ...(data.severity ? { severity: data.severity } : {}),
      ...(data.suspiciousOnly
        ? {
            OR: [
              { severity: { in: ["high", "critical"] } },
              {
                event_type: {
                  in: [
                    "suspicious_auth",
                    "privilege_escalation_attempt",
                    "self_approval_attempt",
                    "invitation_abuse",
                  ],
                },
              },
            ],
          }
        : {}),
    };

    const [totalItems, rows] = await Promise.all([
      prisma.security_events.count({ where }),
      prisma.security_events.findMany({
        where,
        include: {
          app_users_security_events_actor_user_idToapp_users: { select: { full_name: true } },
          app_users_security_events_target_user_idToapp_users: { select: { full_name: true } },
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
        eventType: e.event_type,
        severity: e.severity,
        actorName: e.app_users_security_events_actor_user_idToapp_users?.full_name ?? "Anonymous/System",
        targetName: e.app_users_security_events_target_user_idToapp_users?.full_name ?? null,
        requestId: e.request_id,
        createdAt: e.created_at.toISOString(),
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
