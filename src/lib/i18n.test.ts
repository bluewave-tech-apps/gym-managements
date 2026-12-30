import { describe, expect, it } from "vitest";
import { getLocaleDir, MESSAGES, translate } from "@/lib/i18n-utils";

describe("i18n and RTL helpers", () => {
  it("resolves LTR for English and RTL for Arabic", () => {
    expect(getLocaleDir("en")).toBe("ltr");
    expect(getLocaleDir("ar")).toBe("rtl");
  });

  it("translates keys in EN and AR with safe fallback", () => {
    expect(translate("en", "nav.dashboard")).toBe("Dashboard");
    expect(translate("ar", "nav.dashboard")).toBe("لوحة التحكم");
    expect(translate("ar", "non.existent.key", "Fallback")).toBe("Fallback");
  });

  it("keeps EN and AR message dictionaries in parity", () => {
    const enKeys = Object.keys(MESSAGES.en);
    const missingInAr = enKeys.filter((key) => !MESSAGES.ar[key]?.trim());
    expect(missingInAr).toEqual([]);
  });
});
