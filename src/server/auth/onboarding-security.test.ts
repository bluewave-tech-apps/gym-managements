// @vitest-environment node
import { describe, expect, it } from "vitest";
import { evaluatePermission } from "@/server/auth/authorization";
import { findUnauthorizedDelegations } from "@/server/auth/context";
import {
  createEmployeeSchema,
  resetEmployeeMfaSchema,
  roleAssignmentInputSchema,
} from "@/features/employees/schemas";

describe("employee onboarding security invariants", () => {
  it("enforces explicit DENY override over role grants and explicit GRANT overrides", () => {
    const decision = evaluatePermission({
      isAuthenticated: true,
      userStatus: "active",
      organizationStatus: "active",
      membershipStatus: "active",
      permissionCode: "payments.view",
      permissionIsActive: true,
      branchId: "branch-1",
      branchIsActive: true,
      overrides: [
        {
          permissionCode: "payments.view",
          effect: "grant",
          scopeType: "organization",
          branchId: null,
          expiresAt: null,
          revokedAt: null,
        },
        {
          permissionCode: "payments.view",
          effect: "deny",
          scopeType: "branch",
          branchId: "branch-1",
          expiresAt: null,
          revokedAt: null,
        },
      ],
      roleAssignments: [
        {
          scopeType: "organization",
          branchId: null,
          validFrom: new Date("2020-01-01"),
          validUntil: null,
          isActive: true,
          roleIsActive: true,
          permissionCodes: ["payments.view"],
        },
      ],
      branchAssignments: [
        {
          branchId: "branch-1",
          status: "active",
          assignedFrom: new Date("2020-01-01"),
          assignedUntil: null,
          branchIsActive: true,
        },
      ],
    });
    expect(decision.allowed).toBe(false);
    expect(decision.source).toBe("override_deny");
  });

  it("blocks non-owners from delegating permissions they do not hold", () => {
    const missing = findUnauthorizedDelegations(
      false,
      new Set(["employees.view", "employees.create"]),
      ["employees.view", "employees.manage_mfa", "permissions.override"],
    );
    expect(missing).toEqual(["employees.manage_mfa", "permissions.override"]);
  });

  it("allows org owner / platform super admin to delegate all org permissions", () => {
    expect(
      findUnauthorizedDelegations(true, new Set(), ["employees.manage_mfa", "employees.reset_password"]),
    ).toEqual([]);
  });

  it("validates org vs branch role scope strictly", () => {
    const roleId = "11111111-1111-4111-8111-111111111111";
    const branchId = "22222222-2222-4222-8222-222222222222";
    expect(
      roleAssignmentInputSchema.safeParse({ roleId, scopeType: "organization", branchId: null }).success,
    ).toBe(true);
    expect(
      roleAssignmentInputSchema.safeParse({ roleId, scopeType: "organization", branchId }).success,
    ).toBe(false);
    expect(
      roleAssignmentInputSchema.safeParse({ roleId, scopeType: "branch", branchId: null }).success,
    ).toBe(false);
    expect(
      roleAssignmentInputSchema.safeParse({ roleId, scopeType: "branch", branchId }).success,
    ).toBe(true);
  });

  it("rejects MFA reset without password and 10+ char reason", () => {
    const employeeId = "11111111-1111-4111-8111-111111111111";
    expect(
      resetEmployeeMfaSchema.safeParse({ employeeId, reason: "short", currentPassword: "pw" }).success,
    ).toBe(false);
    expect(
      resetEmployeeMfaSchema.safeParse({
        employeeId,
        reason: "Employee lost phone and verified identity",
        currentPassword: "",
      }).success,
    ).toBe(false);
    expect(
      resetEmployeeMfaSchema.safeParse({
        employeeId,
        reason: "Employee lost phone and verified identity",
        currentPassword: "AdminStrongPassword!1",
      }).success,
    ).toBe(true);
  });

  it("rejects unexpected fields on createEmployeeSchema (strict mass-assignment guard)", () => {
    const parsed = createEmployeeSchema.safeParse({
      primaryBranchId: "11111111-1111-4111-8111-111111111111",
      jobTitle: "Coach",
      email: "coach@example.com",
      fullName: "Coach User",
      isPlatformSuperAdmin: true,
    });
    expect(parsed.success).toBe(false);
  });
});
