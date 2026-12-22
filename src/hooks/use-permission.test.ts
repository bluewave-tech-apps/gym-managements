import { describe, expect, it } from "vitest";
import {
  evaluateAllPermissions,
  evaluateAnyPermission,
  evaluatePermission,
  evaluateScreenAccess,
} from "@/lib/permissions";

describe("client permission helpers", () => {
  const ctx = {
    isPlatformAdmin: false,
    permissions: ["members.view", "members.create", "attendance.view"],
    screens: [{ code: "SCR-MEM-01" }],
  };

  it("denies everything when authorization context is missing", () => {
    expect(evaluatePermission(null, "members.view")).toBe(false);
    expect(evaluateAnyPermission(undefined, ["members.view"])).toBe(false);
    expect(evaluateAllPermissions(null, ["members.view"])).toBe(false);
    expect(evaluateScreenAccess(null, "SCR-MEM-01")).toBe(false);
  });

  it("evaluates exact, any, all, and screen permissions", () => {
    expect(evaluatePermission(ctx, "members.view")).toBe(true);
    expect(evaluatePermission(ctx, "payments.view")).toBe(false);
    expect(evaluateAnyPermission(ctx, ["payments.view", "attendance.view"])).toBe(true);
    expect(evaluateAnyPermission(ctx, ["payments.view", "payments.refund"])).toBe(false);
    expect(evaluateAllPermissions(ctx, ["members.view", "members.create"])).toBe(true);
    expect(evaluateAllPermissions(ctx, ["members.view", "members.block"])).toBe(false);
    expect(evaluateScreenAccess(ctx, "SCR-MEM-01")).toBe(true);
    expect(evaluateScreenAccess(ctx, "SCR-PAY-01")).toBe(false);
  });

  it("grants access when platform admin flag is set", () => {
    const adminCtx = { isPlatformAdmin: true, permissions: [], screens: [] };
    expect(evaluatePermission(adminCtx, "anything.at.all")).toBe(true);
    expect(evaluateScreenAccess(adminCtx, "SCR-PAY-01")).toBe(true);
  });

  it("reflects explicit deny overrides removed from effective permissions list", () => {
    const deniedCtx = { ...ctx, permissions: ["members.view"] };
    expect(evaluatePermission(deniedCtx, "members.create")).toBe(false);
  });
});
