import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { AppError } from "@/lib/errors";
import { getPrisma } from "@/server/db/client";
import { getSupabaseAdmin } from "@/server/supabase/admin";
import { createSupabaseAuthClient } from "@/server/supabase/auth-client";
import {
  clearAuthCookies,
  decodeJwtAal,
  decodeJwtAmr,
  getAuthTokens,
  getRequestMeta,
  setActiveOrgCookie,
  setAuthCookies,
  setLocaleCookie,
} from "@/server/auth/cookies";
import { getCurrentSession } from "@/server/auth/session";
import { requireActiveSession, requireAuthenticatedSession } from "@/server/auth/authorization";
import { PRIVILEGED_ROLE_CODES, type SessionContext } from "@/server/auth/types";
import { logAuditEvent, logSecurityEvent } from "@/server/lib/audit";
import { validatePasswordAgainstPolicy } from "@/server/lib/password-policy";
import { enforceRateLimitAsync, RATE_LIMITS } from "@/server/lib/rate-limit";
import {
  getTrustedSiteOrigin,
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
  requestEmailOtpSchema,
  resendVerificationSchema,
  resetPasswordSchema,
  submitRegistrationRequestSchema,
  switchActiveOrgSchema,
  totpCodeSchema,
  verifyEmailOtpSchema,
} from "@/features/auth/schemas";
import { isPhoneOtpEnabled } from "@/server/auth/phone-otp-provider";

/**
 * Resolves the post-login landing route:
 * - Member-only accounts (no platform role, no employee/both membership, no staff role) -> `/portal`
 * - All staff / admin / dual-role accounts -> `/`
 */
export function resolveDefaultLandingRoute(params: {
  isPlatformAdmin: boolean;
  memberships: Array<{ membership_type: string }>;
  roleCodes: string[];
}): "/portal" | "/" {
  if (params.isPlatformAdmin) return "/";
  if (params.memberships.length === 0) return "/";
  const hasStaffMembership = params.memberships.some(
    (m) => m.membership_type === "employee" || m.membership_type === "both",
  );
  if (hasStaffMembership) return "/";
  const hasNonMemberRole = params.roleCodes.some((code) => code !== "member");
  if (hasNonMemberRole) return "/";
  return "/portal";
}

export const getAuthPublicCapabilitiesFn = createServerFn({ method: "GET" }).handler(
  async (): Promise<{ phoneOtpEnabled: boolean; emailOtpEnabled: boolean }> => ({
    phoneOtpEnabled: isPhoneOtpEnabled(),
    emailOtpEnabled: true,
  }),
);

function getSiteOrigin(): string {
  return getTrustedSiteOrigin();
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
    if (session.isPlatformAdmin) {
      const exists = await getPrisma().organizations.findUnique({
        where: { id: data.organizationId },
        select: { id: true },
      });
      if (!exists) throw AppError.notFound("Organization");
    } else {
      const allowed = session.memberships.some(
        (m) =>
          m.organizationId === data.organizationId &&
          m.membershipStatus === "active" &&
          m.organizationStatus === "active",
      );
      if (!allowed) throw AppError.forbidden("You do not have active access to this organization.");
    }
    setActiveOrgCookie(data.organizationId);
    return { activeOrganizationId: data.organizationId };
  });

// -----------------------------------------------------------------------------
// Login / Logout
// -----------------------------------------------------------------------------
export interface LoginResult {
  status:
    | "authenticated"
    | "password_change_required"
    | "mfa_required"
    | "mfa_enrollment_required"
    | "suspended";
  redirectTo: string;
}

