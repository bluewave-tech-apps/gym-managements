import { describe, expect, it } from "vitest";
import {
  DENIAL_REASON_CATALOG,
  getDenialReason,
  getLocalizedDenialMessage,
} from "@/features/attendance/denial-reasons";

describe("bilingual denial reason catalog", () => {
  it("provides EN and AR messages plus valid HTTP status for every reason", () => {
    const entries = Object.values(DENIAL_REASON_CATALOG);
    expect(entries.length).toBeGreaterThanOrEqual(20);
    for (const entry of entries) {
      expect(entry.messageEn.trim().length).toBeGreaterThan(5);
      expect(entry.messageAr.trim().length).toBeGreaterThan(5);
      expect([403, 404, 409]).toContain(entry.httpStatus);
      expect(getDenialReason(entry.legacyCode).code).toBe(entry.code);
    }
  });

  it("returns Arabic and English localized text cleanly", () => {
    expect(getLocalizedDenialMessage("FROZEN_SUBSCRIPTION", "en")).toContain("frozen");
    expect(getLocalizedDenialMessage("FROZEN_SUBSCRIPTION", "ar")).toContain("مجمد");
    expect(getLocalizedDenialMessage("invalid_credential", "ar")).toContain("غير صالح");
  });
});
