import { AppError } from "@/lib/errors";
import { accessMessages } from "@/lib/i18n/locales/access";
import { adminMessages } from "@/lib/i18n/locales/admin";
import { authMessages } from "@/lib/i18n/locales/auth";
import { commonMessages } from "@/lib/i18n/locales/common";
import { dashboardMessages } from "@/lib/i18n/locales/dashboard";
import { employeesMessages } from "@/lib/i18n/locales/employees";
import { errorMessages } from "@/lib/i18n/locales/errors";
import { financeMessages } from "@/lib/i18n/locales/finance";
import { membersMessages } from "@/lib/i18n/locales/members";
import { membersTourMessages } from "@/lib/i18n/locales/members-tour";
import { navMessages } from "@/lib/i18n/locales/nav";
import { operationsMessages } from "@/lib/i18n/locales/operations";
import { paymentsMessages } from "@/lib/i18n/locales/payments";
import { plansMessages } from "@/lib/i18n/locales/plans";
import { portalMessages } from "@/lib/i18n/locales/portal";
import { schedulingMessages } from "@/lib/i18n/locales/scheduling";
import { subscriptionsMessages } from "@/lib/i18n/locales/subscriptions";
import { trainingMessages } from "@/lib/i18n/locales/training";
import { validationMessages } from "@/lib/i18n/locales/validation";
import { workoutsMessages } from "@/lib/i18n/locales/workouts";
import type { AppLocale, LocaleDir, TranslationParams } from "@/lib/i18n/types";

export type { AppLocale, LocaleDir, TranslationParams } from "@/lib/i18n/types";

export const LOCALE_COOKIE = "gym_app_locale";
export const LOCALE_STORAGE_KEY = "gym_app_locale";
const LOCALE_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 365; // 1 year

const en = {
  ...commonMessages.en,
  ...navMessages.en,
  ...authMessages.en,
  ...dashboardMessages.en,
  ...employeesMessages.en,
  ...errorMessages.en,
  ...membersMessages.en,
  ...membersTourMessages.en,
  ...accessMessages.en,
  ...paymentsMessages.en,
  ...subscriptionsMessages.en,
  ...schedulingMessages.en,
  ...financeMessages.en,
  ...plansMessages.en,
  ...portalMessages.en,
  ...operationsMessages.en,
  ...adminMessages.en,
  ...trainingMessages.en,
  ...workoutsMessages.en,
  ...validationMessages.en,
};

const ar: Record<keyof typeof en, string> = {
  ...commonMessages.ar,
  ...navMessages.ar,
  ...authMessages.ar,
  ...dashboardMessages.ar,
  ...employeesMessages.ar,
  ...errorMessages.ar,
  ...membersMessages.ar,
  ...membersTourMessages.ar,
  ...accessMessages.ar,
  ...paymentsMessages.ar,
  ...subscriptionsMessages.ar,
  ...schedulingMessages.ar,
  ...financeMessages.ar,
  ...plansMessages.ar,
  ...portalMessages.ar,
  ...operationsMessages.ar,
  ...adminMessages.ar,
  ...trainingMessages.ar,
  ...workoutsMessages.ar,
  ...validationMessages.ar,
};

export type MessageKey = keyof typeof en;

export const MESSAGES: Record<AppLocale, Record<MessageKey, string>> = { en, ar };

/** Strictly coerce any unknown value to `"en" | "ar"`, or `null` if invalid. */
export function normalizeLocale(value: unknown): AppLocale | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim().toLowerCase();
  if (trimmed === "ar" || trimmed.startsWith("ar-")) return "ar";
  if (trimmed === "en" || trimmed.startsWith("en-")) return "en";
  return null;
}

/** Resolve active locale using precedence: cookie > user DB pref > org default > "en". */
export function resolveLocale(sources: {
  cookie?: unknown;
  userPref?: unknown;
  orgDefault?: unknown;
}): AppLocale {
  return (
    normalizeLocale(sources.cookie) ??
    normalizeLocale(sources.userPref) ??
    normalizeLocale(sources.orgDefault) ??
    "en"
  );
}

export function getLocaleDir(locale: AppLocale): LocaleDir {
  return locale === "ar" ? "rtl" : "ltr";
}

/**
 * BCP-47 Intl locale. Uses `-u-nu-latn` for Arabic so dates, times, IDs, and
 * monetary figures consistently render Western digits (0–9).
 */
export function getIntlLocale(locale: AppLocale): string {
  return locale === "ar" ? "ar-EG-u-nu-latn" : "en-US";
}

function interpolate(template: string, params?: TranslationParams): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, token: string) => {
    const value = params[token];
    return value === undefined ? match : String(value);
  });
}

/**
 * Translate a key in the active locale with optional `{param}` interpolation
 * and safe fallback. Backward compatible with `translate(locale, key, fallback)`.
 */
export function translate(
  locale: AppLocale,
  key: string,
  paramsOrFallback?: TranslationParams | string,
  fallback?: string,
): string {
  const params = typeof paramsOrFallback === "object" ? paramsOrFallback : undefined;
  const fb = typeof paramsOrFallback === "string" ? paramsOrFallback : fallback;
  const dict = MESSAGES[locale] as Record<string, string>;
  const enDict = MESSAGES.en as Record<string, string>;
  const template = dict[key] ?? enDict[key] ?? fb ?? key;
  return interpolate(template, params);
}