export const loginFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => loginSchema.parse(input))
  .handler(async ({ data }): Promise<LoginResult> => {
    const meta = getRequestMeta();
    const normalizedEmail = data.email.trim().toLowerCase();
    // Dual rate limiting: per-IP AND per-account independent of spoofed/rotating IPs
    await enforceRateLimitAsync(`login_ip:${meta.ipAddress ?? "unknown"}`, RATE_LIMITS.loginIp);
    await enforceRateLimitAsync(`login_acct:${normalizedEmail}`, RATE_LIMITS.login);

    const supabase = createSupabaseAuthClient();
    const { data: authData, error } = await supabase.auth.signInWithPassword({
      email: normalizedEmail,
      password: data.password,
    });

    if (error || !authData.session || !authData.user) {
      await logSecurityEvent({
        eventType: "login_failed",
        severity: "low",
        metadata: { reason: "invalid_credentials" },
        ...meta,
      });
      throw AppError.unauthorized("Invalid email or password.");
    }

    // Check account status BEFORE issuing session cookies
    const prisma = getPrisma();
    const appUser = await prisma.app_users.findUnique({
      where: { id: authData.user.id },
      select: {
        id: true,
        status: true,
        preferred_locale: true,
        must_change_password: true,
        temp_password_expires_at: true,
      },
    });

    if (appUser && (appUser.status === "suspended" || appUser.status === "deactivated")) {
      try {
        await createSupabaseAuthClient(authData.session.access_token).auth.signOut();
      } catch {
        // best effort remote sign-out
      }
      clearAuthCookies();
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

    if (
      appUser?.must_change_password &&
      appUser.temp_password_expires_at &&
      appUser.temp_password_expires_at.getTime() <= Date.now()
    ) {
      try {
        await createSupabaseAuthClient(authData.session.access_token).auth.signOut();
      } catch {
        // best effort remote sign-out
      }
      clearAuthCookies();
      await logSecurityEvent({
        actorUserId: authData.user.id,
        targetUserId: authData.user.id,
        eventType: "temp_password_expired",
        severity: "medium",
        metadata: { reason: "expired_temp_password_login_blocked" },
        ...meta,
      });
      throw AppError.unauthorized(
        "Your temporary password has expired. Ask your administrator to initiate a new password reset.",
      );
    }

    setAuthCookies(authData.session.access_token, authData.session.refresh_token);
    if (appUser?.preferred_locale === "ar" || appUser?.preferred_locale === "en") {
      setLocaleCookie(appUser.preferred_locale);
    }

    if (appUser) {
      const now = new Date();
      await prisma.app_users.update({
        where: { id: appUser.id },
        data: { last_seen_at: now, last_login_at: now },
      });
    }

    await logSecurityEvent({
      actorUserId: authData.user.id,
      targetUserId: authData.user.id,
      eventType: "login_succeeded",
      severity: "info",
      ...meta,
    });

    // Forced password change ALWAYS takes precedence before MFA enrollment/challenge
    if (appUser?.must_change_password) {
      return { status: "password_change_required", redirectTo: "/account/change-password" };
    }

    // Compute MFA status directly from the fresh login token & DB memberships (no mid-request cookie re-read)
    const aal = decodeJwtAal(authData.session.access_token);
    const hasVerifiedMfaFactor = (authData.user.factors ?? []).some(
      (f) => f.factor_type === "totp" && f.status === "verified",
    );
    const [platformRoles, activeMemberships, activeRoleAssignments] = await Promise.all([
      prisma.platform_role_assignments.findMany({
        where: { user_id: authData.user.id, is_active: true },
        select: { roles: { select: { code: true } } },
      }),
      prisma.organization_memberships.findMany({
        where: { user_id: authData.user.id, status: "active" },
        select: {
          organization_id: true,
          membership_type: true,
          organizations: {
            select: {
              organization_settings: {
                select: { require_mfa_for_privileged: true, require_mfa_for_all_staff: true },
              },
            },
          },
        },
      }),
      prisma.user_role_assignments.findMany({
        where: { user_id: authData.user.id, is_active: true },
        select: { organization_id: true, roles: { select: { code: true } } },
      }),
    ]);

    const isPlatformPriv = platformRoles.some((pr) => PRIVILEGED_ROLE_CODES.has(pr.roles.code));
    const policyRequiresMfa =
      isPlatformPriv ||
      activeMemberships.some((m) => {
        const settings = m.organizations.organization_settings;
        const staffReq =
          (settings?.require_mfa_for_all_staff ?? true) &&
          (m.membership_type === "employee" || m.membership_type === "both");
        const privReq =
          (settings?.require_mfa_for_privileged ?? true) &&
          activeRoleAssignments.some(
            (ra) => ra.organization_id === m.organization_id && PRIVILEGED_ROLE_CODES.has(ra.roles.code),
          );
        return staffReq || privReq;
      });

    if (policyRequiresMfa && hasVerifiedMfaFactor && aal !== "aal2") {
      return { status: "mfa_required", redirectTo: "/mfa-challenge" };
    }
    if (policyRequiresMfa && !hasVerifiedMfaFactor) {
      return { status: "mfa_enrollment_required", redirectTo: "/account/mfa/setup" };
    }

    const defaultLanding = resolveDefaultLandingRoute({
      isPlatformAdmin: isPlatformPriv,
      memberships: activeMemberships,
      roleCodes: activeRoleAssignments.map((ra) => ra.roles.code),
    });

    return {
      status: "authenticated",
      redirectTo: sanitizeReturnTo(data.returnTo, defaultLanding),
    };
  });

export const requestEmailOtpFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => requestEmailOtpSchema.parse(input))
  .handler(async ({ data }): Promise<{ message: string }> => {
    const meta = getRequestMeta();
    const normalizedEmail = data.email.trim().toLowerCase();
    await enforceRateLimitAsync(`otp_req_ip:${meta.ipAddress ?? "unknown"}`, RATE_LIMITS.loginIp);
    await enforceRateLimitAsync(`otp_req_acct:${normalizedEmail}`, RATE_LIMITS.passwordRecovery);

    const supabase = createSupabaseAuthClient();
    await supabase.auth.signInWithOtp({
      email: normalizedEmail,
      options: {
        shouldCreateUser: false,
        emailRedirectTo: `${getSiteOrigin()}${sanitizeReturnTo(data.returnTo, "/portal")}`,
      },
    });

    // Always return identical generic message to prevent email enumeration
    return {
      message: "If an account exists for that email address, a one-time code has been sent.",
    };
  });

