export type AppLocale = "en" | "ar";

export const MESSAGES: Record<AppLocale, Record<string, string>> = {
  en: {
    "app.subtitle": "Gym operations",
    "nav.overview": "Overview",
    "nav.dashboard": "Dashboard",
    "common.refresh": "Refresh",
    "common.save": "Save changes",
    "common.saving": "Saving…",
    "common.cancel": "Cancel",
    "common.create": "Create",
    "common.approve": "Approve",
    "common.reject": "Reject",
    "common.revoke": "Revoke",
    "common.search": "Search…",
    "common.loading": "Loading…",
    "locale.switch": "العربية",
    "locale.aria": "Switch language to Arabic",
  },
  ar: {
    "app.subtitle": "إدارة الصالات الرياضية",
    "nav.overview": "نظرة عامة",
    "nav.dashboard": "لوحة التحكم",
    "common.refresh": "تحديث",
    "common.save": "حفظ التغييرات",
    "common.saving": "جارٍ الحفظ…",
    "common.cancel": "إلغاء",
    "common.create": "إنشاء",
    "common.approve": "موافقة",
    "common.reject": "رفض",
    "common.revoke": "إلغاء الصلاحية",
    "common.search": "بحث…",
    "common.loading": "جارٍ التحميل…",
    "locale.switch": "English",
    "locale.aria": "Switch language to English",
  },
};

export function getLocaleDir(locale: AppLocale): "ltr" | "rtl" {
  return locale === "ar" ? "rtl" : "ltr";
}

export function translate(locale: AppLocale, key: string, fallback?: string): string {
  return MESSAGES[locale][key] ?? MESSAGES.en[key] ?? fallback ?? key;
}