export function formatLocaleDate(
  value: string | Date | null | undefined,
  locale: AppLocale,
): string {
  if (!value) return "—";
  const d =
    typeof value === "string"
      ? new Date(value.length === 10 ? `${value}T00:00:00Z` : value)
      : value;
  if (Number.isNaN(d.getTime())) return String(value);
  return new Intl.DateTimeFormat(getIntlLocale(locale), {
    year: "numeric",
    month: "short",
    day: "numeric",
  }).format(d);
}

export function formatLocaleDateTime(
  value: string | Date | null | undefined,
  locale: AppLocale,
): string {
  if (!value) return "—";
  const d = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return String(value);
  return new Intl.DateTimeFormat(getIntlLocale(locale), {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}

export function formatLocaleTime(
  value: string | Date | null | undefined,
  locale: AppLocale,
): string {
  if (!value) return "—";
  const d = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return String(value);
  return new Intl.DateTimeFormat(getIntlLocale(locale), {
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}

export function formatLocaleNumber(
  value: number | string | null | undefined,
  locale: AppLocale,
  options?: Intl.NumberFormatOptions,
): string {
  if (value === null || value === undefined || value === "") return "—";
  const num = typeof value === "string" ? Number(value) : value;
  if (!Number.isFinite(num)) return String(value);
  return new Intl.NumberFormat(getIntlLocale(locale), options).format(num);
}

export function formatLocaleCurrency(
  value: number | string | null | undefined,
  currency: string,
  locale: AppLocale,
): string {
  if (value === null || value === undefined || value === "") return "—";
  const num = typeof value === "string" ? Number(value) : value;
  if (!Number.isFinite(num)) return String(value);
  try {
    return new Intl.NumberFormat(getIntlLocale(locale), {
      style: "currency",
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(num);
  } catch {
    return `${formatLocaleNumber(num, locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`;
  }
}

/** Return localized text for standard `AppError.code` values, falling back to safe message. */
const INTERNAL_ERROR_MESSAGE_PATTERNS: readonly RegExp[] = [
  /Invalid\s+`[^`]+`\s+invocation/i,
  /violates\s+(?:check|foreign key|unique|not-null)\s+constraint/i,
  /Database error\.\s*Code:/i,
  /\bPrismaClient\w*Error\b/i,
  /\b(?:tx|prisma)\.[a-z0-9_]+\.(?:create|createMany|update|updateMany|upsert|delete|deleteMany|find\w*|count|aggregate)\b/i,
  /[A-Za-z]:\\(?:[^\\\s]+\\)+[^\\\s]+/,
  /\bat\s+\S+\s+\((?:\/|[A-Za-z]:\\)/,
  /\/(?:src|server|app|node_modules)\/\S+\.(?:ts|tsx|js|mjs|cjs)\b/i,
];

function looksLikeInternalErrorMessage(message: string): boolean {
  return INTERNAL_ERROR_MESSAGE_PATTERNS.some((pattern) => pattern.test(message));
}

export function getLocalizedErrorMessage(error: unknown, locale: AppLocale): string {
  if (error instanceof AppError) {
    const codeKey = `error.code.${error.code}`;
    const dict = MESSAGES[locale] as Record<string, string>;
    if (locale === "ar" && dict[codeKey]) {
      return dict[codeKey];
    }
    return error.message || dict[codeKey] || translate(locale, "error.title");
  }
  if (error && typeof error === "object" && "code" in error) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === "string") {
      const codeKey = `error.code.${code}`;
      const dict = MESSAGES[locale] as Record<string, string>;
      if (locale === "ar" && dict[codeKey]) {
        return dict[codeKey];
      }
    }
  }
  if (error instanceof Error && error.message.trim()) {
    if (looksLikeInternalErrorMessage(error.message)) {
      return translate(locale, "error.code.INTERNAL_ERROR");
    }
    return error.message;
  }
  return translate(locale, "error.code.INTERNAL_ERROR");
}

/** Return localized text for a snake_case/UPPER_CASE status code with safe humanized fallback. */
export function formatStatusLabel(
  status: string | null | undefined,
  locale: AppLocale,
  keyPrefix = "status",
): string {
  if (!status) return "—";
  const normalized = status.trim().toLowerCase();
  const dict = MESSAGES[locale] as Record<string, string>;
  const enDict = MESSAGES.en as Record<string, string>;
  const candidates = [
    `${keyPrefix}.${normalized}`,
    `${keyPrefix}.${status}`,
    `common.status.${normalized}`,
    `status.${normalized}`,
  ];
  for (const key of candidates) {
    if (dict[key]) return dict[key];
    if (locale === "en" && enDict[key]) return enDict[key];
  }
  return normalized
    .split(/[_-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

/** Client-side helper to write the non-HttpOnly locale cookie immediately. */
export function writeLocaleCookie(locale: AppLocale): void {
  if (typeof document === "undefined") return;
  const secure = typeof window !== "undefined" && window.location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${LOCALE_COOKIE}=${locale}; Path=/; Max-Age=${LOCALE_COOKIE_MAX_AGE_SECONDS}; SameSite=Lax${secure}`;
}

/** Client-side fallback reader (cookie -> localStorage -> "en") for error boundaries. */
export function readClientLocaleFallback(): AppLocale {
  if (typeof document === "undefined") return "en";
  try {
    const match = document.cookie.match(new RegExp(`(?:^|;\\s*)${LOCALE_COOKIE}=([^;]+)`));
    const fromCookie = normalizeLocale(match?.[1]);
    if (fromCookie) return fromCookie;
  } catch {
    // Ignore cookie read failures
  }
  try {
    const saved = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    return normalizeLocale(saved) ?? "en";
  } catch {
    return "en";
  }
}
