// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/server/env", () => ({
  getServerEnv: () => ({
    NODE_ENV: "test",
    DATABASE_URL: "postgresql://test",
    AUTH_SECRET: "test-auth-secret-minimum-32-characters-long",
    QR_SIGNING_SECRET: "test-qr-signing-secret-minimum-32-characters",
    QR_SIGNING_KEY_VERSION: 1,
    LOG_LEVEL: "error",
  }),
}));

import {
  signSelfCheckinChallenge,
  verifySelfCheckinChallenge,
} from "../self-checkin-service";

describe("self-checkin-service challenge signing", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("signs and verifies a valid single-use challenge token", () => {
    const now = new Date("2026-12-31T10:00:00Z");
    const signed = signSelfCheckinChallenge({
      organizationId: "11111111-1111-1111-1111-111111111111",
      branchId: "22222222-2222-2222-2222-222222222222",
      memberId: "33333333-3333-3333-3333-333333333333",
      branchQrCodeId: "44444444-4444-4444-4444-444444444444",
      mode: "balanced",
      ttlSeconds: 120,
      now,
    });

    expect(signed.token.startsWith("sc_v1.")).toBe(true);
    expect(signed.jtiHash).toHaveLength(64);

    const verified = verifySelfCheckinChallenge(signed.token, new Date("2026-12-31T10:01:00Z"));
    expect(verified.valid).toBe(true);
    if (verified.valid) {
      expect(verified.payload.mode).toBe("balanced");
      expect(verified.jtiHash).toBe(signed.jtiHash);
    }
  });

  it("rejects expired challenge tokens", () => {
    const now = new Date("2026-12-31T10:00:00Z");
    const signed = signSelfCheckinChallenge({
      organizationId: "11111111-1111-1111-1111-111111111111",
      branchId: "22222222-2222-2222-2222-222222222222",
      memberId: "33333333-3333-3333-3333-333333333333",
      branchQrCodeId: "44444444-4444-4444-4444-444444444444",
      mode: "strict",
      ttlSeconds: 60,
      now,
    });

    const verified = verifySelfCheckinChallenge(signed.token, new Date("2026-12-31T10:05:00Z"));
    expect(verified.valid).toBe(false);
    if (!verified.valid) {
      expect(verified.code).toBe("CHALLENGE_EXPIRED");
    }
  });

  it("rejects tampered signatures and malformed tokens", () => {
    const signed = signSelfCheckinChallenge({
      organizationId: "11111111-1111-1111-1111-111111111111",
      branchId: "22222222-2222-2222-2222-222222222222",
      memberId: "33333333-3333-3333-3333-333333333333",
      branchQrCodeId: "44444444-4444-4444-4444-444444444444",
      mode: "balanced",
      ttlSeconds: 120,
    });

    const tampered = signed.token.slice(0, -2) + (signed.token.endsWith("AA") ? "BB" : "AA");
    expect(verifySelfCheckinChallenge(tampered)).toEqual({
      valid: false,
      code: "CHALLENGE_INVALID",
    });
    expect(verifySelfCheckinChallenge("not-a-challenge")).toEqual({
      valid: false,
      code: "CHALLENGE_INVALID",
    });
  });
});
