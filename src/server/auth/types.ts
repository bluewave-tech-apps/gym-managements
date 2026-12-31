/**
 * Client-safe authentication and membership session types.
 * No server-only imports allowed here.
 */
export type UserAccountStatus = "pending" | "active" | "suspended" | "deactivated";
export type OrganizationStatus = "pending_setup" | "active" | "suspended" | "archived";
export type MembershipType = "employee" | "member" | "both";
export type MembershipStatus = "pending" | "active" | "suspended" | "revoked";
export type AssuranceLevel = "aal1" | "aal2";

export interface SessionMembership {
  organizationId: string;
  organizationName: string;
  organizationSlug: string;
  organizationStatus: OrganizationStatus;
  membershipType: MembershipType;
  membershipStatus: MembershipStatus;
  requireMfaForPrivileged: boolean;
  requireMfaForAllStaff: boolean;
  defaultLocale: "en" | "ar";
  currencyCode: string;
  roles: Array<{
    roleId: string;
    roleCode: string;
    roleName: string;
    scopeType: "organization" | "branch";
    branchId: string | null;
  }>;
}

export interface SessionContext {
  userId: string;
  email: string;
  emailVerified: boolean;
  fullName: string;
  displayName: string | null;
  avatarUrl: string | null;
  preferredLocale: "en" | "ar";
  accountStatus: UserAccountStatus;
  isPlatformAdmin: boolean;
  isPlatformSuperAdmin: boolean;
  aal: AssuranceLevel;
  hasVerifiedMfaFactor: boolean;
  mfaRequired: boolean;
  mfaEnrollmentRequired: boolean;
  mustChangePassword: boolean;
  tempPasswordExpiresAt: string | null;
  passwordChangedAt: string | null;
  memberships: SessionMembership[];
  activeOrganizationId: string | null;
}

export const PRIVILEGED_ROLE_CODES = new Set([
  "platform_super_admin",
  "platform_admin",
  "org_owner",
  "org_admin",
]);
