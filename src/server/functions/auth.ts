import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { AppError } from "@/lib/errors";
import { getPrisma } from "@/server/db/client";
import { getSupabaseAdmin } from "@/server/supabase/admin";
import { createSupabaseAuthClient } from "@/server/supabase/auth-client";
import {
  clearAuthCookies,
  getAuthTokens,
  getRequestMeta,
  setActiveOrgCookie,
  setAuthCookies,
} from "@/server/auth/cookies";
import { getCurrentSession } from "@/server/auth/session";
import { requireActiveSession, requireAuthenticatedSession } from "@/server/auth/authorization";
import type { SessionContext } from "@/server/auth/types";
import { logAuditEvent, logSecurityEvent } from "@/server/lib/audit";
import { enforceRateLimit, RATE_LIMITS } from "@/server/lib/rate-limit";
import {
  hashInvitationToken,
  sanitizeReturnTo,
  validatePasswordStrength,
} from "@/server/lib/security";
import {
  acceptInvitationSchema,
  cancelRegistrationRequestSchema,
  changePasswordSchema,
  forgotPasswordSchema,
  invitationTokenSchema,
  loginSchema,
  mfaUnenrollSchema,
  resendVerificationSchema,
  resetPasswordSchema,
  submitRegistrationRequestSchema,
  switchActiveOrgSchema,
  totpCodeSchema,
} from "@/features/auth/schemas";
import { getRequestHeader } from "@tanstack/react-start/server";

function getSiteOrigin(): string {
  const host = getRequestHeader("host");
  const proto = getRequestHeader("x-forwarded-proto") ?? (process.env.NODE_ENV === "production" ? "https" : "http");
  if (host) return `${proto}://${host}`;
  return process.env.SITE_URL ?? "http://localhost:3205";
}

// -----------------------------------------------------------------------------
// Session
// -----------------------------------------------------------------------------
export const getSessionFn = createServerFn({ method: "GET" }).handler(
  async (): Promise<SessionContext | null> => getCurrentSession(),
);

export const switchActiveOrgFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => switchActiveOrgSchema.parse(input))
  .handler(async ({ data }): Promise<{ activeOrganizationId: string }> => {
    const session = await requireActiveSession();
    const allowed =
      session.isPlatformAdmin ||
      session.memberships.some(
        (m) =>
          m.organizationId === data.organizationId &&
          m.membershipStatus === "active" &&
          m.organizationStatus === "active",
      );
    if (!allowed) throw AppError.forbidden("You do not have active access to this organization.");
    setActiveOrgCookie(data.organizationId);
    return { activeOrganizationId: data.organizationId };
  });

// -----------------------------------------------------------------------------
// Login / Logout
// -----------------------------------------------------------------------------
export interface LoginResult {
  status: "authenticated" | "mfa_required" | "suspended";
  redirectTo: string;
}

export const loginFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => loginSchema.parse(input))
  .handler(async ({ data }): Promise<LoginResult> => {
    const meta = getRequestMeta();
    const rateKey = `login:${meta.ipAddress ?? "unknown"}:${data.email}`;
    enforceRateLimit(rateKey, RATE_LIMITS.login);

    const supabase = createSupabaseAuthClient();
    const { data: authData, error } = await supabase.auth.signInWithPassword({
      email: data.email,
      password: data.password,
    });

    if (error || !authData.session || !authData.user) {
      await logSecurityEvent({
        eventType: "login_failed",
        severity: "low",
        metadata: { email: data.email, reason: error?.message ?? "invalid_credentials" },
        ...meta,
      });
      throw AppError.unauthorized("Invalid email or password.");
    }

    setAuthCookies(authData.session.access_token, authData.session.refresh_token);

    // Update last_seen_at & check account status in public.app_users
    const prisma = getPrisma();
    const appUser = await prisma.app_users.findUnique({
      where: { id: authData.user.id },
      select: { id: true, status: true },
    });

    if (appUser && (appUser.status === "suspended" || appUser.status === "deactivated")) {
      await logSecurityEvent({
        actorUserId: authData.user.id,
        targetUserId: authData.user.id,
        eventType: "unauthorized_access",
        severity: "medium",
        metadata: { reason: "login_while_suspended", accountStatus: appUser.status },
        ...meta,
      });
      return { status: "suspended", redirectTo: "/account-suspended" };
    }

    if (appUser) {
      await prisma.app_users.update({
        where: { id: appUser.id },
        data: { last_seen_at: new Date() },
      });
    }

    await logSecurityEvent({
      actorUserId: authData.user.id,
      targetUserId: authData.user.id,
      eventType: "login_succeeded",
      severity: "info",
      ...meta,
    });

    const session = await getCurrentSession();
    if (session?.mfaRequired) {
      return { status: "mfa_required", redirectTo: "/mfa-challenge" };
    }

    return {
      status: "authenticated",
      redirectTo: sanitizeReturnTo(data.returnTo, "/"),
    };
  });

