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
import { ThemeProvider } from "@/components/providers/theme-provider";
import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import { clientSessionQueryOptions } from "@/features/auth/queries";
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
  // Prefetch the client session during SSR (cached 5 min) so the shell and
  // login page render identical markup on server and during hydration.
  loader: async ({ context }) => {
    await context.queryClient.ensureQueryData(clientSessionQueryOptions);
  },
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: `${APP_NAME} — Gym Management` },
      {
        name: "description",
        content: "Multi-branch gym management for staff operations.",
      },
    ],
    links: [{ rel: "stylesheet", href: appCss }],
  }),
  shellComponent: RootDocument,
  component: RootComponent,
  errorComponent: RootErrorComponent,
  notFoundComponent: RootNotFoundComponent,
});

/** HTML document shell (server + client). */
function RootDocument({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

/** App providers + router outlet. Session state is read via TanStack Query
 *  (prefetched in the root loader above) — never mirrored into a mutable
 *  client store, which would race SSR hydration. */
function RootComponent() {
  return (
    <ThemeProvider>
      <TooltipProvider>
        <Outlet />
        <Toaster richColors position="top-right" />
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
  );
}

function RootErrorComponent({ error, reset }: ErrorComponentProps) {
  const message = error instanceof Error ? error.message : "Unknown error";
  return (
    <ThemeProvider>
      <div className="flex min-h-svh flex-col items-center justify-center gap-3 p-6 text-center">
        <h1 className="text-xl font-semibold">Something went wrong</h1>
        <p className="max-w-md text-sm text-muted-foreground">
          An unexpected error occurred. Please try again — if the problem persists, contact support
          with the details below.
        </p>
        {import.meta.env.DEV ? (
          <pre className="max-w-full overflow-auto rounded-md bg-muted p-3 text-left text-xs">
            {message}
          </pre>
        ) : null}
        <Button
          onClick={() => {
            reset?.();
            window.location.reload();
          }}
        >
          Reload
        </Button>
      </div>
    </ThemeProvider>
  );
}

function RootNotFoundComponent() {
  return (
    <ThemeProvider>
      <div className="flex min-h-svh flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="text-sm font-medium text-muted-foreground">404</p>
        <h1 className="text-xl font-semibold">Page not found</h1>
        <p className="max-w-md text-sm text-muted-foreground">
          The page you are looking for does not exist or may have moved.
        </p>
        <Button asChild>
          <a href="/">Go to dashboard</a>
        </Button>
      </div>
    </ThemeProvider>
  );
}
