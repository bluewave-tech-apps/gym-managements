import { z } from "zod";

export const emailSchema = z.string().trim().toLowerCase().email("Enter a valid email address.").max(254);

export const passwordSchema = z
  .string()
  .min(10, "Password must be at least 10 characters long.")
  .max(128)
  .regex(/[a-z]/, "Include at least one lowercase letter.")
  .regex(/[A-Z]/, "Include at least one uppercase letter.")
  .regex(/\d/, "Include at least one number.")
  .regex(/[^A-Za-z0-9]/, "Include at least one special character.");

export const loginSchema = z
  .object({
    email: emailSchema,
    password: z.string().min(1, "Password is required.").max(128),
    returnTo: z.string().optional(),
  })
  .strict();

export const forgotPasswordSchema = z
  .object({
    email: emailSchema,
  })
  .strict();

export const resetPasswordSchema = z
  .object({
    password: passwordSchema,
    confirmPassword: z.string(),
    accessToken: z.string().min(1).max(4096).optional(),
    refreshToken: z.string().min(1).max(4096).optional(),
  })
  .strict()
  .refine((data) => data.password === data.confirmPassword, {
    message: "Passwords do not match.",
    path: ["confirmPassword"],
  });

export const resendVerificationSchema = z
  .object({
    email: emailSchema,
  })
  .strict();

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "Current password is required.").max(128),
    newPassword: passwordSchema,
    confirmPassword: z.string(),
  })
  .strict()
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: "Passwords do not match.",
    path: ["confirmPassword"],
  });

export const totpCodeSchema = z
  .object({
    factorId: z.string().uuid("Invalid MFA factor ID."),
    code: z
      .string()
      .trim()
      .regex(/^\d{6}$/, "Enter the 6-digit verification code."),
  })
  .strict();

export const mfaUnenrollSchema = z
  .object({
    factorId: z.string().uuid("Invalid MFA factor ID."),
    currentPassword: z.string().min(1, "Current password is required.").max(128),
  })
  .strict();

export const invitationTokenSchema = z
  .object({
    token: z.string().trim().min(20, "Invalid invitation token.").max(256),
  })
  .strict();

export const acceptInvitationSchema = z
  .object({
    token: z.string().trim().min(20, "Invalid invitation token.").max(256),
    fullName: z.string().trim().min(2, "Full name is required.").max(150).optional(),
    password: passwordSchema.optional(),
  })
  .strict();

export const submitRegistrationRequestSchema = z
  .object({
    organizationSlug: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Enter a valid organization slug.")
      .min(2)
      .max(64),
    requestedJobTitle: z.string().trim().min(2, "Job title is required.").max(120),
    requestedBranchCode: z.string().trim().toUpperCase().max(32).optional(),
    notes: z.string().trim().max(1000).optional(),
  })
  .strict();

export const cancelRegistrationRequestSchema = z
  .object({
    requestId: z.string().uuid(),
  })
  .strict();

export const switchActiveOrgSchema = z
  .object({
    organizationId: z.string().uuid(),
  })
  .strict();

export const requestEmailOtpSchema = z
  .object({
    email: emailSchema,
    returnTo: z.string().optional(),
  })
  .strict();

export const verifyEmailOtpSchema = z
  .object({
    email: emailSchema,
    token: z
      .string()
      .trim()
      .regex(/^\d{6,8}$/, "Enter the verification code sent to your email."),
    returnTo: z.string().optional(),
  })
  .strict();

export type LoginInput = z.infer<typeof loginSchema>;
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
export type AcceptInvitationInput = z.infer<typeof acceptInvitationSchema>;
export type SubmitRegistrationRequestInput = z.infer<typeof submitRegistrationRequestSchema>;
export type RequestEmailOtpInput = z.infer<typeof requestEmailOtpSchema>;
export type VerifyEmailOtpInput = z.infer<typeof verifyEmailOtpSchema>;