export const logoutFn = createServerFn({ method: "POST" }).handler(async (): Promise<{ ok: true }> => {
  const { accessToken } = getAuthTokens();
  if (accessToken) {
    try {
      const client = createSupabaseAuthClient(accessToken);
      await client.auth.signOut();
    } catch {
      // Best-effort remote sign-out; cookies are always cleared locally.
    }
  }
  clearAuthCookies();
  return { ok: true };
});

// -----------------------------------------------------------------------------
// Password Recovery, Reset, Verification, Change Password
// -----------------------------------------------------------------------------
export const forgotPasswordFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => forgotPasswordSchema.parse(input))
  .handler(async ({ data }): Promise<{ message: string }> => {
    const meta = getRequestMeta();
    enforceRateLimit(`recovery:${meta.ipAddress ?? "unknown"}:${data.email}`, RATE_LIMITS.passwordRecovery);

    const supabase = createSupabaseAuthClient();
    const redirectTo = `${getSiteOrigin()}/reset-password`;
    await supabase.auth.resetPasswordForEmail(data.email, { redirectTo });

    // Always return identical generic message to prevent email enumeration
    return {
      message: "If an account exists for that email address, a password reset link has been sent.",
    };
  });

export const exchangeAuthCodeFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        accessToken: z.string().min(1),
        refreshToken: z.string().min(1),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }): Promise<{ ok: true }> => {
    const client = createSupabaseAuthClient(data.accessToken);
    const { data: userData, error } = await client.auth.getUser(data.accessToken);
    if (error || !userData.user) {
      throw AppError.sessionExpired("The verification link is invalid or has expired.");
    }
    setAuthCookies(data.accessToken, data.refreshToken);
    return { ok: true };
  });

export const resetPasswordFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => resetPasswordSchema.parse(input))
  .handler(async ({ data }): Promise<{ ok: true }> => {
    const meta = getRequestMeta();
    const accessToken = data.accessToken ?? getAuthTokens().accessToken;
    const refreshToken = data.refreshToken ?? getAuthTokens().refreshToken;
    if (!accessToken) {
      throw AppError.sessionExpired("Your password reset link is missing or expired.");
    }

    const client = createSupabaseAuthClient(accessToken);
    if (refreshToken) {
      await client.auth.setSession({ access_token: accessToken, refresh_token: refreshToken });
    }
    const { data: userData, error: userErr } = await client.auth.getUser(accessToken);
    if (userErr || !userData.user) {
      throw AppError.sessionExpired("Your password reset link has expired.");
    }

    const pwIssues = validatePasswordStrength(data.password);
    if (pwIssues.length > 0) {
      throw AppError.validation(pwIssues[0] ?? "Weak password.", { password: pwIssues });
    }

    const admin = getSupabaseAdmin();
    const { error: updateErr } = await admin.auth.admin.updateUserById(userData.user.id, {
      password: data.password,
    });
    if (updateErr) {
      throw AppError.internal("Unable to reset password right now.");
    }

    await logSecurityEvent({
      actorUserId: userData.user.id,
      targetUserId: userData.user.id,
      eventType: "password_reset",
      severity: "medium",
      ...meta,
    });

    clearAuthCookies();
    return { ok: true };
  });

export const resendVerificationFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => resendVerificationSchema.parse(input))
  .handler(async ({ data }): Promise<{ message: string }> => {
    const meta = getRequestMeta();
    enforceRateLimit(`verify:${meta.ipAddress ?? "unknown"}:${data.email}`, RATE_LIMITS.passwordRecovery);

    const supabase = createSupabaseAuthClient();
    await supabase.auth.resend({
      type: "signup",
      email: data.email,
      options: { emailRedirectTo: `${getSiteOrigin()}/verify-email` },
    });

    return {
      message: "If your email requires verification, a fresh link has been sent.",
    };
  });

