import { z } from "zod";

export const registerMemberSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    memberNumber: z.string().trim().min(1).max(32),
    email: z.string().trim().toLowerCase().email().max(254),
    fullName: z.string().trim().min(2).max(150),
    dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    gender: z.enum(["male", "female", "other", "prefer_not_to_say"]).optional(),
    emergencyContactName: z.string().trim().max(150).optional(),
    emergencyContactPhone: z.string().trim().max(32).optional(),
    sendInvitation: z.boolean().default(true),
  })
  .strict();

export const updateMemberSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    memberId: z.string().uuid(),
    dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
    gender: z.enum(["male", "female", "other", "prefer_not_to_say"]).optional().nullable(),
    emergencyContactName: z.string().trim().max(150).optional().nullable(),
    emergencyContactPhone: z.string().trim().max(32).optional().nullable(),
  })
  .strict();

export const memberStatusSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    memberId: z.string().uuid(),
    status: z.enum(["active", "frozen", "suspended", "inactive"]),
    reason: z.string().trim().min(3).max(500),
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
