import * as React from "react";
import { QueryClientContext } from "@tanstack/react-query";
import {
  getLocaleDir,
  LOCALE_STORAGE_KEY,
  translate,
  writeLocaleCookie,
  type AppLocale,
  type LocaleDir,
  type TranslationParams,
} from "@/lib/i18n/index";

export interface I18nContextValue {
  locale: AppLocale;
  dir: LocaleDir;
  setLocale: (next: AppLocale) => void;
  t: (
    key: string,
    paramsOrFallback?: TranslationParams | string,
    fallback?: string,
  ) => string;
}

const I18nContext = React.createContext<I18nContextValue>({
  locale: "en",
  dir: "ltr",
  setLocale: () => {},
  t: (key, paramsOrFallback, fallback) =>
    translate("en", key, paramsOrFallback, fallback),
});

export function I18nProvider({
  initialLocale = "en",
  onLocaleChange,
  children,
}: {
  initialLocale?: AppLocale;
  /** Optional server-persistence callback invoked when the user switches locale. */
  onLocaleChange?: (next: AppLocale) => void;
  children: React.ReactNode;
}) {
  const [locale, setLocaleState] = React.useState<AppLocale>(initialLocale);
  const queryClient = React.useContext(QueryClientContext);

  // Keep client state aligned if SSR/loader initialLocale changes (e.g., after login).
  React.useEffect(() => {
    setLocaleState(initialLocale);
  }, [initialLocale]);

  React.useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dir = getLocaleDir(locale);
  }, [locale]);

  const setLocale = React.useCallback(
    (next: AppLocale) => {
      setLocaleState(next);
      document.documentElement.lang = next;
      document.documentElement.dir = getLocaleDir(next);
      writeLocaleCookie(next);
      try {
        window.localStorage.setItem(LOCALE_STORAGE_KEY, next);
      } catch {
        // Ignore storage errors in private browsing
      }
      // Optimistically update cached session locale if rendered inside QueryClientProvider.
      if (queryClient) {
        queryClient.setQueryData(
          ["session"],
          (prev: Record<string, unknown> | null | undefined) =>
            prev ? { ...prev, preferredLocale: next } : prev,
        );
      }
      onLocaleChange?.(next);
    },
    [onLocaleChange, queryClient],
  );

  const value = React.useMemo<I18nContextValue>(
    () => ({
      locale,
      dir: getLocaleDir(locale),
      setLocale,
      t: (key, paramsOrFallback, fallback) =>
        translate(locale, key, paramsOrFallback, fallback),
    }),
    [locale, setLocale],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useI18n(): I18nContextValue {
  return React.useContext(I18nContext);
}
