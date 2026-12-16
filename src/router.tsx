import { createRouter } from "@tanstack/react-router";
import { setupRouterSsrQueryIntegration } from "@tanstack/react-router-ssr-query";
import { routeTree } from "./routeTree.gen";
import { createQueryClient } from "@/lib/query-client";

/**
 * Router factory. TanStack Start calls `getRouter()` for every SSR
 * request, and the browser reuses the router created during hydration.
 * The QueryClient is created INSIDE `getRouter` so each request gets an
 * isolated cache (no cross-request data leakage during SSR).
 *
 * `setupRouterSsrQueryIntegration` supplies the QueryClientProvider and
 * handles SSR dehydration/hydration/streaming for loaders that prefetch.
 */
export function getRouter() {
  const queryClient = createQueryClient();

  const router = createRouter({
    routeTree,
    context: { queryClient },
    defaultPreload: "intent",
    defaultPreloadStaleTime: 0,
    scrollRestoration: true,
  });

  setupRouterSsrQueryIntegration({ router, queryClient });

  return router;
}

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof getRouter>;
  }
}
