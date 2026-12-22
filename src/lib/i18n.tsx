import * as React from "react";
import { getLocaleDir, translate, type AppLocale } from "@/lib/i18n-utils";

interface I18nContextValue {
  locale: AppLocale;
  dir: "ltr" | "rtl";
  setLocale: (next: AppLocale) => void;
  t: (key: string, fallback?: string) => string;
}

const I18nContext = React.createContext<I18nContextValue>({
  locale: "en",
  dir: "ltr",
  setLocale: () => {},
  t: (k, fb) => translate("en", k, fb),
});

const STORAGE_KEY = "gym_app_locale";

function readInitialLocale(): AppLocale {
  if (typeof window === "undefined") return "en";
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    return saved === "ar" ? "ar" : "en";
  } catch {
    return "en";
  }
}

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocaleState] = React.useState<AppLocale>(readInitialLocale);

  React.useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dir = getLocaleDir(locale);
  }, [locale]);

  const setLocale = React.useCallback((next: AppLocale) => {
    setLocaleState(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Ignore storage errors in private browsing
    }
  }, []);

  const value = React.useMemo<I18nContextValue>(
    () => ({
      locale,
      dir: getLocaleDir(locale),
      setLocale,
      t: (key, fallback) => translate(locale, key, fallback),
    }),
    [locale, setLocale],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useI18n(): I18nContextValue {
  return React.useContext(I18nContext);
}