export const verifyEmailOtpFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => verifyEmailOtpSchema.parse(input))
  .handler(async ({ data }): Promise<LoginResult> => {
    const meta = getRequestMeta();
    const normalizedEmail = data.email.trim().toLowerCase();
    await enforceRateLimitAsync(`otp_ver_ip:${meta.ipAddress ?? "unknown"}`, RATE_LIMITS.loginIp);
    await enforceRateLimitAsync(`otp_ver_acct:${normalizedEmail}`, RATE_LIMITS.login);

    const supabase = createSupabaseAuthClient();
    const { data: authData, error } = await supabase.auth.verifyOtp({
      email: normalizedEmail,
      token: data.token.trim(),
      type: "email",
    });

    if (error || !authData.session || !authData.user) {
      await logSecurityEvent({
        eventType: "login_failed",
        severity: "low",
        metadata: { reason: "invalid_email_otp" },
        ...meta,
      });
      throw AppError.unauthorized("Invalid or expired verification code.");
    }

    const prisma = getPrisma();
    const appUser = await prisma.app_users.findUnique({
      where: { id: authData.user.id },
      select: {
        id: true,
        status: true,
        preferred_locale: true,
        must_change_password: true,
      },
    });

    if (appUser && (appUser.status === "suspended" || appUser.status === "deactivated")) {
      try {
        await createSupabaseAuthClient(authData.session.access_token).auth.signOut();
      } catch {
        // best effort remote sign-out
      }
      clearAuthCookies();
      return { status: "suspended", redirectTo: "/account-suspended" };
    }

    setAuthCookies(authData.session.access_token, authData.session.refresh_token);
    if (appUser?.preferred_locale === "ar" || appUser?.preferred_locale === "en") {
      setLocaleCookie(appUser.preferred_locale);
    }
    if (appUser) {
      const now = new Date();
      await prisma.app_users.update({
        where: { id: appUser.id },
        data: { last_seen_at: now, last_login_at: now },
      });
    }

    const [platformRoles, activeMemberships, activeRoleAssignments] = await Promise.all([
      prisma.platform_role_assignments.findMany({
        where: { user_id: authData.user.id, is_active: true },
        select: { roles: { select: { code: true } } },
      }),
      prisma.organization_memberships.findMany({
        where: { user_id: authData.user.id, status: "active" },
        select: {
          organization_id: true,
          membership_type: true,
          organizations: {
            select: {
              organization_settings: {
                select: { require_mfa_for_privileged: true, require_mfa_for_all_staff: true },
              },
            },
          },
        },
      }),
      prisma.user_role_assignments.findMany({
        where: { user_id: authData.user.id, is_active: true },
        select: { organization_id: true, roles: { select: { code: true } } },
      }),
    ]);

    const aal = decodeJwtAal(authData.session.access_token);
    const hasVerifiedMfaFactor = (authData.user.factors ?? []).some(
      (f) => f.factor_type === "totp" && f.status === "verified",
    );
    const isPlatformPriv = platformRoles.some((pr) => PRIVILEGED_ROLE_CODES.has(pr.roles.code));
    const policyRequiresMfa =
      isPlatformPriv ||
      activeMemberships.some((m) => {
        const settings = m.organizations.organization_settings;
        const staffReq =
          (settings?.require_mfa_for_all_staff ?? true) &&
          (m.membership_type === "employee" || m.membership_type === "both");
        const privReq =
          (settings?.require_mfa_for_privileged ?? true) &&
          activeRoleAssignments.some(
            (ra) => ra.organization_id === m.organization_id && PRIVILEGED_ROLE_CODES.has(ra.roles.code),
          );
        return staffReq || privReq;
      });

    if (policyRequiresMfa && hasVerifiedMfaFactor && aal !== "aal2") {
      return { status: "mfa_required", redirectTo: "/mfa-challenge" };
    }
    if (policyRequiresMfa && !hasVerifiedMfaFactor) {
      return { status: "mfa_enrollment_required", redirectTo: "/account/mfa/setup" };
    }

    const defaultLanding = resolveDefaultLandingRoute({
      isPlatformAdmin: isPlatformPriv,
      memberships: activeMemberships,
      roleCodes: activeRoleAssignments.map((ra) => ra.roles.code),
    });

    await logSecurityEvent({
      actorUserId: authData.user.id,
      targetUserId: authData.user.id,
      eventType: "login_succeeded",
      severity: "info",
      metadata: { method: "email_otp" },
      ...meta,
    });

    return {
      status: "authenticated",
      redirectTo: sanitizeReturnTo(data.returnTo, defaultLanding),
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
    const normalizedEmail = data.email.trim().toLowerCase();
    await enforceRateLimitAsync(`recovery_ip:${meta.ipAddress ?? "unknown"}`, RATE_LIMITS.passwordRecovery);
    await enforceRateLimitAsync(`recovery_acct:${normalizedEmail}`, RATE_LIMITS.passwordRecovery);

    const supabase = createSupabaseAuthClient();
    const redirectTo = `${getSiteOrigin()}/reset-password`;
    await supabase.auth.resetPasswordForEmail(normalizedEmail, { redirectTo });

    // Always return identical generic message to prevent email enumeration
    return {
      message: "If an account exists for that email address, a password reset link has been sent.",
    };
  });

export const exchangeAuthCodeFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        accessToken: z.string().min(1).max(4096),
        refreshToken: z.string().min(1).max(4096),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }): Promise<{ ok: true }> => {
    const meta = getRequestMeta();
    await enforceRateLimitAsync(`auth_exchange:${meta.ipAddress ?? "unknown"}`, RATE_LIMITS.loginIp);

    const client = createSupabaseAuthClient();
    const { data: userData, error } = await client.auth.getUser(data.accessToken);
    if (error || !userData.user) {
      throw AppError.sessionExpired("The verification link is invalid or has expired.");
    }

    // Bind accessToken & refreshToken together and verify they belong to the same user
    const { data: sessionData, error: setErr } = await client.auth.setSession({
      access_token: data.accessToken,
      refresh_token: data.refreshToken,
    });
    if (setErr || !sessionData.session || !sessionData.user || sessionData.user.id !== userData.user.id) {
      throw AppError.sessionExpired("The verification link is invalid or has expired.");
    }

    setAuthCookies(sessionData.session.access_token, sessionData.session.refresh_token);
    return { ok: true };
  });

