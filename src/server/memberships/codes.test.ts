import { describe, expect, it } from "vitest";
import {
  generateQrCredential,
  generateReferenceCode,
  hashQrToken,
  isLikelyQrToken,
  normalizeNationalId,
  normalizePhone,
} from "./codes";

describe("membership codes & QR credentials", () => {
  it("generates opaque zero-PII QR credentials with deterministic SHA-256 hash", () => {
    const a = generateQrCredential();
    const b = generateQrCredential();
    expect(a.rawToken.startsWith("gml_")).toBe(true);
    expect(a.rawToken).not.toBe(b.rawToken);
    expect(a.tokenHash).toHaveLength(64);
    expect(a.tokenHash).toBe(hashQrToken(a.rawToken));
    expect(a.credentialPrefix).toBe(a.rawToken.slice(0, 10));
    expect(isLikelyQrToken(a.rawToken)).toBe(true);
    expect(isLikelyQrToken("not-a-valid-qr")).toBe(false);
  });

  it("generates formatted reference codes", () => {
    const code = generateReferenceCode("mem", new Date("2026-12-22T00:00:00Z"));
    expect(code).toMatch(/^MEM-202612-[0-9A-F]{8}$/);
  });

  it("normalizes phones and national IDs", () => {
    expect(normalizePhone(" +20 100-123-4567 ")).toBe("+201001234567");
    expect(normalizePhone("0100 123 4567")).toBe("01001234567");
    expect(normalizePhone("   ")).toBeNull();
    expect(normalizeNationalId(" 295-0101-1234567 ")).toBe("29501011234567");
    expect(normalizeNationalId("")).toBeNull();
  });
});
