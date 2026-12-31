// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import * as authMod from "@/server/auth/authorization";
import { hasAnyTrainingPermission, TRAINING_PERM_GROUPS } from "../permissions";
import type { SessionContext } from "@/server/auth/types";

const staffSession: SessionContext = {
  userId: "00000000-0000-0000-0000-000000000001",
  email: "trainer@test.local",
  emailVerified: true,
  fullName: "Test Trainer",
  displayName: "Test Trainer",
  avatarUrl: null,
  preferredLocale: "en",
  accountStatus: "active",
  isPlatformAdmin: false,
  isPlatformSuperAdmin: false,
  aal: "aal1",
  hasVerifiedMfaFactor: false,
  mfaRequired: false,
  mfaEnrollmentRequired: false,
  mustChangePassword: false,
  tempPasswordExpiresAt: null,
  passwordChangedAt: null,
  memberships: [],
  activeOrganizationId: "00000000-0000-0000-0000-000000000010",
};

describe("training dual-catalog RBAC guards", () => {
  it("blocks access immediately when ANY alias has override_deny", async () => {
    const spy = vi.spyOn(authMod, "checkUserPermission").mockImplementation(async (_u, _o, code) => {
      if (code === "training_programs.programs.view") {
        return { allowed: true, source: "role_org", reason: "Granted by role" };
      }
      return { allowed: false, source: "override_deny", reason: "Explicit deny override" };
    });

    const ok = await hasAnyTrainingPermission(
      staffSession,
      "00000000-0000-0000-0000-000000000010",
      TRAINING_PERM_GROUPS.programsView,
    );
    expect(ok).toBe(false);
    spy.mockRestore();
  });

  it("ensures assignmentsCreate has NO alias to customize", () => {
    expect(TRAINING_PERM_GROUPS.assignmentsCreate).toEqual([
      "training_programs.assignments.create",
    ]);
  });

  it("allows legacy alias when new permission is missing and no deny exists", async () => {
    const spy = vi.spyOn(authMod, "checkUserPermission").mockImplementation(async (_u, _o, code) => {
      if (code === "training_programs.view") {
        return { allowed: true, source: "role_org", reason: "Granted by legacy role perm" };
      }
      return { allowed: false, source: "default_deny", reason: "Not granted" };
    });

    const ok = await hasAnyTrainingPermission(
      staffSession,
      "00000000-0000-0000-0000-000000000010",
      TRAINING_PERM_GROUPS.programsView,
    );
    expect(ok).toBe(true);
    spy.mockRestore();
  });
});