export const resetPasswordFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => resetPasswordSchema.parse(input))
  .handler(async ({ data }): Promise<{ ok: true }> => {
    const meta = getRequestMeta();
    await enforceRateLimitAsync(`pw_reset:${meta.ipAddress ?? "unknown"}`, RATE_LIMITS.passwordRecovery);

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

    // Enforce that ONLY a genuine recovery token (amr includes 'recovery') can reset without currentPassword
    const amr = decodeJwtAmr(accessToken);
    if (!amr.includes("recovery")) {
      await logSecurityEvent({
        actorUserId: userData.user.id,
        targetUserId: userData.user.id,
        eventType: "suspicious_auth",
        severity: "high",
        metadata: { reason: "reset_password_without_recovery_amr", amr },
        ...meta,
      });
      throw AppError.forbidden("A valid password recovery link is required to reset your password.");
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

    // Revoke all existing sessions globally after password reset
    try {
      await admin.auth.admin.signOut(accessToken, "global");
    } catch {
      // Best-effort revocation; cookies are cleared below
    }

    await getPrisma().app_users.updateMany({
      where: { id: userData.user.id },
      data: {
        must_change_password: false,
        temp_password_expires_at: null,
        password_changed_at: new Date(),
      },
    });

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
    const normalizedEmail = data.email.trim().toLowerCase();
    await enforceRateLimitAsync(`verify_ip:${meta.ipAddress ?? "unknown"}`, RATE_LIMITS.passwordRecovery);
    await enforceRateLimitAsync(`verify_acct:${normalizedEmail}`, RATE_LIMITS.passwordRecovery);

    const supabase = createSupabaseAuthClient();
    await supabase.auth.resend({
      type: "signup",
      email: normalizedEmail,
      options: { emailRedirectTo: `${getSiteOrigin()}/verify-email` },
    });

    return {
      message: "If your email requires verification, a fresh link has been sent.",
    };
  });

export const changePasswordFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => changePasswordSchema.parse(input))
  .handler(async ({ data }): Promise<{ ok: true; redirectTo: string }> => {
    const session = await requireActiveSession({
      allowPasswordChangeRequired: true,
      allowPendingMfaEnrollment: true,
    });
    const meta = getRequestMeta();
    await enforceRateLimitAsync(`pw_change:${session.userId}`, RATE_LIMITS.passwordChange);

    // Validate new password against active organization policy (if any)
    const prisma = getPrisma();
    if (session.activeOrganizationId) {
      const orgSettings = await prisma.organization_settings.findUnique({
        where: { organization_id: session.activeOrganizationId },
        select: { password_min_length: true, password_require_complexity: true },
      });
      if (orgSettings) {
        const policyCheck = validatePasswordAgainstPolicy(data.newPassword, {
          minLength: orgSettings.password_min_length,
          requireComplexity: orgSettings.password_require_complexity,
        });
        if (!policyCheck.valid) {
          throw AppError.validation(policyCheck.errors[0] ?? "Password does not meet policy.", {
            newPassword: policyCheck.errors,
          });
        }
      }
    }

    // Re-authenticate with current password before allowing change
    const verifyClient = createSupabaseAuthClient();
    const { data: reauthData, error: verifyError } = await verifyClient.auth.signInWithPassword({
      email: session.email,
      password: data.currentPassword,
    });
    if (verifyError || !reauthData.session) {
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

    await prisma.app_users.update({
      where: { id: session.userId },
      data: {
        must_change_password: false,
        temp_password_expires_at: null,
        password_changed_at: new Date(),
      },
    });

    // Revoke other active sessions globally while keeping the current session fresh
    try {
      await admin.auth.admin.signOut(reauthData.session.access_token, "others");
      setAuthCookies(reauthData.session.access_token, reauthData.session.refresh_token);
    } catch {
      // Best-effort revocation
    }

    await logSecurityEvent({
      actorUserId: session.userId,
      targetUserId: session.userId,
      eventType: "password_changed",
      severity: "medium",
      ...meta,
    });

    const redirectTo = session.mfaEnrollmentRequired
      ? "/account/mfa/setup"
      : session.mfaRequired
        ? "/mfa-challenge"
        : "/";
    return { ok: true, redirectTo };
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
    if (session.accountStatus === "suspended" || session.accountStatus === "deactivated") {
      throw AppError.accountSuspended();
    }
    const meta = getRequestMeta();
    await enforceRateLimitAsync(`mfa:${session.userId}`, RATE_LIMITS.mfaVerify);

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
    await enforceRateLimitAsync(`mfa:${session.userId}`, RATE_LIMITS.mfaVerify);

    // Require step-up authentication (aal2) before removing a verified MFA factor
    if (session.aal !== "aal2") {
      throw AppError.mfaRequired("Please complete MFA verification before removing a factor.");
    }

    // Re-verify password if supplied (mandatory defense-in-depth step-up)
    if (!data.currentPassword) {
      throw AppError.validation("Current password is required to disable MFA.", {
        currentPassword: ["Current password is required."],
      });
    }
    const verifyClient = createSupabaseAuthClient();
    const { error: pwErr } = await verifyClient.auth.signInWithPassword({
      email: session.email,
      password: data.currentPassword,
    });
    if (pwErr) {
      throw AppError.validation("Current password is incorrect.", {
        currentPassword: ["Current password is incorrect."],
      });
    }

    // Block removing the last verified factor when org policy mandates MFA
    const { accessToken, refreshToken } = getAuthTokens();
    if (!accessToken || !refreshToken) throw AppError.unauthorized();

    const client = createSupabaseAuthClient(accessToken);
    await client.auth.setSession({ access_token: accessToken, refresh_token: refreshToken });
    const { data: factorsData } = await client.auth.mfa.listFactors();
    const verifiedFactors = (factorsData?.totp ?? []).filter((f) => f.status === "verified");
    const policyMandatesMfa =
      session.isPlatformAdmin ||
      session.memberships.some(
        (m) =>
          m.membershipStatus === "active" &&
          ((m.requireMfaForPrivileged && m.roles.some((r) => PRIVILEGED_ROLE_CODES.has(r.roleCode))) ||
            (m.requireMfaForAllStaff &&
              (m.membershipType === "employee" || m.membershipType === "both"))),
      );
    if (policyMandatesMfa && verifiedFactors.length <= 1) {
      throw AppError.forbidden(
        "Your organization policy requires MFA. Enroll a replacement factor before removing this one.",
      );
    }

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
  inviteeFullName: string | null;
  invitationMessage: string | null;
  invitationType: "employee" | "member";
  intendedRoleNames: string[];
  intendedBranchNames: string[];
  expiresAt: string;
  requiresAccountCreation: boolean;
  signedInEmail: string | null;
  sessionEmailMismatch: boolean;
  sessionEmailUnverified: boolean;
  passwordMinLength: number;
  passwordRequireComplexity: boolean;
}

export const getInvitationPreviewFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => invitationTokenSchema.parse(input))
  .handler(async ({ data }): Promise<InvitationPreview> => {
    const tokenHash = hashInvitationToken(data.token);
    const prisma = getPrisma();
    const invite = await prisma.user_invitations.findUnique({
      where: { token_hash: tokenHash },
      include: {
        organizations: {
          select: {
            name: true,
            slug: true,
            status: true,
            organization_settings: {
              select: { password_min_length: true, password_require_complexity: true },
            },
          },
        },
      },
    });

    if (!invite || invite.status !== "pending") {
      throw AppError.notFound("This invitation is invalid, already used, or revoked");
    }
    if (invite.expires_at.getTime() <= Date.now()) {
      await prisma.user_invitations.updateMany({
        where: { id: invite.id, status: "pending" },
        data: { status: "expired" },
      });
      await logSecurityEvent({
        organizationId: invite.organization_id,
        eventType: "invitation_expired",
        severity: "info",
        metadata: { invitationId: invite.id },
      });
      throw AppError.validation("This invitation has expired. Please request a new invitation.");
    }
    if (invite.organizations.status !== "active") {
      throw AppError.orgSuspended();
    }

    const scopedRoles = Array.isArray(invite.intended_role_assignments)
      ? (invite.intended_role_assignments as Array<{ roleId?: string }>)
          .map((r) => r.roleId)
          .filter((id): id is string => typeof id === "string")
      : [];
    const roleIds = Array.from(new Set([...invite.intended_role_ids, ...scopedRoles]));
    const [roles, branches, session] = await Promise.all([
      roleIds.length > 0
        ? prisma.roles.findMany({ where: { id: { in: roleIds } }, select: { name: true } })
        : Promise.resolve([]),
      invite.intended_branch_ids.length > 0
        ? prisma.branches.findMany({
            where: { id: { in: invite.intended_branch_ids }, organization_id: invite.organization_id },
            select: { name: true },
          })
        : Promise.resolve([]),
      getCurrentSession(),
    ]);

    const signedInEmail = session?.email ?? null;
    const sessionEmailMismatch = Boolean(
      session && session.email.toLowerCase() !== invite.email.toLowerCase(),
    );
    const sessionEmailUnverified = Boolean(
      session && !sessionEmailMismatch && !session.emailVerified,
    );

    return {
      organizationName: invite.organizations.name,
      organizationSlug: invite.organizations.slug,
      email: invite.email,
      inviteeFullName: invite.invitee_full_name,
      invitationMessage: invite.invitation_message,
      invitationType: invite.invitation_type as "employee" | "member",
      intendedRoleNames: roles.map((r) => r.name),
      intendedBranchNames: branches.map((b) => b.name),
      expiresAt: invite.expires_at.toISOString(),
      requiresAccountCreation: !session,
      signedInEmail,
      sessionEmailMismatch,
      sessionEmailUnverified,
      passwordMinLength: invite.organizations.organization_settings?.password_min_length ?? 10,
      passwordRequireComplexity:
        invite.organizations.organization_settings?.password_require_complexity ?? true,
    };
  });

export const acceptInvitationFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => acceptInvitationSchema.parse(input))
  .handler(async ({ data }): Promise<{ ok: true; redirectTo: string }> => {
    const meta = getRequestMeta();
    await enforceRateLimitAsync(`invite:${meta.ipAddress ?? "unknown"}`, RATE_LIMITS.invitationAccept);

    const tokenHash = hashInvitationToken(data.token);
    const prisma = getPrisma();
    const existingInvite = await prisma.user_invitations.findUnique({
      where: { token_hash: tokenHash },
      include: {
        organizations: {
          select: {
            status: true,
            organization_settings: {
              select: {
                password_min_length: true,
                password_require_complexity: true,
                require_mfa_for_all_staff: true,
                require_mfa_for_privileged: true,
              },
            },
          },
        },
      },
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
      await prisma.user_invitations.updateMany({
        where: { id: existingInvite.id, status: "pending" },
        data: { status: "expired" },
      });
      await logSecurityEvent({
        organizationId: existingInvite.organization_id,
        eventType: "invitation_expired",
        severity: "info",
        metadata: { invitationId: existingInvite.id },
        ...meta,
      });
      throw AppError.validation("This invitation has expired.");
    }
    if (existingInvite.organizations.status !== "active") {
      throw AppError.orgSuspended();
    }

    let userId: string;
    let userHasVerifiedMfa = false;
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
      userHasVerifiedMfa = currentSession.hasVerifiedMfaFactor;
    } else {
      if (!data.password || !data.fullName) {
        throw AppError.validation("Full name and password are required to create your account.");
      }
      const policy = existingInvite.organizations.organization_settings;
      const policyCheck = validatePasswordAgainstPolicy(data.password, {
        minLength: policy?.password_min_length ?? 10,
        requireComplexity: policy?.password_require_complexity ?? true,
      });
      if (!policyCheck.valid) {
        throw AppError.validation(policyCheck.errors[0] ?? "Password does not meet policy.", {
          password: policyCheck.errors,
        });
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

    // Atomic single-use acceptance + profile activation + scoped roles + overrides + audit inside DB transaction
    await prisma.$transaction(async (tx) => {
      const now = new Date();
      const updated = await tx.user_invitations.updateMany({
        where: {
          id: existingInvite.id,
          status: "pending",
          expires_at: { gt: now },
        },
        data: {
          status: "accepted",
          accepted_at: now,
          accepted_by: userId,
        },
      });
      if (updated.count !== 1) {
        throw AppError.conflict("This invitation has already been accepted or revoked.");
      }

      // Sync phone & password onboarding timestamps onto app_users
      await tx.app_users.updateMany({
        where: { id: userId },
        data: {
          ...(existingInvite.invitee_phone ? { phone: existingInvite.invitee_phone } : {}),
          ...(currentSession ? {} : { password_changed_at: now, must_change_password: false }),
          last_login_at: now,
          last_seen_at: now,
        },
      });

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
            joined_at: now,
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
          data: { membership_type: nextType, status: "active", joined_at: existingMembership.joined_at ?? now },
        });
      }

      if (targetType === "employee" && existingInvite.employee_id) {
        await tx.employees.update({
          where: { id: existingInvite.employee_id },
          data: {
            user_id: userId,
            status: "active",
            approval_status: "approved",
            approved_by: existingInvite.invited_by,
            approved_at: now,
          },
        });
        await tx.employee_branch_assignments.updateMany({
          where: {
            organization_id: existingInvite.organization_id,
            employee_id: existingInvite.employee_id,
            status: "pending",
          },
          data: { status: "active" },
        });

        const scopedRoleAssignments = Array.isArray(existingInvite.intended_role_assignments)
          ? (existingInvite.intended_role_assignments as Array<{
              roleId: string;
              scopeType: "organization" | "branch";
              branchId?: string | null;
            }>)
          : [];

        if (scopedRoleAssignments.length > 0) {
          for (const ra of scopedRoleAssignments) {
            await tx.user_role_assignments.create({
              data: {
                organization_id: existingInvite.organization_id,
                user_id: userId,
                role_id: ra.roleId,
                scope_type: ra.scopeType,
                branch_id: ra.scopeType === "branch" ? (ra.branchId ?? null) : null,
                assigned_by: existingInvite.invited_by,
                is_active: true,
              },
            });
          }
        } else {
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
        }

        const intendedOverrides = Array.isArray(existingInvite.intended_permission_overrides)
          ? (existingInvite.intended_permission_overrides as Array<{
              permissionId: string;
              effect: "grant" | "deny";
              scopeType: "organization" | "branch";
              branchId?: string | null;
              reason: string;
              expiresAt?: string | null;
            }>)
          : [];
        for (const ov of intendedOverrides) {
          await tx.user_permission_overrides.create({
            data: {
              organization_id: existingInvite.organization_id,
              user_id: userId,
              permission_id: ov.permissionId,
              effect: ov.effect,
              scope_type: ov.scopeType,
              branch_id: ov.scopeType === "branch" ? (ov.branchId ?? null) : null,
              reason: ov.reason,
              expires_at: ov.expiresAt ? new Date(ov.expiresAt) : null,
              granted_by: existingInvite.invited_by,
            },
          });
        }
      } else if (targetType === "member" && existingInvite.member_id) {
        await tx.members.update({
          where: { id: existingInvite.member_id },
          data: { user_id: userId, status: "active", joined_at: now },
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

      await logSecurityEvent(
        {
          organizationId: existingInvite.organization_id,
          actorUserId: userId,
          targetUserId: userId,
          eventType: "invitation_accepted",
          severity: "info",
          metadata: { invitationId: existingInvite.id, invitationType: existingInvite.invitation_type },
          ...meta,
        },
        { db: tx },
      );
    });

    setActiveOrgCookie(existingInvite.organization_id);
    const requiresMfa =
      existingInvite.invitation_type === "employee" &&
      (existingInvite.organizations.organization_settings?.require_mfa_for_all_staff ?? true);
    return {
      ok: true,
      redirectTo: requiresMfa && !userHasVerifiedMfa ? "/account/mfa/setup" : "/",
    };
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
    await enforceRateLimitAsync(`regreq:${session.userId}`, RATE_LIMITS.registrationRequest);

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
