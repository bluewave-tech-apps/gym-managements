// @vitest-environment node
import { describe, expect, it } from "vitest";
import { findUnauthorizedDelegations } from "@/server/auth/context";

describe("anti-privilege-escalation delegation checks", () => {
  it("allows top-level owners and platform super admins to delegate any permission", () => {
    expect(
      findUnauthorizedDelegations(true, new Set(), ["roles.manage", "security.manage"]),
    ).toEqual([]);
  });

  it("blocks delegating permissions the actor does not hold", () => {
    const actorPerms = new Set(["members.view", "members.create"]);
    const denied = findUnauthorizedDelegations(false, actorPerms, [
      "members.view",
      "employees.terminate",
      "roles.manage",
    ]);
    expect(denied).toEqual(["employees.terminate", "roles.manage"]);
  });

  it("allows delegating strictly subset permissions", () => {
    const actorPerms = new Set(["members.view", "members.create", "members.update"]);
    expect(findUnauthorizedDelegations(false, actorPerms, ["members.view", "members.update"])).toEqual([]);
  });
});