export const changePasswordFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => changePasswordSchema.parse(input))
  .handler(async ({ data }): Promise<{ ok: true }> => {
    const session = await requireActiveSession();
    const meta = getRequestMeta();

    // Re-authenticate with current password before allowing change
    const verifyClient = createSupabaseAuthClient();
    const { error: verifyError } = await verifyClient.auth.signInWithPassword({
      email: session.email,
      password: data.currentPassword,
    });
    if (verifyError) {
      throw AppError.validation("Current password is incorrect.", {
        currentPassword: ["Current password is incorrect."],
      });
    }

    const admin = getSupabaseAdmin();
    const { error: updateErr } = await admin.auth.admin.updateUserById(session.userId, {
      password: data.newPassword,
    });
    if (updateErr) {
      throw AppError.internal("Unable to update password right now.");
    }

    await logSecurityEvent({
      actorUserId: session.userId,
      targetUserId: session.userId,
      eventType: "password_changed",
      severity: "medium",
      ...meta,
    });

    return { ok: true };
  });

// -----------------------------------------------------------------------------
// MFA (TOTP)
// -----------------------------------------------------------------------------
export interface MfaFactorSummary {
  id: string;
  friendlyName: string | null;
  factorType: string;
  status: string;
  createdAt: string;
}

export const getMfaFactorsFn = createServerFn({ method: "GET" }).handler(
  async (): Promise<{ factors: MfaFactorSummary[]; aal: "aal1" | "aal2" }> => {
    const session = await requireActiveSession({ allowPendingMfa: true });
    const { accessToken } = getAuthTokens();
    if (!accessToken) throw AppError.unauthorized();

    const client = createSupabaseAuthClient(accessToken);
    const { data, error } = await client.auth.mfa.listFactors();
    if (error) throw AppError.internal("Unable to load MFA factors.");

    return {
      aal: session.aal,
      factors: [...(data.totp ?? [])].map((f) => ({
        id: f.id,
        friendlyName: f.friendly_name ?? null,
        factorType: f.factor_type,
        status: f.status,
        createdAt: f.created_at,
      })),
    };
  },
);

export const enrollMfaTotpFn = createServerFn({ method: "POST" }).handler(
  async (): Promise<{ factorId: string; qrCode: string; secret: string; uri: string }> => {
    await requireActiveSession({ allowPendingMfa: true });
    const { accessToken, refreshToken } = getAuthTokens();
    if (!accessToken || !refreshToken) throw AppError.unauthorized();

    const client = createSupabaseAuthClient(accessToken);
    await client.auth.setSession({ access_token: accessToken, refresh_token: refreshToken });
    const { data, error } = await client.auth.mfa.enroll({
      factorType: "totp",
      friendlyName: `Authenticator (${new Date().toISOString().slice(0, 10)})`,
    });
    if (error || !data) throw AppError.internal("Unable to start MFA enrollment.");

    return {
      factorId: data.id,
      qrCode: data.totp.qr_code,
      secret: data.totp.secret,
      uri: data.totp.uri,
    };
  },
);

export const verifyMfaTotpFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => totpCodeSchema.parse(input))
  .handler(async ({ data }): Promise<{ ok: true }> => {
    const session = await requireAuthenticatedSession();
    const meta = getRequestMeta();
    enforceRateLimit(`mfa:${session.userId}`, RATE_LIMITS.mfaVerify);

    const { accessToken, refreshToken } = getAuthTokens();
    if (!accessToken || !refreshToken) throw AppError.unauthorized();

    const client = createSupabaseAuthClient(accessToken);
    await client.auth.setSession({ access_token: accessToken, refresh_token: refreshToken });
    const { data: verified, error } = await client.auth.mfa.challengeAndVerify({
      factorId: data.factorId,
      code: data.code,
    });

    if (error || !verified) {
      await logSecurityEvent({
        actorUserId: session.userId,
        targetUserId: session.userId,
        eventType: "mfa_challenge_failed",
        severity: "medium",
        metadata: { factorId: data.factorId },
        ...meta,
      });
      throw AppError.validation("Invalid verification code. Please try again.", {
        code: ["Invalid verification code."],
      });
    }

    // Refresh cookies so the new aal2 JWT replaces the aal1 cookie immediately
    setAuthCookies(verified.access_token, verified.refresh_token);

    if (!session.hasVerifiedMfaFactor) {
      await logSecurityEvent({
        actorUserId: session.userId,
        targetUserId: session.userId,
        eventType: "mfa_enrolled",
        severity: "info",
        metadata: { factorId: data.factorId },
        ...meta,
      });
    }

    return { ok: true };
  });

