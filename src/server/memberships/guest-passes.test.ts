import { describe, expect, it } from "vitest";
import {
  evaluateGuestPassRedemption,
  generateGuestPassToken,
  hashGuestPassToken,
  isLikelyGuestPassToken,
} from "./guest-passes";

describe("guest passes domain engine", () => {
  it("generates CSPRNG tokens with deterministic SHA-256 hash", () => {
    const t = generateGuestPassToken();
    expect(isLikelyGuestPassToken(t.rawToken)).toBe(true);
    expect(t.tokenHash).toBe(hashGuestPassToken(t.rawToken));
    expect(t.tokenHash).toHaveLength(64);
    expect(t.passCodePrefix).toBe(t.rawToken.slice(0, 10));
    expect(isLikelyGuestPassToken("invalid")).toBe(false);
  });

  it("rejects replay, expiry, revocation, frozen subscription, and denied branch", () => {
    const base = {
      passStatus: "issued",
      validFrom: "2027-01-10",
      validUntilExclusive: "2027-01-12",
      branchToday: "2027-01-10",
      subscriptionStatus: "active",
      branchAccessAllowed: true,
    };
    expect(evaluateGuestPassRedemption(base).allowed).toBe(true);
    expect(evaluateGuestPassRedemption({ ...base, passStatus: "used" }).code).toBe("guest_pass_already_used");
    expect(evaluateGuestPassRedemption({ ...base, passStatus: "revoked" }).code).toBe("guest_pass_revoked");
    expect(evaluateGuestPassRedemption({ ...base, branchToday: "2027-01-12" }).code).toBe("guest_pass_expired");
    expect(evaluateGuestPassRedemption({ ...base, branchToday: "2027-01-09" }).code).toBe("guest_pass_not_yet_valid");
    expect(evaluateGuestPassRedemption({ ...base, subscriptionStatus: "frozen" }).code).toBe("subscription_not_active");
    expect(evaluateGuestPassRedemption({ ...base, branchAccessAllowed: false }).code).toBe("branch_not_allowed");
  });
});
