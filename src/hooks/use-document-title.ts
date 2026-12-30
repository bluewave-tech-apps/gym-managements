import * as React from "react";
import { APP_NAME } from "@/config/app";
import { useI18n } from "@/lib/i18n";
import type { TranslationParams } from "@/lib/i18n/types";

/**
 * Synchronize `document.title` with the active EN/AR locale so browser tabs
 * reflect the selected language immediately upon navigation or locale switch.
 */
export function useDocumentTitle(
  keyOrTitle: string,
  paramsOrFallback?: TranslationParams | string,
  fallback?: string,
): void {
  const { t, locale } = useI18n();
  const resolved = t(keyOrTitle, paramsOrFallback, fallback);

  React.useEffect(() => {
    if (typeof document === "undefined") return;
    document.title = resolved ? `${resolved} · ${APP_NAME}` : APP_NAME;
  }, [resolved, locale]);
}
