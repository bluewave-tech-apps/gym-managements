import { z } from "zod";

export const auditListQuerySchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    branchId: z.string().uuid().optional(),
    actorUserId: z.string().uuid().optional(),
    entityType: z.string().trim().max(100).optional(),
    action: z.string().trim().max(100).optional(),
    permissionOnly: z.boolean().default(false),
    page: z.number().int().min(1).default(1),
    pageSize: z.number().int().min(1).max(100).default(25),
  })
  .strict();

export const securityEventsQuerySchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    eventType: z.string().trim().max(64).optional(),
    severity: z.enum(["info", "low", "medium", "high", "critical"]).optional(),
    suspiciousOnly: z.boolean().default(false),
    page: z.number().int().min(1).default(1),
    pageSize: z.number().int().min(1).max(100).default(25),
  })
  .strict();
