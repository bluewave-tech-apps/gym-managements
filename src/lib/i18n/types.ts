export type AppLocale = "en" | "ar";

export type LocaleDir = "ltr" | "rtl";

export type TranslationParams = Record<string, string | number>;

export type LocaleDictionary = Record<string, string>;

export interface BilingualNamespace<T extends LocaleDictionary> {
  en: T;
  ar: Record<keyof T, string>;
}
