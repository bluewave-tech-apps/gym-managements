import { describe, expect, it } from "vitest";
import {
  assertValidStatusTransition,
  getAllowedTransitions,
  getTransitionRule,
} from "../status";

describe("Member status transition state machine", () => {
  it("allows valid transitions with required reason", () => {
    const rule = assertValidStatusTransition("active", "suspended", "Violation of gym rules");
    expect(rule.permission).toBe("members.suspend");
    expect(rule.requiresReason).toBe(true);
  });

  it("rejects suspension without reason", () => {
    expect(() => assertValidStatusTransition("active", "suspended", "")).toThrow(/reason/i);
    expect(() => assertValidStatusTransition("active", "suspended", "no")).toThrow(/reason/i);
  });

  it("rejects archive without reason", () => {
    expect(() => assertValidStatusTransition("active", "archived", null)).toThrow(/reason/i);
  });

  it("allows archived -> active only with reason (restore)", () => {
    expect(() => assertValidStatusTransition("archived", "active", "")).toThrow(/reason/i);
    const rule = assertValidStatusTransition("archived", "active", "Returned after 1 year");
    expect(rule.permission).toBe("members.archive");
  });

  it("blocks invalid direct transitions from archived", () => {
    expect(getTransitionRule("archived", "suspended")).toBeNull();
    expect(() =>
      assertValidStatusTransition("archived", "suspended", "Invalid jump"),
    ).toThrow(/cannot transition/i);
  });

  it("rejects transitioning to the same status", () => {
    expect(() => assertValidStatusTransition("active", "active", "noop")).toThrow(/already in/i);
  });

  it("lists expected transitions from pending", () => {
    const targets = getAllowedTransitions("pending").map((t) => t.to);
    expect(targets).toEqual(["active", "inactive", "archived"]);
  });
});
