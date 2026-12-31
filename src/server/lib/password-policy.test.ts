import { describe, expect, it } from "vitest";
import {
  DEFAULT_PASSWORD_POLICY,
  generateTemporaryPassword,
  validatePasswordAgainstPolicy,
} from "@/server/lib/password-policy";

describe("password-policy", () => {
  it("generates CSPRNG temporary passwords meeting default complexity & min length", () => {
    const samples = new Set<string>();
    for (let i = 0; i < 20; i++) {
      const pw = generateTemporaryPassword(DEFAULT_PASSWORD_POLICY);
      expect(pw.length).toBeGreaterThanOrEqual(14);
      expect(validatePasswordAgainstPolicy(pw, DEFAULT_PASSWORD_POLICY).valid).toBe(true);
      samples.add(pw);
    }
    expect(samples.size).toBe(20);
  });

  it("honors higher org password minimum lengths", () => {
    const pw = generateTemporaryPassword({ minLength: 20, requireComplexity: true });
    expect(pw.length).toBe(20);
    expect(validatePasswordAgainstPolicy(pw, { minLength: 20, requireComplexity: true }).valid).toBe(
      true,
    );
  });

  it("rejects passwords violating length or complexity rules", () => {
    expect(validatePasswordAgainstPolicy("short", DEFAULT_PASSWORD_POLICY).valid).toBe(false);
    expect(validatePasswordAgainstPolicy("alllowercase123!", DEFAULT_PASSWORD_POLICY).valid).toBe(
      false,
    );
    expect(validatePasswordAgainstPolicy("NoSymbolsHere123", DEFAULT_PASSWORD_POLICY).valid).toBe(
      false,
    );
    expect(validatePasswordAgainstPolicy("NoDigitsHere!!!!", DEFAULT_PASSWORD_POLICY).valid).toBe(
      false,
    );
  });

  it("allows simple passwords when complexity is disabled", () => {
    expect(
      validatePasswordAgainstPolicy("onlylowercase", { minLength: 10, requireComplexity: false })
        .valid,
    ).toBe(true);
  });
});
