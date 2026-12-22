// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  evaluatePermission,
  type AuthorizationEvaluationInput,
} from "@/server/auth/authorization";

const now = new Date("2026-12-22T12:00:00Z");
const past = new Date("2026-01-01T00:00:00Z");
const future = new Date("2027-01-01T00:00:00Z");

function baseInput(overrides: Partial<AuthorizationEvaluationInput> = {}): AuthorizationEvaluationInput {
  return {
    isAuthenticated: true,
    userStatus: "active",
    organizationStatus: "active",
    membershipStatus: "active",
    permissionCode: "members.suspend",
    permissionIsActive: true,
    branchId: "branch-a1",
    branchIsActive: true,
    overrides: [],
    roleAssignments: [
      {
        scopeType: "branch",
        branchId: "branch-a1",
        validFrom: past,
        validUntil: future,
        isActive: true,
        roleIsActive: true,
        permissionCodes: ["members.view", "members.suspend"],
      },
    ],
    branchAssignments: [
      {
        branchId: "branch-a1",
        status: "active",
        assignedFrom: past,
        assignedUntil: future,
        branchIsActive: true,
      },
    ],
    now,
    ...overrides,
  };
}

describe("evaluatePermission (9-step precedence)", () => {
  it("grants valid branch-scoped role permission with active branch assignment", () => {
    const decision = evaluatePermission(baseInput());
    expect(decision.allowed).toBe(true);
    expect(decision.source).toBe("role_branch");
  });

  it("denies branch-scoped role on a different branch", () => {
    const decision = evaluatePermission(baseInput({ branchId: "branch-a2" }));
    expect(decision.allowed).toBe(false);
    expect(decision.source).toBe("default_deny");
  });

  it("denies when branch assignment has expired", () => {
    const decision = evaluatePermission(
      baseInput({
        branchAssignments: [
          {
            branchId: "branch-a1",
            status: "active",
            assignedFrom: past,
            assignedUntil: new Date("2026-12-01T00:00:00Z"),
            branchIsActive: true,
          },
        ],
      }),
    );
    expect(decision.allowed).toBe(false);
    expect(decision.source).toBe("default_deny");
  });

  it("explicit org deny overrides branch grant and role permissions", () => {
    const decision = evaluatePermission(
      baseInput({
        overrides: [
          {
            permissionCode: "members.suspend",
            effect: "grant",
            scopeType: "branch",
            branchId: "branch-a1",
            expiresAt: future,
            revokedAt: null,
          },
          {
            permissionCode: "members.suspend",
            effect: "deny",
            scopeType: "organization",
            branchId: null,
            expiresAt: future,
            revokedAt: null,
          },
        ],
      }),
    );
    expect(decision.allowed).toBe(false);
    expect(decision.source).toBe("override_deny");
  });

  it("ignores expired deny overrides", () => {
    const decision = evaluatePermission(
      baseInput({
        overrides: [
          {
            permissionCode: "members.suspend",
            effect: "deny",
            scopeType: "organization",
            branchId: null,
            expiresAt: new Date("2026-06-01T00:00:00Z"),
            revokedAt: null,
          },
        ],
      }),
    );
    expect(decision.allowed).toBe(true);
  });

  it("explicit grant override never bypasses suspended user, org, or membership", () => {
    const grantOverride = [
      {
        permissionCode: "members.suspend",
        effect: "grant" as const,
        scopeType: "organization" as const,
        branchId: null,
        expiresAt: future,
        revokedAt: null,
      },
    ];
    expect(evaluatePermission(baseInput({ userStatus: "suspended", overrides: grantOverride })).source).toBe("user_inactive");
    expect(evaluatePermission(baseInput({ organizationStatus: "suspended", overrides: grantOverride })).source).toBe("org_inactive");
    expect(evaluatePermission(baseInput({ membershipStatus: "suspended", overrides: grantOverride })).source).toBe("membership_inactive");
  });

  it("defaults to deny when unauthenticated or no role matches", () => {
    expect(evaluatePermission(baseInput({ isAuthenticated: false })).source).toBe("unauthenticated");
    expect(evaluatePermission(baseInput({ roleAssignments: [] })).source).toBe("default_deny");
  });
});