export const unenrollMfaFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => mfaUnenrollSchema.parse(input))
  .handler(async ({ data }): Promise<{ ok: true }> => {
    const session = await requireActiveSession();
    const meta = getRequestMeta();
    const { accessToken, refreshToken } = getAuthTokens();
    if (!accessToken || !refreshToken) throw AppError.unauthorized();

    const client = createSupabaseAuthClient(accessToken);
    await client.auth.setSession({ access_token: accessToken, refresh_token: refreshToken });
    const { error } = await client.auth.mfa.unenroll({ factorId: data.factorId });
    if (error) throw AppError.internal("Unable to remove MFA factor.");

    await logSecurityEvent({
      actorUserId: session.userId,
      targetUserId: session.userId,
      eventType: "mfa_disabled",
      severity: "high",
      metadata: { factorId: data.factorId },
      ...meta,
    });

    return { ok: true };
  });

// -----------------------------------------------------------------------------
// Invitations (hashed, single-use, verified email match)
// -----------------------------------------------------------------------------
export interface InvitationPreview {
  organizationName: string;
  organizationSlug: string;
  email: string;
  invitationType: "employee" | "member";
  expiresAt: string;
  requiresAccountCreation: boolean;
}

export const getInvitationPreviewFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => invitationTokenSchema.parse(input))
  .handler(async ({ data }): Promise<InvitationPreview> => {
    const tokenHash = hashInvitationToken(data.token);
    const prisma = getPrisma();
    const invite = await prisma.user_invitations.findUnique({
      where: { token_hash: tokenHash },
      include: { organizations: { select: { name: true, slug: true, status: true } } },
    });

    if (!invite || invite.status !== "pending") {
      throw AppError.notFound("This invitation is invalid, already used, or revoked");
    }
    if (invite.expires_at.getTime() <= Date.now()) {
      throw AppError.validation("This invitation has expired. Please request a new invitation.");
    }
    if (invite.organizations.status !== "active") {
      throw AppError.orgSuspended();
    }

    const session = await getCurrentSession();
    return {
      organizationName: invite.organizations.name,
      organizationSlug: invite.organizations.slug,
      email: invite.email,
      invitationType: invite.invitation_type as "employee" | "member",
      expiresAt: invite.expires_at.toISOString(),
      requiresAccountCreation: !session,
    };
  });

