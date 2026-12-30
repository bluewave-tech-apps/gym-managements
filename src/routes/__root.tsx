/// <reference types="vite/client" />
import * as React from "react";
import type { QueryClient } from "@tanstack/react-query";
import {
  HeadContent,
  Outlet,
  Scripts,
  createRootRouteWithContext,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { Toaster } from "sonner";
import { APP_NAME } from "@/config/app";
import { I18nProvider, useI18n } from "@/lib/i18n";
import {
  LOCALE_COOKIE,
  LOCALE_STORAGE_KEY,
  readClientLocaleFallback,
  type AppLocale,
} from "@/lib/i18n/index";
import { ThemeProvider } from "@/components/providers/theme-provider";
import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import { registerServiceWorker } from "@/lib/pwa/register-sw";
import { syncEngine } from "@/lib/offline/sync-engine";
import { getInitialLocaleFn, updateMyLocaleFn } from "@/server/functions/preferences";
import appCss from "@/styles/globals.css?url";

interface RouterContext {
  queryClient: QueryClient;
}

// Devtools are lazy-loaded and gated on DEV so production bundles never
// download devtools code (they remain devDependencies for local DX).
const RouterDevtools = import.meta.env.DEV
  ? React.lazy(() =>
      import("@tanstack/react-router-devtools").then((m) => ({
        default: m.TanStackRouterDevtools,
      })),
    )
  : null;
const QueryDevtools = import.meta.env.DEV
  ? React.lazy(() =>
      import("@tanstack/react-query-devtools").then((m) => ({
        default: m.ReactQueryDevtools,
      })),
    )
  : null;

export const Route = createRootRouteWithContext<RouterContext>()({
  loader: async (): Promise<{ locale: AppLocale }> => {
    try {
      const locale = await getInitialLocaleFn();
      return { locale };
    } catch {
      return { locale: readClientLocaleFallback() };
    }
  },
  head: ({ loaderData }) => {
    const isAr = loaderData?.locale === "ar";
    return {
      meta: [
        { charSet: "utf-8" },
        { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
        { title: isAr ? `${APP_NAME} — إدارة النادي` : `${APP_NAME} — Gym Management` },
        {
          name: "description",
          content: isAr
            ? "نظام إدارة الأندية الرياضية متعددة الفروع لعمليات الموظفين."
            : "Multi-branch gym management for staff operations.",
        },
        { name: "theme-color", content: "#0f172a" },
        { name: "mobile-web-app-capable", content: "yes" },
        { name: "apple-mobile-web-app-capable", content: "yes" },
        { name: "apple-mobile-web-app-status-bar-style", content: "black-translucent" },
        { name: "apple-mobile-web-app-title", content: "GymOps" },
      ],
      links: [
        { rel: "stylesheet", href: appCss },
        { rel: "manifest", href: "/manifest.webmanifest" },
        { rel: "apple-touch-icon", href: "/icons/apple-touch-icon.png" },
      ],
    };
  },
  shellComponent: RootDocument,
  component: RootComponent,
  errorComponent: RootErrorComponent,
  notFoundComponent: RootNotFoundComponent,
});

/**
 * Tiny synchronous pre-paint script that sets `<html lang dir>` from cookie or
 * localStorage before React hydrates (same pattern as `next-themes`), avoiding
 * any flash of LTR without calling router hooks inside `shellComponent`.
 */
const LOCALE_INIT_SCRIPT = `(function(){try{var c=document.cookie.match(/(?:^|;\\s*)${LOCALE_COOKIE}=([^;]+)/);var v=c?decodeURIComponent(c[1]):localStorage.getItem('${LOCALE_STORAGE_KEY}');if(v==='ar'){document.documentElement.lang='ar';document.documentElement.dir='rtl';}else if(v==='en'){document.documentElement.lang='en';document.documentElement.dir='ltr';}}catch(e){}})();`;

/**
 * HTML document shell (server + client).
 * NOTE: `shellComponent` may render outside the router match context (e.g.
 * during error/boundary recovery), so it must NOT call `useLoaderData()` or
 * `useMatch()`. Locale is synced before first paint via `LOCALE_INIT_SCRIPT`
 * and kept authoritative inside `RootComponent` via `I18nProvider`.
 */
function RootDocument({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" dir="ltr" suppressHydrationWarning>
      <head>
        <HeadContent />
        <script dangerouslySetInnerHTML={{ __html: LOCALE_INIT_SCRIPT }} />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function LocalizedToaster() {
  const { dir } = useI18n();
  return <Toaster richColors dir={dir} position={dir === "rtl" ? "top-left" : "top-right"} />;
}

/** App providers + router outlet. */
function RootComponent() {
  const loaderData = Route.useLoaderData();
  const initialLocale: AppLocale = loaderData?.locale ?? "en";

  React.useEffect(() => {
    return registerServiceWorker(() => {
      void syncEngine.syncNow("background_sync");
    });
  }, []);

  const handleLocaleChange = React.useCallback((next: AppLocale) => {
    void updateMyLocaleFn({ data: { locale: next } }).catch(() => {
      // Offline or unauthenticated: cookie + localStorage already persisted.
    });
  }, []);

  return (
    <I18nProvider initialLocale={initialLocale} onLocaleChange={handleLocaleChange}>
      <ThemeProvider>
        <TooltipProvider>
          <Outlet />
          <LocalizedToaster />
          {RouterDevtools ? (
            <React.Suspense fallback={null}>
              <RouterDevtools position="bottom-right" />
            </React.Suspense>
          ) : null}
          {QueryDevtools ? (
            <React.Suspense fallback={null}>
              <QueryDevtools initialIsOpen={false} />
            </React.Suspense>
          ) : null}
        </TooltipProvider>
      </ThemeProvider>
    </I18nProvider>
  );
}

function ErrorBody({ error, reset }: ErrorComponentProps) {
  const { t } = useI18n();
  const message = error instanceof Error ? error.message : t("error.code.INTERNAL_ERROR");
  return (
    <div className="flex min-h-svh flex-col items-center justify-center gap-3 p-6 text-center">
      <h1 className="text-xl font-semibold">{t("error.title")}</h1>
      <p className="max-w-md text-sm text-muted-foreground">
        {t("error.unexpectedDescription")}
      </p>
      {import.meta.env.DEV ? (
        <pre className="max-w-full overflow-auto rounded-md bg-muted p-3 text-start text-xs">
          {message}
        </pre>
      ) : null}
      <Button
        onClick={() => {
          reset?.();
          window.location.reload();
        }}
      >
        {t("error.reload")}
      </Button>
    </div>
  );
}

function RootErrorComponent(props: ErrorComponentProps) {
  return (
    <I18nProvider initialLocale={readClientLocaleFallback()}>
      <ThemeProvider>
        <ErrorBody {...props} />
      </ThemeProvider>
    </I18nProvider>
  );
}

function NotFoundBody() {
  const { t } = useI18n();
  return (
    <div className="flex min-h-svh flex-col items-center justify-center gap-3 p-6 text-center">
      <p className="text-sm font-medium text-muted-foreground">404</p>
      <h1 className="text-xl font-semibold">{t("error.notFound.title")}</h1>
      <p className="max-w-md text-sm text-muted-foreground">
        {t("error.notFound.description")}
      </p>
      <Button asChild>
        <a href="/">{t("error.notFound.goHome")}</a>
      </Button>
    </div>
  );
}

function RootNotFoundComponent() {
  return (
    <I18nProvider initialLocale={readClientLocaleFallback()}>
      <ThemeProvider>
        <NotFoundBody />
      </ThemeProvider>
    </I18nProvider>
  );
}
