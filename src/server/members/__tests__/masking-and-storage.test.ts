// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  formatMemberAge,
  isMinorMember,
  maskEmail,
  maskNationalId,
  maskPhone,
} from "../masking";
import {
  buildMemberObjectPath,
  sanitizeOriginalFileName,
  validateMemberUpload,
} from "@/server/supabase/storage";

describe("Sensitive masking & age helpers", () => {
  it("masks phone, email, and national ID", () => {
    expect(maskPhone("+201001234567")).toBe("*********4567");
    expect(maskEmail("ahmed@example.com")).toBe("a***@example.com");
    expect(maskNationalId("29001011234567")).toBe("**********4567");
    expect(maskPhone(null)).toBeNull();
  });

  it("computes age and minor status accurately", () => {
    const ref = new Date("2026-12-23T00:00:00Z");
    expect(formatMemberAge("2010-12-24", ref)).toBe(15);
    expect(formatMemberAge("2000-01-01", ref)).toBe(26);
    expect(isMinorMember("2015-06-01", 18)).toBe(true);
    expect(isMinorMember("1995-06-01", 18)).toBe(false);
  });
});

describe("Private storage upload validation", () => {
  it("rejects executable and SVG files", () => {
    const dummy = new Uint8Array([0x25, 0x50, 0x44, 0x46]);
    expect(() =>
      validateMemberUpload("document", "evil.exe", "application/pdf", dummy),
    ).toThrow(/not allowed/i);
    expect(() =>
      validateMemberUpload("avatar", "xss.svg", "image/svg+xml", dummy),
    ).toThrow(/not allowed/i);
  });

  it("rejects mismatched magic bytes", () => {
    const fakePdf = new Uint8Array([0x00, 0x01, 0x02, 0x03]);
    expect(() =>
      validateMemberUpload("document", "fake.pdf", "application/pdf", fakePdf),
    ).toThrow(/signature/i);
  });

  it("accepts valid PDF header and sanitizes path", () => {
    const validPdf = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31]);
    const res = validateMemberUpload(
      "document",
      "../../agreement.pdf",
      "application/pdf",
      validPdf,
    );
    expect(res.safeFileName).toBe("agreement.pdf");
    expect(sanitizeOriginalFileName("C:\\temp\\id card.png")).toBe("id card.png");
    const objPath = buildMemberObjectPath("org-123", "mem-456", "pdf");
    expect(objPath.endsWith(".pdf")).toBe(true);
    expect(objPath).not.toContain("..");
  });
});
