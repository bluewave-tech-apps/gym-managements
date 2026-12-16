import { describe, expect, it } from "vitest";
import {
  canAccessBranch,
  canAccessSelf,
  hasPermission,
  permissionsForRoles,
} from "@/server/auth/permissions";
import type { SessionUser } from "@/types/auth";

function user(partial: Partial<SessionUser>): SessionUser {
  return {
    id: "u1",
    email: "u@gym.local",
    fullName: "Test User",
    roles: [],
    permissions: [],
    overrides: [],
    scope: { kind: "company" },
    branchId: null,
    ...partial,
  };
}

describe("hasPermission", () => {
  it("grants via role-derived permissions", () => {
    const receptionist = user({ permissions: permissionsForRoles(["receptionist"]) });
    expect(hasPermission(receptionist, "members.read")).toBe(true);
    expect(hasPermission(receptionist, "payments.refund")).toBe(false);
  });

  it("explicit deny beats role grant", () => {
    const member = user({
      permissions: permissionsForRoles(["branch_manager"]),
      overrides: [{ permission: "members.delete", effect: "grant" }],
    });
    expect(hasPermission(member, "members.read")).toBe(true);

    const denied = user({
      ...member,
      overrides: [{ permission: "members.read", effect: "deny" }],
    });
    expect(hasPermission(denied, "members.read")).toBe(false);
  });

  it("explicit grant beats missing role permission, wildcard grants all", () => {
    const granted = user({
      permissions: [],
      overrides: [{ permission: "reports.export", effect: "grant" }],
    });
    expect(hasPermission(granted, "reports.export")).toBe(true);

    const superAdmin = user({ permissions: permissionsForRoles(["super_admin"]) });
    expect(hasPermission(superAdmin, "anything.at.all")).toBe(true);
  });

  it("deny beats wildcard", () => {
    const locked = user({
      permissions: ["*"],
      overrides: [{ permission: "payments.refund", effect: "deny" }],
    });
    expect(hasPermission(locked, "payments.refund")).toBe(false);
    expect(hasPermission(locked, "members.read")).toBe(true);
  });
});

describe("data scopes", () => {
  it("company scope sees every branch", () => {
    expect(canAccessBranch({ kind: "company" }, "northgate")).toBe(true);
  });

  it("branch scope is confined to its branch", () => {
    expect(canAccessBranch({ kind: "branch", branchId: "downtown" }, "downtown")).toBe(true);
    expect(canAccessBranch({ kind: "branch", branchId: "downtown" }, "northgate")).toBe(false);
  });

  it("self scope only accesses its own record", () => {
    expect(canAccessSelf({ kind: "self", employeeId: "e1" }, "e1")).toBe(true);
    expect(canAccessSelf({ kind: "self", employeeId: "e1" }, "e2")).toBe(false);
    expect(canAccessBranch({ kind: "self", employeeId: "e1" }, "downtown")).toBe(false);
  });
});
