import { z } from "zod";

export const createCustomRoleSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    code: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z][a-z0-9_]{1,63}$/, "Use lowercase letters, numbers, and underscores."),
    name: z.string().trim().min(2).max(100),
    description: z.string().trim().max(400).optional(),
    permissionIds: z.array(z.string().uuid()).default([]),
  })
  .strict();

export const updateCustomRoleSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    roleId: z.string().uuid(),
    name: z.string().trim().min(2).max(100),
    description: z.string().trim().max(400).optional().nullable(),
    isActive: z.boolean().default(true),
  })
  .strict();

export const setRolePermissionsSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    roleId: z.string().uuid(),
    permissionIds: z.array(z.string().uuid()),
  })
  .strict();

export const assignUserRoleSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    userId: z.string().uuid(),
    roleId: z.string().uuid(),
    scopeType: z.enum(["organization", "branch"]),
    branchId: z.string().uuid().optional().nullable(),
    validUntil: z.string().datetime().optional().nullable(),
  })
  .strict()
  .refine(
    (d) =>
      (d.scopeType === "organization" && !d.branchId) ||
      (d.scopeType === "branch" && Boolean(d.branchId)),
    { message: "Branch scope requires a branch; organization scope must not have a branch." },
  );

export const revokeAssignmentSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    assignmentId: z.string().uuid(),
  })
  .strict();

export const createPermissionOverrideSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    userId: z.string().uuid(),
    permissionId: z.string().uuid(),
    effect: z.enum(["grant", "deny"]),
    scopeType: z.enum(["organization", "branch"]),
    branchId: z.string().uuid().optional().nullable(),
    reason: z.string().trim().min(5, "A reason of at least 5 characters is required.").max(500),
    expiresAt: z.string().datetime().optional().nullable(),
  })
  .strict()
  .refine(
    (d) =>
      (d.scopeType === "organization" && !d.branchId) ||
      (d.scopeType === "branch" && Boolean(d.branchId)),
    { message: "Branch scope requires a branch; organization scope must not have a branch." },
  );

export const effectivePermissionsQuerySchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    userId: z.string().uuid(),
    branchId: z.string().uuid().optional().nullable(),
  })
  .strict();
