import { z } from "zod";

export const upsertApprovalPolicySchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    actionCode: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){1,2}$/, "Use dot-separated lowercase action code."),
    requiredRoleId: z.string().uuid().optional().nullable(),
    requiredPermissionId: z.string().uuid().optional().nullable(),
    approvalLevels: z.number().int().min(1).max(5).default(1),
    isActive: z.boolean().default(true),
  })
  .strict()
  .refine((d) => Boolean(d.requiredRoleId || d.requiredPermissionId), {
    message: "Specify at least a required role or required permission.",
  });

export const submitApprovalRequestSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    branchId: z.string().uuid().optional().nullable(),
    requestType: z.string().trim().min(2).max(100),
    entityType: z.string().trim().min(2).max(100),
    entityId: z.string().uuid().optional().nullable(),
    requestPayload: z.record(z.unknown()),
    originalDataSnapshot: z.record(z.unknown()).optional().nullable(),
    reason: z.string().trim().min(3, "Please provide a clear reason.").max(1000),
    idempotencyKey: z.string().trim().min(8).max(128).optional(),
  })
  .strict();

export const decideApprovalRequestSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    requestId: z.string().uuid(),
    decision: z.enum(["approve", "reject"]),
    comments: z.string().trim().max(1000).optional(),
    currentEntitySnapshot: z.record(z.unknown()).optional().nullable(),
  })
  .strict()
  .refine((d) => d.decision !== "reject" || Boolean(d.comments && d.comments.trim().length >= 3), {
    message: "A comment of at least 3 characters is required when rejecting a request.",
    path: ["comments"],
  });

export const cancelApprovalRequestSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    requestId: z.string().uuid(),
    comments: z.string().trim().max(500).optional(),
  })
  .strict();
