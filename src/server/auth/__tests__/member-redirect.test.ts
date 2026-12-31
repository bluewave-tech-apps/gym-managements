// @vitest-environment node
import { describe, expect, it } from "vitest";
import { resolveDefaultLandingRoute } from "../../functions/auth";

describe("resolveDefaultLandingRoute", () => {
  it("redirects member-only accounts to /portal", () => {
    expect(
      resolveDefaultLandingRoute({
        isPlatformAdmin: false,
        memberships: [{ membership_type: "member" }],
        roleCodes: ["member"],
      }),
    ).toBe("/portal");
  });

  it("keeps staff, dual-role, and platform admins on /", () => {
    expect(
      resolveDefaultLandingRoute({
        isPlatformAdmin: true,
        memberships: [{ membership_type: "member" }],
        roleCodes: ["member"],
      }),
    ).toBe("/");

    expect(
      resolveDefaultLandingRoute({
        isPlatformAdmin: false,
        memberships: [{ membership_type: "employee" }],
        roleCodes: ["receptionist"],
      }),
    ).toBe("/");

    expect(
      resolveDefaultLandingRoute({
        isPlatformAdmin: false,
        memberships: [{ membership_type: "both" }],
        roleCodes: ["member", "trainer"],
      }),
    ).toBe("/");

    expect(
      resolveDefaultLandingRoute({
        isPlatformAdmin: false,
        memberships: [{ membership_type: "member" }],
        roleCodes: ["member", "branch_manager"],
      }),
    ).toBe("/");
  });
});
