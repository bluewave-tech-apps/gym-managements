import { z } from "zod";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD format");

export const memberStatusEnum = z.enum([
  "pending",
  "active",
  "inactive",
  "blocked",
  "suspended",
  "archived",
]);

export const duplicatePolicyEnum = z.enum(["allow", "warn", "block"]);

export const registerMemberSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    registrationBranchId: z.string().uuid(),
    memberNumber: z.string().trim().min(1).max(32).optional(),
    firstName: z.string().trim().min(1, "First name is required").max(100),
    lastName: z.string().trim().max(100).default(""),
    primaryPhone: z.string().trim().min(6).max(32).optional().nullable(),
    alternativePhone: z.string().trim().max(32).optional().nullable(),
    email: z.string().trim().toLowerCase().email().max(254).optional().nullable(),
    nationalId: z.string().trim().max(64).optional().nullable(),
    address: z.string().trim().max(500).optional().nullable(),
    dateOfBirth: isoDate.optional().nullable(),
    gender: z.enum(["male", "female", "other", "prefer_not_to_say"]).optional().nullable(),
    emergencyContactName: z.string().trim().max(150).optional().nullable(),
    emergencyContactPhone: z.string().trim().max(32).optional().nullable(),
    notes: z.string().trim().max(2000).optional().nullable(),
    profileImagePath: z.string().trim().max(500).optional().nullable(),
    sendInvitation: z.boolean().default(false),
    issueQrCredential: z.boolean().optional(),
    confirmDuplicateOverride: z.boolean().default(false),
  })
  .strict();

export const updateMemberSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    memberId: z.string().uuid(),
    firstName: z.string().trim().min(1).max(100).optional(),
    lastName: z.string().trim().max(100).optional(),
    primaryPhone: z.string().trim().min(6).max(32).optional().nullable(),
    alternativePhone: z.string().trim().max(32).optional().nullable(),
    email: z.string().trim().toLowerCase().email().max(254).optional().nullable(),
    nationalId: z.string().trim().max(64).optional().nullable(),
    address: z.string().trim().max(500).optional().nullable(),
    dateOfBirth: isoDate.optional().nullable(),
    gender: z.enum(["male", "female", "other", "prefer_not_to_say"]).optional().nullable(),
    emergencyContactName: z.string().trim().max(150).optional().nullable(),
    emergencyContactPhone: z.string().trim().max(32).optional().nullable(),
    notes: z.string().trim().max(2000).optional().nullable(),
    profileImagePath: z.string().trim().max(500).optional().nullable(),
    confirmDuplicateOverride: z.boolean().default(false),
  })
  .strict();

export const memberStatusSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    memberId: z.string().uuid(),
    status: z.enum(["active", "inactive", "blocked", "suspended", "archived"]),
    reason: z.string().trim().min(3).max(500),
  })
  .strict();

export const memberSearchSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    branchId: z.string().uuid().nullable().optional(),
    query: z.string().trim().max(120).optional(),
    status: memberStatusEnum.optional(),
    page: z.number().int().min(1).default(1),
    pageSize: z.number().int().min(1).max(100).default(25),
  })
  .strict();

export const memberProfileQuerySchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    memberId: z.string().uuid(),
  })
  .strict();

export const membershipSettingsSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    requireNationalId: z.boolean(),
    requireVerifiedAccountForActiveMember: z.boolean(),
    duplicatePhonePolicy: duplicatePolicyEnum,
    duplicateNationalIdPolicy: duplicatePolicyEnum,
    multiBranchAccessMode: z.enum(["all_branches", "home_branch_only", "selected_branches"]),
    defaultTaxRatePercent: z.number().min(0).max(100),
    maxAutoDiscountPercent: z.number().min(0).max(100),
    expiringSoonDays: z.number().int().min(1).max(60),
    qrAutoIssueOnMemberCreate: z.boolean(),
    memberCodePrefix: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9]{2,8}$/),
    subscriptionCodePrefix: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9]{2,8}$/),
    paymentCodePrefix: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9]{2,8}$/),
    refundCodePrefix: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9]{2,8}$/),
  })
  .strict();

export const memberQrActionSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    memberId: z.string().uuid(),
    reason: z.string().trim().min(3).max(500).optional(),
  })
  .strict();

export const createTrainerSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    employeeId: z.string().uuid(),
    specialization: z.string().trim().max(150).optional(),
    experienceYears: z.number().int().min(0).max(80).optional(),
    bio: z.string().trim().max(1000).optional(),
    certifications: z
      .array(
        z.object({
          name: z.string().trim().min(1).max(150),
          issuer: z.string().trim().max(150).optional(),
          expiresAt: z.string().max(32).optional(),
        }),
      )
      .default([]),
  })
  .strict();

export const updateTrainerSchema = createTrainerSchema
  .omit({ employeeId: true })
  .extend({
    trainerId: z.string().uuid(),
    status: z.enum(["active", "inactive"]),
  });
