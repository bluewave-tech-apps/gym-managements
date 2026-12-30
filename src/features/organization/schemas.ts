import { z } from "zod";

export const createOrganizationSchema = z
  .object({
    name: z.string().trim().min(2).max(150),
    legalName: z.string().trim().max(200).optional(),
    slug: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use lowercase letters, numbers, and hyphens.")
      .min(2)
      .max(64),
    email: z.string().trim().toLowerCase().email().max(254).optional(),
    phone: z.string().trim().max(32).optional(),
    timezone: z.string().trim().min(1).max(64).default("UTC"),
    currencyCode: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/).default("USD"),
    hqBranchCode: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{2,32}$/).default("HQ"),
    hqBranchName: z.string().trim().min(2).max(150).default("Main Branch"),
    ownerEmail: z.string().trim().toLowerCase().email().max(254).optional(),
    ownerFullName: z.string().trim().min(2).max(150).optional(),
  })
  .strict();

export const updateOrganizationSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    name: z.string().trim().min(2).max(150),
    legalName: z.string().trim().max(200).optional().nullable(),
    email: z.string().trim().toLowerCase().email().max(254).optional().nullable(),
    phone: z.string().trim().max(32).optional().nullable(),
    timezone: z.string().trim().min(1).max(64),
    currencyCode: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/),
  })
  .strict();

export const updateOrganizationCurrencySchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    currencyCode: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/),
  })
  .strict();

export const suspendOrganizationSchema = z
  .object({
    organizationId: z.string().uuid(),
    status: z.enum(["active", "suspended", "archived"]),
    reason: z.string().trim().min(5).max(500),
  })
  .strict();

export const updateOrgSettingsSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    allowEmployeeSelfRegistration: z.boolean(),
    requireMfaForPrivileged: z.boolean(),
    requireMfaForAllStaff: z.boolean(),
    passwordMinLength: z.number().int().min(8).max(128),
    passwordRequireComplexity: z.boolean(),
    invitationTtlHours: z.number().int().min(1).max(720),
    sessionIdleTimeoutMinutes: z.number().int().min(5).max(1440),
    auditRetentionDays: z.number().int().min(365).max(36500),
    defaultLocale: z.enum(["en", "ar"]),
  })
  .strict();

export const createBranchSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    branchCode: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9_-]{2,32}$/, "Branch code must be 2-32 uppercase letters, digits, _ or -."),
    name: z.string().trim().min(2).max(150),
    phone: z.string().trim().max(32).optional(),
    email: z.string().trim().toLowerCase().email().max(254).optional(),
    address: z.string().trim().max(300).optional(),
    city: z.string().trim().max(100).optional(),
    countryCode: z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/).optional(),
    timezone: z.string().trim().min(1).max(64).default("UTC"),
  })
  .strict();

export const updateBranchSchema = createBranchSchema
  .extend({
    branchId: z.string().uuid(),
    operatingHours: z.record(z.unknown()).optional(),
  })
  .omit({ branchCode: true });

export const toggleBranchStatusSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    branchId: z.string().uuid(),
    status: z.enum(["active", "inactive", "archived"]),
  })
  .strict();

export const listParamsSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    page: z.number().int().min(1).default(1),
    pageSize: z.number().int().min(1).max(100).default(20),
    query: z.string().trim().max(120).optional(),
    status: z.string().trim().max(32).optional(),
    branchId: z.string().uuid().optional(),
  })
  .strict();
