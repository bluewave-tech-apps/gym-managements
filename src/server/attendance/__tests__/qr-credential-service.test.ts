// @vitest-environment node
import { beforeAll, describe, expect, it } from "vitest";
import {
  isDynamicQrToken,
  signDynamicQrToken,
  verifyDynamicQrToken,
} from "@/server/attendance/qr-credential-service";
import { generateQrCredential, hashQrToken, isLikelyQrToken } from "@/server/memberships/codes";

beforeAll(() => {
  process.env.DATABASE_URL ??= "postgresql://test:test@127.0.0.1:5432/test";
  process.env.SUPABASE_SECRET_KEY ??= "unit-test-placeholder-service-key";
  process.env.QR_SIGNING_SECRET ??= "unit-test-qr-signing-secret-must-be-32-chars-min";
});

describe("QR credential cryptography & zero-PII guarantees", () => {
  it("signs and verifies valid dynamic HMAC QR tokens containing zero PII", () => {
    const now = new Date("2026-12-23T12:00:00.000Z");
    const signed = signDynamicQrToken({
      credentialId: "00000000-0000-0000-0000-000000000001",
      memberId: "00000000-0000-0000-0000-000000000002",
      organizationId: "00000000-0000-0000-0000-000000000003",
      tokenVersion: 1,
      ttlSeconds: 60,
      now,
    });

    expect(isDynamicQrToken(signed.rawToken)).toBe(true);
    const decoded = JSON.parse(
      Buffer.from(signed.rawToken.split(".")[1]!, "base64url").toString("utf8"),
    ) as Record<string, unknown>;
    expect(Object.keys(decoded).sort()).toEqual(["cid", "exp", "iat", "jti", "mid", "oid", "tv", "v"]);

    const verified = verifyDynamicQrToken(signed.rawToken, new Date("2026-12-23T12:00:30.000Z"));
    expect(verified.valid).toBe(true);
    expect(verified.payload?.jti).toBe(signed.payload.jti);
  });

  it("rejects tampered dynamic signatures and expired tokens", () => {
    const now = new Date("2026-12-23T12:00:00.000Z");
    const signed = signDynamicQrToken({
      credentialId: "00000000-0000-0000-0000-000000000001",
      memberId: "00000000-0000-0000-0000-000000000002",
      organizationId: "00000000-0000-0000-0000-000000000003",
      tokenVersion: 1,
      ttlSeconds: 60,
      now,
    });

    const tampered = `${signed.rawToken.slice(0, -2)}AA`;
    expect(verifyDynamicQrToken(tampered, now).valid).toBe(false);
    expect(verifyDynamicQrToken(tampered, now).reason).toBe("bad_signature");

    const expired = verifyDynamicQrToken(signed.rawToken, new Date("2026-12-23T12:02:00.000Z"));
    expect(expired.valid).toBe(false);
    expect(expired.reason).toBe("expired");
  });

  it("generates unique high-entropy static QR tokens stored only as SHA-256 hash", () => {
    const a = generateQrCredential();
    const b = generateQrCredential();
    expect(a.rawToken).not.toBe(b.rawToken);
    expect(isLikelyQrToken(a.rawToken)).toBe(true);
    expect(a.tokenHash).toHaveLength(64);
    expect(hashQrToken(a.rawToken)).toBe(a.tokenHash);
  });
});
