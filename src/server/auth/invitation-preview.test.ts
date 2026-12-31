// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { hashInvitationToken } from "@/server/lib/security";
import { translate } from "@/lib/i18n/index";

vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    let validator: ((input: unknown) => unknown) | undefined;
    const builder = {
      validator(fn: (input: unknown) => unknown) {
        validator = fn;
        return builder;
      },
      handler(fn: (ctx: { data: unknown }) => unknown) {
        return async (args?: { data?: unknown }) => {
          const validated = validator ? validator(args?.data) : args?.data;
          return fn({ data: validated });
        };
      },
    };
    return builder;
  },
}));

const mockFindUnique = vi.fn();
const mockRolesFindMany = vi.fn();
const mockBranchesFindMany = vi.fn();
const mockGetCurrentSession = vi.fn();
const mockEnforceRateLimitAsync = vi.fn();

vi.mock("@/server/db/client", () => ({
  getPrisma: () => ({
    user_invitations: {
      findUnique: mockFindUnique,
      updateMany: vi.fn(),
    },
    roles: { findMany: mockRolesFindMany },
    branches: { findMany: mockBranchesFindMany },
  }),
}));

vi.mock("@/server/auth/session", () => ({
  getCurrentSession: () => mockGetCurrentSession(),
}));

vi.mock("@/server/lib/rate-limit", () => ({
  enforceRateLimitAsync: (...args: unknown[]) => mockEnforceRateLimitAsync(...args),
  RATE_LIMITS: {
    invitationAccept: { capacity: 10, windowSeconds: 60 },
  },
}));

vi.mock("@/server/auth/cookies", () => ({
  clearAuthCookies: vi.fn(),
  decodeJwtAal: vi.fn(),
  decodeJwtAmr: vi.fn(),
  getAuthTokens: vi.fn(),
  getRequestMeta: () => ({ ipAddress: "127.0.0.1", userAgent: "vitest", requestId: "req-1" }),
  setActiveOrgCookie: vi.fn(),
  setAuthCookies: vi.fn(),
  setLocaleCookie: vi.fn(),
}));

vi.mock("@/server/lib/audit", () => ({
  logAuditEvent: vi.fn(),
  logSecurityEvent: vi.fn(),
}));

const RAW_TOKEN = "a".repeat(32);

function makePendingInvite(email = "ahmedhassanwebai@gmail.com") {
  return {
    id: "invite-1",
    organization_id: "org-1",
    email,
    invitee_full_name: "Ali Medo",
    invitation_message: null,
    invitation_type: "employee",
    intended_role_ids: [],
    intended_role_assignments: [],
    intended_branch_ids: [],
    status: "pending",
    expires_at: new Date(Date.now() + 24 * 3600_000),
    token_hash: hashInvitationToken(RAW_TOKEN),
    organizations: {
      name: "Default Gym",
      slug: "default-gym",
      status: "active",
      organization_settings: {
        password_min_length: 10,
        password_require_complexity: true,
      },
    },
  };
}

describe("getInvitationPreviewFn session state", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockEnforceRateLimitAsync.mockResolvedValue(undefined);
    mockRolesFindMany.mockResolvedValue([]);
    mockBranchesFindMany.mockResolvedValue([]);
    mockFindUnique.mockResolvedValue(makePendingInvite());
  });

  it("returns mismatch=true and signedInEmail when signed in as a different user", async () => {
    mockGetCurrentSession.mockResolvedValue({
      userId: "admin-1",
      email: "ahmedmedodev@gmail.com",
      emailVerified: true,
    });

    const { getInvitationPreviewFn } = await import("@/server/functions/auth");
    const result = await getInvitationPreviewFn({ data: { token: RAW_TOKEN } });

    expect(result.requiresAccountCreation).toBe(false);
    expect(result.signedInEmail).toBe("ahmedmedodev@gmail.com");
    expect(result.sessionEmailMismatch).toBe(true);
    expect(result.sessionEmailUnverified).toBe(false);
  });

  it("matches case-insensitively and flags unverified emails when matched", async () => {
    mockGetCurrentSession.mockResolvedValue({
      userId: "user-1",
      email: "AhmedHassanWebAI@gmail.com",
      emailVerified: false,
    });

    const { getInvitationPreviewFn } = await import("@/server/functions/auth");
    const result = await getInvitationPreviewFn({ data: { token: RAW_TOKEN } });

    expect(result.sessionEmailMismatch).toBe(false);
    expect(result.sessionEmailUnverified).toBe(true);
    expect(result.signedInEmail).toBe("AhmedHassanWebAI@gmail.com");
  });

  it("returns null signedInEmail and mismatch=false when signed out", async () => {
    mockGetCurrentSession.mockResolvedValue(null);

    const { getInvitationPreviewFn } = await import("@/server/functions/auth");
    const result = await getInvitationPreviewFn({ data: { token: RAW_TOKEN } });

    expect(result.requiresAccountCreation).toBe(true);
    expect(result.signedInEmail).toBeNull();
    expect(result.sessionEmailMismatch).toBe(false);
    expect(result.sessionEmailUnverified).toBe(false);
  });

  it("interpolates current and invited email addresses in EN and AR mismatch copy", () => {
    const en = translate("en", "auth.invite.mismatchDesc", {
      currentEmail: "admin@gym.com",
      invitedEmail: "staff@gym.com",
    });
    const ar = translate("ar", "auth.invite.mismatchDesc", {
      currentEmail: "admin@gym.com",
      invitedEmail: "staff@gym.com",
    });

    expect(en).toContain("admin@gym.com");
    expect(en).toContain("staff@gym.com");
    expect(ar).toContain("admin@gym.com");
    expect(ar).toContain("staff@gym.com");
  });
});
