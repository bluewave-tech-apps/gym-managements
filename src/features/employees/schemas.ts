import { z } from "zod";

export const employmentTypeSchema = z.enum(["full_time", "part_time", "contract", "intern"]);

export const createEmployeeSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    employeeNumber: z.string().trim().min(1).max(32),
    primaryBranchId: z.string().uuid(),
    additionalBranchIds: z.array(z.string().uuid()).default([]),
    jobTitle: z.string().trim().min(2).max(120),
    employmentType: employmentTypeSchema.default("full_time"),
    hireDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    // Onboarding mode: Flow A (invite) or Flow B (adminCreate)
    onboardingMode: z.enum(["invite", "admin_create"]).default("invite"),
    email: z.string().trim().toLowerCase().email().max(254),
    fullName: z.string().trim().min(2).max(150),
    roleIds: z.array(z.string().uuid()).default([]),
  })
  .strict();

export const updateEmployeeSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    employeeId: z.string().uuid(),
    jobTitle: z.string().trim().min(2).max(120),
    employmentType: employmentTypeSchema,
    hireDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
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
  })
  .strict();

export const invitationActionSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    invitationId: z.string().uuid(),
  })
  .strict();
