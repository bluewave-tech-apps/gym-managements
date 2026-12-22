// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  generateInvitationToken,
  hashCanonicalJson,
  hashInvitationToken,
  safeEqualHex,
  sanitizeReturnTo,
  validatePasswordStrength,
} from "@/server/lib/security";
import { redactSensitiveValue } from "@/server/lib/logger";

describe("security helpers", () => {
  it("generates high-entropy invitation tokens and deterministic SHA-256 hashes", () => {
    const t1 = generateInvitationToken();
    const t2 = generateInvitationToken();
    expect(t1).not.toBe(t2);
    expect(t1.length).toBeGreaterThanOrEqual(40);
    const h1 = hashInvitationToken(t1);
    expect(h1).toHaveLength(64);
    expect(safeEqualHex(h1, hashInvitationToken(t1))).toBe(true);
    expect(safeEqualHex(h1, hashInvitationToken(t2))).toBe(false);
  });

  it("hashes canonical JSON identically regardless of key order", () => {
    const a = { b: 2, a: { y: true, x: 1 } };
    const b = { a: { x: 1, y: true }, b: 2 };
    expect(hashCanonicalJson(a)).toBe(hashCanonicalJson(b));
  });

  it("prevents open redirects in sanitizeReturnTo", () => {
    expect(sanitizeReturnTo("/members?page=2")).toBe("/members?page=2");
    expect(sanitizeReturnTo("https://evil.example/phish")).toBe("/");
    expect(sanitizeReturnTo("//evil.example")).toBe("/");
    expect(sanitizeReturnTo("/\\evil")).toBe("/");
    expect(sanitizeReturnTo(undefined)).toBe("/");
  });

  it("validates password policy requirements", () => {
    expect(validatePasswordStrength("Str0ng!Pass")).toEqual([]);
    expect(validatePasswordStrength("short").length).toBeGreaterThan(0);
    expect(validatePasswordStrength("alllowercase123!").length).toBeGreaterThan(0);
  });

  it("redacts sensitive keys recursively in logs and audit payloads", () => {
    const redacted = redactSensitiveValue({
      email: "user@gym.com",
      password: "secret",
      nested: { accessToken: "tok", apiKey: "k", ok: true },
    });
    expect(redacted).toEqual({
      email: "user@gym.com",
      password: "[REDACTED]",
      nested: { accessToken: "[REDACTED]", apiKey: "[REDACTED]", ok: true },
    });
  });
});
