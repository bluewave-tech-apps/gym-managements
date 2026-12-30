/**
 * Re-export barrel preserving legacy `@/lib/i18n-utils` imports.
 * New code can import directly from `@/lib/i18n` or `@/lib/i18n/index`.
 */
export {
  formatLocaleCurrency,
  formatLocaleDate,
  formatLocaleDateTime,
  formatLocaleNumber,
  formatLocaleTime,
  formatStatusLabel,
  getIntlLocale,
  getLocaleDir,
  getLocalizedErrorMessage,
  LOCALE_COOKIE,
  LOCALE_STORAGE_KEY,
  MESSAGES,
  normalizeLocale,
  readClientLocaleFallback,
  resolveLocale,
  translate,
  writeLocaleCookie,
  type AppLocale,
  type LocaleDir,
  type MessageKey,
  type TranslationParams,
} from "@/lib/i18n/index";
