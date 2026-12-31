// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  generatePublicBranchCode,
  isValidPublicBranchCode,
} from "../branch-qr-service";

describe("branch-qr-service helpers", () => {
  it("generates unique unguessable br_* public codes matching DB constraint", () => {
    const codes = new Set<string>();
    for (let i = 0; i < 20; i++) {
      const code = generatePublicBranchCode();
      expect(code.startsWith("br_")).toBe(true);
      expect(isValidPublicBranchCode(code)).toBe(true);
      codes.add(code);
    }
    expect(codes.size).toBe(20);
  });

  it("rejects malformed or non-branch public codes", () => {
    expect(isValidPublicBranchCode("invalid")).toBe(false);
    expect(isValidPublicBranchCode("br_short")).toBe(false);
    expect(isValidPublicBranchCode("gml_abcdef1234567890")).toBe(false);
    expect(isValidPublicBranchCode("br_abc def 12345")).toBe(false);
  });
});