export const acceptInvitationFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => acceptInvitationSchema.parse(input))
  .handler(async ({ data }): Promise<{ ok: true; redirectTo: string }> => {
    const meta = getRequestMeta();
    enforceRateLimit(`invite:${meta.ipAddress ?? "unknown"}`, RATE_LIMITS.invitationAccept);

    const tokenHash = hashInvitationToken(data.token);
    const prisma = getPrisma();
    const existingInvite = await prisma.user_invitations.findUnique({
      where: { token_hash: tokenHash },
      include: { organizations: { select: { status: true } } },
    });

    if (!existingInvite || existingInvite.status !== "pending") {
      await logSecurityEvent({
        eventType: "invitation_abuse",
        severity: "medium",
        metadata: { reason: "invalid_or_reused_token" },
        ...meta,
      });
      throw AppError.validation("This invitation is invalid, already used, or revoked.");
    }
    if (existingInvite.expires_at.getTime() <= Date.now()) {
      throw AppError.validation("This invitation has expired.");
    }
    if (existingInvite.organizations.status !== "active") {
      throw AppError.orgSuspended();
    }

    let userId: string;
    const currentSession = await getCurrentSession();

    if (currentSession) {
      if (!currentSession.emailVerified) {
        throw AppError.validation("Please verify your email address before accepting this invitation.");
      }
      if (currentSession.email.toLowerCase() !== existingInvite.email.toLowerCase()) {
        await logSecurityEvent({
          organizationId: existingInvite.organization_id,
          actorUserId: currentSession.userId,
          eventType: "invitation_abuse",
          severity: "high",
          metadata: { reason: "email_mismatch", inviteId: existingInvite.id },
          ...meta,
        });
        throw AppError.emailMismatch();
      }
      userId = currentSession.userId;
    } else {
      if (!data.password || !data.fullName) {
        throw AppError.validation("Full name and password are required to create your account.");
      }
      const admin = getSupabaseAdmin();
      const { data: created, error } = await admin.auth.admin.createUser({
        email: existingInvite.email,
        password: data.password,
        email_confirm: true, // Invitation link itself verified possession of the emailed token
        user_metadata: { full_name: data.fullName },
      });
      if (error || !created.user) {
        throw AppError.conflict(
          "An account already exists for this email. Please sign in first to accept this invitation.",
        );
      }
      userId = created.user.id;

      // Sign the newly created user in so session cookies are set cleanly
      const authClient = createSupabaseAuthClient();
      const { data: signedIn } = await authClient.auth.signInWithPassword({
        email: existingInvite.email,
        password: data.password,
      });
      if (signedIn.session) {
        setAuthCookies(signedIn.session.access_token, signedIn.session.refresh_token);
      }
    }

    // Atomic single-use acceptance + profile activation + audit inside DB transaction
    await prisma.$transaction(async (tx) => {
      const updated = await tx.user_invitations.updateMany({
        where: {
          id: existingInvite.id,
          status: "pending",
          expires_at: { gt: new Date() },
        },
        data: {
          status: "accepted",
          accepted_at: new Date(),
          accepted_by: userId,
        },
      });
      if (updated.count !== 1) {
        throw AppError.conflict("This invitation has already been accepted or revoked.");
      }

      // Ensure membership row exists and upgrade to 'both' if gaining second profile type
      const existingMembership = await tx.organization_memberships.findUnique({
        where: {
          organization_id_user_id: {
            organization_id: existingInvite.organization_id,
            user_id: userId,
          },
        },
      });
      const targetType = existingInvite.invitation_type;
      if (!existingMembership) {
        await tx.organization_memberships.create({
          data: {
            organization_id: existingInvite.organization_id,
            user_id: userId,
            membership_type: targetType,
            status: "active",
            joined_at: new Date(),
          },
        });
      } else {
        const nextType =
          existingMembership.membership_type === targetType ||
          existingMembership.membership_type === "both"
            ? existingMembership.membership_type
            : "both";
        await tx.organization_memberships.update({
          where: { id: existingMembership.id },
          data: { membership_type: nextType, status: "active", joined_at: existingMembership.joined_at ?? new Date() },
        });
      }

      if (targetType === "employee" && existingInvite.employee_id) {
        await tx.employees.update({
          where: { id: existingInvite.employee_id },
          data: { user_id: userId, status: "active" },
        });
        await tx.employee_branch_assignments.updateMany({
          where: {
            organization_id: existingInvite.organization_id,
            employee_id: existingInvite.employee_id,
            status: "pending",
          },
          data: { status: "active" },
        });
        for (const roleId of existingInvite.intended_role_ids) {
          const branchIds =
            existingInvite.intended_branch_ids.length > 0
              ? existingInvite.intended_branch_ids
              : [null];
          for (const branchId of branchIds) {
            await tx.user_role_assignments.create({
              data: {
                organization_id: existingInvite.organization_id,
                user_id: userId,
                role_id: roleId,
                scope_type: branchId ? "branch" : "organization",
                branch_id: branchId,
                assigned_by: existingInvite.invited_by,
                is_active: true,
              },
            });
          }
        }
      } else if (targetType === "member" && existingInvite.member_id) {
        await tx.members.update({
          where: { id: existingInvite.member_id },
          data: { user_id: userId, status: "active", joined_at: new Date() },
        });
        const memberRole = await tx.roles.findFirst({
          where: { code: "member", is_system: true, organization_id: null },
          select: { id: true },
        });
        if (memberRole) {
          await tx.user_role_assignments.create({
            data: {
              organization_id: existingInvite.organization_id,
              user_id: userId,
              role_id: memberRole.id,
              scope_type: "organization",
              assigned_by: existingInvite.invited_by,
              is_active: true,
            },
          });
        }
      }

      await logAuditEvent(
        {
          organizationId: existingInvite.organization_id,
          actorUserId: userId,
          action: "invitation.accepted",
          entityType: "user_invitation",
          entityId: existingInvite.id,
          ...meta,
          changes: [{ fieldName: "status", oldValue: "pending", newValue: "accepted" }],
        },
        tx,
      );
    });

    setActiveOrgCookie(existingInvite.organization_id);
    return { ok: true, redirectTo: "/" };
  });

