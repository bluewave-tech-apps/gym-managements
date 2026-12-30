import { describe, expect, it } from "vitest";
import { breadcrumbsFromPathname } from "@/components/layout/breadcrumbs-utils";
import { AppError } from "@/lib/errors";
import {
  formatLocaleCurrency,
  formatLocaleDate,
  formatLocaleNumber,
  formatLocaleTime,
  getIntlLocale,
  getLocaleDir,
  getLocalizedErrorMessage,
  MESSAGES,
  normalizeLocale,
  resolveLocale,
  translate,
} from "@/lib/i18n-utils";

describe("i18n and RTL helpers", () => {
  it("resolves LTR for English and RTL for Arabic", () => {
    expect(getLocaleDir("en")).toBe("ltr");
    expect(getLocaleDir("ar")).toBe("rtl");
  });

  it("keeps EN and AR dictionaries in exact parity with non-empty values", () => {
    const enKeys = Object.keys(MESSAGES.en) as Array<keyof typeof MESSAGES.en>;
    const arKeys = Object.keys(MESSAGES.ar) as Array<keyof typeof MESSAGES.ar>;
    const missingInAr = enKeys.filter((key) => !MESSAGES.ar[key]?.trim());
    const extraInAr = arKeys.filter((key) => !(key in MESSAGES.en));
    expect(missingInAr).toEqual([]);
    expect(extraInAr).toEqual([]);
  });

  it("translates keys in EN and AR with safe fallback and interpolation", () => {
    expect(translate("en", "nav.dashboard")).toBe("Dashboard");
    expect(translate("ar", "nav.dashboard")).toBe("لوحة التحكم");
    expect(translate("ar", "non.existent.key", "Fallback")).toBe("Fallback");
    expect(translate("ar", "table.sortBy", { title: "الاسم" })).toBe("ترتيب حسب الاسم");
    expect(translate("en", "table.pageSummary", { page: 2, total: 5, count: 120 })).toBe(
      "Page 2 of 5 · 120 results",
    );
  });

  it("resolves locale precedence: cookie > userPref > orgDefault > en", () => {
    expect(normalizeLocale("ar-EG")).toBe("ar");
    expect(normalizeLocale("fr")).toBeNull();
    expect(resolveLocale({ cookie: "ar", userPref: "en", orgDefault: "en" })).toBe("ar");
    expect(resolveLocale({ cookie: null, userPref: "ar", orgDefault: "en" })).toBe("ar");
    expect(resolveLocale({ cookie: null, userPref: null, orgDefault: "ar" })).toBe("ar");
    expect(resolveLocale({})).toBe("en");
  });

  it("uses Western digits (0-9) for Arabic Intl formatting", () => {
    expect(getIntlLocale("ar")).toBe("ar-EG-u-nu-latn");
    expect(getIntlLocale("en")).toBe("en-US");
    expect(formatLocaleNumber(1234.5, "ar")).toMatch(/^[0-9,.\u200e\u200f\u066c\u066b]+$/);
    expect(formatLocaleNumber(1234, "ar")).toContain("1");
    expect(formatLocaleDate("2026-12-30", "ar")).toContain("2026");
    expect(formatLocaleTime("2026-12-30T14:30:00Z", "ar")).toMatch(/[0-9]/);
    expect(formatLocaleCurrency(250, "EGP", "ar")).toMatch(/[0-9]/);
  });

  it("translates breadcrumbs and leaves UUID segments untouched", () => {
    const uuid = "123e4567-e89b-12d3-a456-426614174000";
    const crumbs = breadcrumbsFromPathname(`/members/${uuid}/edit`, (k, fb) =>
      translate("ar", k, fb),
    );
    expect(crumbs.map((c) => c.label)).toEqual(["الرئيسية", "الأعضاء", uuid, "تعديل"]);
  });

  it("maps AppError codes to localized Arabic messages", () => {
    const err = AppError.forbidden("Forbidden");
    expect(getLocalizedErrorMessage(err, "ar")).toBe("ليس لديك صلاحية لتنفيذ هذا الإجراء.");
    expect(getLocalizedErrorMessage(err, "en")).toBe("Forbidden");
  });
});
