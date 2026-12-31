import { describe, expect, it } from "vitest";
import { z } from "zod";
import { breadcrumbsFromPathname } from "@/components/layout/breadcrumbs-utils";
import { AppError } from "@/lib/errors";
import {
  formatLocaleCurrency,
  formatLocaleDate,
  formatLocaleNumber,
  formatLocaleTime,
  formatStatusLabel,
  getIntlLocale,
  getLocaleDir,
  getLocalizedErrorMessage,
  MESSAGES,
  normalizeLocale,
  resolveLocale,
  translate,
} from "@/lib/i18n-utils";
import { createLocalizedZodErrorMap, translateValidationError } from "@/lib/i18n/validation";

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

  it("redacts raw Prisma and filesystem error messages in both EN and AR", () => {
    const rawPrismaErr = new Error(
      'Invalid `tx.notifications.upsert()` invocation in E:\\web-projects\\web-mobile-work-apps\\gym-managements\\src\\server\\attendance\\attendance-engine.ts:128:26 Database error. Code: `23514`. Message: `new row for relation "notifications" violates check constraint "notif_status_chk"`',
    );
    expect(getLocalizedErrorMessage(rawPrismaErr, "en")).toBe(
      MESSAGES.en["error.code.INTERNAL_ERROR"],
    );
    expect(getLocalizedErrorMessage(rawPrismaErr, "ar")).toBe(
      MESSAGES.ar["error.code.INTERNAL_ERROR"],
    );
    expect(getLocalizedErrorMessage(new Error("Please try again shortly."), "en")).toBe(
      "Please try again shortly.",
    );
  });

  it("translates Zod validation issues and common schema strings in AR and EN", () => {
    const emailSchema = z.string().email();
    const parsed = emailSchema.safeParse("not-an-email");
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(translateValidationError(parsed.error, "ar")).toBe("يرجى إدخال بريد إلكتروني صحيح.");
      expect(translateValidationError(parsed.error, "en")).toContain("email");
    }
    expect(translateValidationError("First name is required", "ar")).toBe("الاسم الأول مطلوب.");
    expect(translateValidationError("Use YYYY-MM-DD format", "ar")).toBe(
      "يرجى إدخال تاريخ صحيح بصيغة YYYY-MM-DD.",
    );
    const arMap = createLocalizedZodErrorMap("ar");
    const minResult = z.string().min(5).safeParse("abc", { errorMap: arMap });
    expect(minResult.success).toBe(false);
    if (!minResult.success) {
      expect(minResult.error.issues[0]?.message).toBe("يجب ألا يقل عن 5 أحرف.");
    }
  });

  it("formats status labels with localized lookup and safe fallback", () => {
    expect(formatStatusLabel("pending_review", "en")).toBe("Pending Review");
    expect(formatStatusLabel(null, "ar")).toBe("—");
    expect(formatStatusLabel("active", "ar", "members.status")).toBeTruthy();
  });

  it("keeps interpolation placeholders in parity across EN and AR", () => {
    const tokenRe = /\{(\w+)\}/g;
    const mismatches: string[] = [];
    for (const key of Object.keys(MESSAGES.en) as Array<keyof typeof MESSAGES.en>) {
      const enTokens = [...MESSAGES.en[key].matchAll(tokenRe)].map((m) => m[1]).sort();
      const arTokens = [...MESSAGES.ar[key].matchAll(tokenRe)].map((m) => m[1]).sort();
      if (enTokens.join(",") !== arTokens.join(",")) {
        mismatches.push(`${key}: en=[${enTokens}] ar=[${arTokens}]`);
      }
    }
    expect(mismatches).toEqual([]);
  });
});