// -----------------------------------------------------------------------------
// Employee Self-Registration Requests (zero permissions until approved)
// -----------------------------------------------------------------------------
export interface RegistrationRequestSummary {
  id: string;
  organizationName: string;
  organizationSlug: string;
  requestedBranchName: string | null;
  requestedJobTitle: string;
  status: string;
  rejectionReason: string | null;
  createdAt: string;
  reviewedAt: string | null;
}

export const submitRegistrationRequestFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => submitRegistrationRequestSchema.parse(input))
  .handler(async ({ data }): Promise<{ id: string }> => {
    const session = await requireActiveSession();
    const meta = getRequestMeta();
    enforceRateLimit(`regreq:${session.userId}`, RATE_LIMITS.registrationRequest);

    const prisma = getPrisma();
    const org = await prisma.organizations.findFirst({
      where: { slug: data.organizationSlug, status: "active" },
      include: { organization_settings: { select: { allow_employee_self_registration: true } } },
    });

    if (!org || !org.organization_settings?.allow_employee_self_registration) {
      throw AppError.validation(
        "This organization does not exist or is not accepting self-registration requests.",
      );
    }

    let branchId: string | null = null;
    if (data.requestedBranchCode) {
      const branch = await prisma.branches.findFirst({
        where: {
          organization_id: org.id,
          branch_code: data.requestedBranchCode,
          status: "active",
        },
        select: { id: true },
      });
      if (!branch) {
        throw AppError.validation("Requested branch code was not found in this organization.", {
          requestedBranchCode: ["Branch code not found."],
        });
      }
      branchId = branch.id;
    }

    const existing = await prisma.employee_registration_requests.findFirst({
      where: { organization_id: org.id, applicant_user_id: session.userId, status: "pending" },
      select: { id: true },
    });
    if (existing) {
      throw AppError.conflict("You already have a pending registration request for this organization.");
    }

    const created = await prisma.$transaction(async (tx) => {
      const row = await tx.employee_registration_requests.create({
        data: {
          organization_id: org.id,
          applicant_user_id: session.userId,
          requested_branch_id: branchId,
          requested_job_title: data.requestedJobTitle,
          notes: data.notes ?? null,
          status: "pending",
        },
        select: { id: true },
      });
      await logAuditEvent(
        {
          organizationId: org.id,
          branchId,
          actorUserId: session.userId,
          action: "employee_registration_request.submitted",
          entityType: "employee_registration_request",
          entityId: row.id,
          ...meta,
        },
        tx,
      );
      return row;
    });

    return { id: created.id };
  });

export const getMyRegistrationRequestsFn = createServerFn({ method: "GET" }).handler(
  async (): Promise<RegistrationRequestSummary[]> => {
    const session = await requireAuthenticatedSession();
    const prisma = getPrisma();
    const rows = await prisma.employee_registration_requests.findMany({
      where: { applicant_user_id: session.userId },
      include: {
        organizations: { select: { name: true, slug: true } },
        branches: { select: { name: true } },
      },
      orderBy: { created_at: "desc" },
    });

    return rows.map((r) => ({
      id: r.id,
      organizationName: r.organizations.name,
      organizationSlug: r.organizations.slug,
      requestedBranchName: r.branches?.name ?? null,
      requestedJobTitle: r.requested_job_title,
      status: r.status,
      rejectionReason: r.rejection_reason,
      createdAt: r.created_at.toISOString(),
      reviewedAt: r.reviewed_at?.toISOString() ?? null,
    }));
  },
);

export const cancelRegistrationRequestFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => cancelRegistrationRequestSchema.parse(input))
  .handler(async ({ data }): Promise<{ ok: true }> => {
    const session = await requireAuthenticatedSession();
    const prisma = getPrisma();
    const updated = await prisma.employee_registration_requests.updateMany({
      where: {
        id: data.requestId,
        applicant_user_id: session.userId,
        status: "pending",
      },
      data: { status: "cancelled" },
    });
    if (updated.count !== 1) {
      throw AppError.notFound("Pending registration request");
    }
    return { ok: true };
  });
