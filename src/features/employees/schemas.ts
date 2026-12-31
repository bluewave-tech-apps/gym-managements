import { z } from "zod";

export const employmentTypeSchema = z.enum(["full_time", "part_time", "contract", "intern"]);

export const activationMethodSchema = z.enum(["invite", "email_setup_link", "temp_password"]);

export const roleAssignmentInputSchema = z
  .object({
    roleId: z.string().uuid(),
    scopeType: z.enum(["organization", "branch"]),
    branchId: z.string().uuid().optional().nullable(),
  })
  .strict()
  .refine(
    (v) => (v.scopeType === "branch" ? Boolean(v.branchId) : v.branchId == null),
    {
      message: "Branch-scoped roles require a branch; organization-scoped roles cannot set a branch.",
      path: ["branchId"],
    },
  );

export const permissionOverrideInputSchema = z
  .object({
    permissionId: z.string().uuid(),
    effect: z.enum(["grant", "deny"]),
    scopeType: z.enum(["organization", "branch"]),
    branchId: z.string().uuid().optional().nullable(),
    reason: z.string().trim().min(5).max(500),
    expiresAt: z.string().datetime().optional().nullable(),
  })
  .strict()
  .refine(
    (v) => (v.scopeType === "branch" ? Boolean(v.branchId) : v.branchId == null),
    {
      message: "Branch-scoped overrides require a branch; organization-scoped overrides cannot set a branch.",
      path: ["branchId"],
    },
  );

export const listEmployeesParamsSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    query: z.string().trim().max(120).optional(),
    branchId: z.string().uuid().optional(),
    roleId: z.string().uuid().optional(),
    status: z.enum(["pending", "active", "suspended", "terminated"]).optional(),
    approvalStatus: z.enum(["pending", "approved", "rejected"]).optional(),
    invitationStatus: z.enum(["pending", "accepted", "expired", "revoked"]).optional(),
    mfaStatus: z.enum(["enrolled", "not_enrolled"]).optional(),
    sortBy: z.enum(["created_at", "employee_number", "full_name", "status", "hire_date"]).default("created_at"),
    sortDir: z.enum(["asc", "desc"]).default("desc"),
    page: z.number().int().min(1).default(1),
    pageSize: z.number().int().min(1).max(100).default(20),
  })
  .strict();

export const createEmployeeSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    employeeNumber: z.string().trim().min(1).max(32).optional(),
    primaryBranchId: z.string().uuid(),
    additionalBranchIds: z.array(z.string().uuid()).default([]),
    departmentId: z.string().uuid().optional().nullable(),
    jobTitleId: z.string().uuid().optional().nullable(),
    jobTitle: z.string().trim().min(2).max(120),
    employmentType: employmentTypeSchema.default("full_time"),
    hireDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
    notes: z.string().trim().max(1000).optional().nullable(),
    // Onboarding mode: Flow A (invite) or Flow B (admin_create with email link / temp password)
    onboardingMode: z.enum(["invite", "admin_create"]).default("invite"),
    activationMethod: activationMethodSchema.optional(),
    saveAsPendingApproval: z.boolean().default(false),
    invitationMessage: z.string().trim().max(1000).optional().nullable(),
    email: z.string().trim().toLowerCase().email().max(254),
    fullName: z.string().trim().min(2).max(150),
    phone: z.string().trim().max(40).optional().nullable(),
    // Legacy flat role IDs (backward-compatible)
    roleIds: z.array(z.string().uuid()).default([]),
    // Scoped role assignments (preferred)
    roleAssignments: z.array(roleAssignmentInputSchema).default([]),
    // Optional explicit permission overrides (gated by rbac.overrides.manage)
    permissionOverrides: z.array(permissionOverrideInputSchema).default([]),
  })
  .strict();

export const updateEmployeeSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    employeeId: z.string().uuid(),
    fullName: z.string().trim().min(2).max(150).optional(),
    phone: z.string().trim().max(40).optional().nullable(),
    departmentId: z.string().uuid().optional().nullable(),
    jobTitleId: z.string().uuid().optional().nullable(),
    jobTitle: z.string().trim().min(2).max(120),
    employmentType: employmentTypeSchema,
    hireDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
    notes: z.string().trim().max(1000).optional().nullable(),
  })
  .strict();

export const employeeStatusSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    employeeId: z.string().uuid(),
    status: z.enum(["active", "suspended", "terminated"]),
    reason: z.string().trim().min(5).max(500),
    terminationDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  })
  .strict();

export const approveEmployeeSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    employeeId: z.string().uuid(),
    approvalNotes: z.string().trim().max(500).optional().nullable(),
  })
  .strict();

export const assignBranchSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    employeeId: z.string().uuid(),
    branchId: z.string().uuid(),
    isPrimary: z.boolean().default(false),
    assignedUntil: z.string().datetime().optional().nullable(),
  })
  .strict();

export const endBranchAssignmentSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    assignmentId: z.string().uuid(),
  })
  .strict();

export const reviewRegistrationRequestSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    requestId: z.string().uuid(),
    decision: z.enum(["approve", "reject"]),
    rejectionReason: z.string().trim().min(3).max(500).optional(),
    employeeNumber: z.string().trim().min(1).max(32).optional(),
    primaryBranchId: z.string().uuid().optional(),
    additionalBranchIds: z.array(z.string().uuid()).default([]),
    jobTitle: z.string().trim().min(2).max(120).optional(),
    roleIds: z.array(z.string().uuid()).default([]),
    roleAssignments: z.array(roleAssignmentInputSchema).default([]),
  })
  .strict();

export const invitationActionSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    invitationId: z.string().uuid(),
  })
  .strict();

export const resendInvitationSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    invitationId: z.string().uuid(),
    message: z.string().trim().max(1000).optional().nullable(),
  })
  .strict();

export const listInvitationsParamsSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    query: z.string().trim().max(120).optional(),
    status: z.enum(["pending", "accepted", "expired", "revoked"]).optional(),
    page: z.number().int().min(1).default(1),
    pageSize: z.number().int().min(1).max(100).default(25),
  })
  .strict();

export const resetEmployeePasswordSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    employeeId: z.string().uuid(),
    mode: z.enum(["email_link", "temp_password"]).default("email_link"),
    reason: z.string().trim().min(5).max(500),
  })
  .strict();

export const resetEmployeeMfaSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    employeeId: z.string().uuid(),
    reason: z.string().trim().min(10).max(500),
    currentPassword: z.string().min(1).max(128),
  })
  .strict();

export type RoleAssignmentInput = z.infer<typeof roleAssignmentInputSchema>;
export type PermissionOverrideInput = z.infer<typeof permissionOverrideInputSchema>;
export type ListEmployeesParams = z.infer<typeof listEmployeesParamsSchema>;
export type CreateEmployeeInput = z.infer<typeof createEmployeeSchema>;
export type UpdateEmployeeInput = z.infer<typeof updateEmployeeSchema>;
