import { getPrisma } from "@/server/db/client";
import { createSupabaseAuthClient } from "@/server/supabase/auth-client";
import {
  clearAuthCookies,
  decodeJwtAal,
  getActiveOrgCookie,
  getAuthTokens,
  setAuthCookies,
} from "@/server/auth/cookies";
import {
  PRIVILEGED_ROLE_CODES,
  type AssuranceLevel,
  type MembershipStatus,
  type MembershipType,
  type OrganizationStatus,
  type SessionContext,
  type SessionMembership,
  type UserAccountStatus,
} from "@/server/auth/types";

/**
 * Resolve the current authenticated session from HTTP-only cookies.
 * - Verifies JWT with Supabase GoTrue (`auth.getUser`) — never trusts raw cookies.
 * - Silently refreshes expired access token using refresh cookie if valid.
 * - Loads `app_users`, platform roles, org memberships, and MFA assurance level.
 */
export async function getCurrentSession(): Promise<SessionContext | null> {
  const { accessToken, refreshToken } = getAuthTokens();
  if (!accessToken && !refreshToken) return null;

  let activeAccessToken = accessToken;
  let verifiedUser = null;

  if (activeAccessToken) {
    const client = createSupabaseAuthClient(activeAccessToken);
    const { data, error } = await client.auth.getUser(activeAccessToken);
    if (!error && data.user) {
      verifiedUser = data.user;
    }
  }

  // Attempt silent refresh if access token missing or expired
  if (!verifiedUser && refreshToken) {
    const client = createSupabaseAuthClient();
    const { data, error } = await client.auth.refreshSession({ refresh_token: refreshToken });
    if (!error && data.session && data.user) {
      activeAccessToken = data.session.access_token;
      verifiedUser = data.user;
      setAuthCookies(data.session.access_token, data.session.refresh_token);
    } else {
      clearAuthCookies();
      return null;
    }
  }

  if (!verifiedUser || !activeAccessToken) {
    return null;
  }

  const aal: AssuranceLevel = decodeJwtAal(activeAccessToken);
  const factors = verifiedUser.factors ?? [];
  const hasVerifiedMfaFactor = factors.some(
    (f) => f.status === "verified" && f.factor_type === "totp",
  );

  const prisma = getPrisma();
  const now = new Date();

  const [appUser, platformGrants, memberships, roleAssignments] = await Promise.all([
    prisma.app_users.findUnique({
      where: { id: verifiedUser.id },
      select: {
        id: true,
        email: true,
        full_name: true,
        display_name: true,
        avatar_url: true,
        preferred_locale: true,
        status: true,
        must_change_password: true,
        temp_password_expires_at: true,
        password_changed_at: true,
      },
    }),
    prisma.platform_role_assignments.findMany({
      where: {
        user_id: verifiedUser.id,
        is_active: true,
        valid_from: { lte: now },
        OR: [{ valid_until: null }, { valid_until: { gt: now } }],
      },
      include: { roles: { select: { code: true, is_active: true } } },
    }),
    prisma.organization_memberships.findMany({
      where: { user_id: verifiedUser.id },
      include: {
        organizations: {
          select: {
            id: true,
            name: true,
            slug: true,
            status: true,
            currency_code: true,
            organization_settings: {
              select: {
                require_mfa_for_privileged: true,
                require_mfa_for_all_staff: true,
                default_locale: true,
              },
            },
          },
        },
      },
      orderBy: { created_at: "asc" },
    }),
    prisma.user_role_assignments.findMany({
      where: {
        user_id: verifiedUser.id,
        is_active: true,
        valid_from: { lte: now },
        OR: [{ valid_until: null }, { valid_until: { gt: now } }],
      },
      include: { roles: { select: { id: true, code: true, name: true, is_active: true } } },
    }),
  ]);

  const isPlatformSuperAdmin = platformGrants.some(
    (g) => g.roles.is_active && g.roles.code === "platform_super_admin",
  );
  const isPlatformAdmin =
    isPlatformSuperAdmin ||
    platformGrants.some((g) => g.roles.is_active && g.roles.code === "platform_admin");

  const rolesByOrg = new Map<string, SessionMembership["roles"]>();
  for (const ra of roleAssignments) {
    if (!ra.roles.is_active) continue;
    const list = rolesByOrg.get(ra.organization_id) ?? [];
    list.push({
      roleId: ra.roles.id,
      roleCode: ra.roles.code,
      roleName: ra.roles.name,
      scopeType: ra.scope_type === "branch" ? "branch" : "organization",
      branchId: ra.branch_id,
    });
    rolesByOrg.set(ra.organization_id, list);
  }

  const mappedMemberships: SessionMembership[] = memberships.map((m) => ({
    organizationId: m.organization_id,
    organizationName: m.organizations.name,
    organizationSlug: m.organizations.slug,
    organizationStatus: m.organizations.status as OrganizationStatus,
    membershipType: m.membership_type as MembershipType,
    membershipStatus: m.status as MembershipStatus,
    requireMfaForPrivileged:
      m.organizations.organization_settings?.require_mfa_for_privileged ?? true,
    requireMfaForAllStaff: m.organizations.organization_settings?.require_mfa_for_all_staff ?? true,
    defaultLocale: m.organizations.organization_settings?.default_locale === "ar" ? "ar" : "en",
    currencyCode: m.organizations.currency_code,
    roles: rolesByOrg.get(m.organization_id) ?? [],
  }));

  const preferredOrgId = getActiveOrgCookie();
  const activeOrg =
    mappedMemberships.find(
      (m) =>
        m.organizationId === preferredOrgId &&
        m.membershipStatus === "active" &&
        m.organizationStatus === "active",
    ) ??
    mappedMemberships.find(
      (m) => m.membershipStatus === "active" && m.organizationStatus === "active",
    ) ??
    null;

  // Determine whether MFA (aal2) is currently required for this user
  const holdsPrivilegedRole =
    isPlatformAdmin ||
    mappedMemberships.some(
      (m) =>
        m.membershipStatus === "active" &&
        m.requireMfaForPrivileged &&
        m.roles.some((r) => PRIVILEGED_ROLE_CODES.has(r.roleCode)),
    );
  const staffMfaRequired = mappedMemberships.some(
    (m) =>
      m.membershipStatus === "active" &&
      m.requireMfaForAllStaff &&
      (m.membershipType === "employee" || m.membershipType === "both"),
  );
  // Enforce mandatory MFA challenge for enrolled users AND mandatory enrollment
  // when org policy demands MFA for privileged roles or all staff.
  const policyRequiresMfa = holdsPrivilegedRole || staffMfaRequired;
  const mfaRequired = hasVerifiedMfaFactor && policyRequiresMfa && aal !== "aal2";
  const mfaEnrollmentRequired = !hasVerifiedMfaFactor && policyRequiresMfa;

  return {
    userId: verifiedUser.id,
    email: verifiedUser.email ?? appUser?.email ?? "",
    emailVerified: Boolean(verifiedUser.email_confirmed_at),
    fullName: appUser?.full_name ?? verifiedUser.email?.split("@")[0] ?? "User",
    displayName: appUser?.display_name ?? null,
    avatarUrl: appUser?.avatar_url ?? null,
    preferredLocale: appUser?.preferred_locale === "ar" ? "ar" : "en",
    accountStatus: (appUser?.status ?? "active") as UserAccountStatus,
    isPlatformAdmin,
    isPlatformSuperAdmin,
    aal,
    hasVerifiedMfaFactor,
    mfaRequired,
    mfaEnrollmentRequired,
    mustChangePassword: Boolean(appUser?.must_change_password),
    tempPasswordExpiresAt: appUser?.temp_password_expires_at
      ? appUser.temp_password_expires_at.toISOString()
      : null,
    passwordChangedAt: appUser?.password_changed_at
      ? appUser.password_changed_at.toISOString()
      : null,
    memberships: mappedMemberships,
    activeOrganizationId: activeOrg?.organizationId ?? null,
  };
}
