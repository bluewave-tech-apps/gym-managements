// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { hasAnySchedulingPermission, SCHEDULING_PERM_GROUPS } from "../permissions";
import * as authMod from "@/server/auth/authorization";

describe("scheduling RBAC dual-alias deny precedence", () => {
  it("blocks access when explicit override_deny exists on legacy alias even if fine-grained is granted", async () => {
    const spy = vi.spyOn(authMod, "checkUserPermission").mockImplementation(async (_u, _o, code) => {
      if (code === "class_scheduling.cancel_session") {
        return { allowed: true, source: "role_org" } as never;
      }
      return { allowed: false, source: "override_deny" } as never;
    });

    const allowed = await hasAnySchedulingPermission(
      { userId: "u1", isPlatformAdmin: false } as never,
      "org-1",
      SCHEDULING_PERM_GROUPS.cancelSession,
      "br-1",
    );
    expect(allowed).toBe(false);
    spy.mockRestore();
  });

  it("allows access when platform admin bypasses", async () => {
    const allowed = await hasAnySchedulingPermission(
      { userId: "admin", isPlatformAdmin: true } as never,
      "org-1",
      SCHEDULING_PERM_GROUPS.manageSettings,
      null,
    );
    expect(allowed).toBe(true);
  });
});
