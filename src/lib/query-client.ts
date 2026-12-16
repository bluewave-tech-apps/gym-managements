import { QueryClient } from "@tanstack/react-query";
import { AppError, ErrorCodes } from "@/lib/errors";

/**
 * QueryClient factory.
 *
 * A NEW client is created per router instance (per SSR request on the
 * server, once in the browser) — see `src/router.tsx`. Never hoist a
 * QueryClient to module scope on the server: cached data could leak
 * between users/requests.
 *
 * Server-state policy lives here, centrally:
 * - `staleTime` 30s: data stays fresh briefly to avoid refetch storms.
 * - Retries: 1 retry, and only for transient (non-4xx-equivalent) errors.
 *   Authorization/validation failures are deterministic — retrying them
 *   only adds load and latency.
 * - No refetch on window focus by default for this admin surface; screens
 *   that need live data opt in per-query.
 */
export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        gcTime: 5 * 60_000,
        retry: (failureCount, error) => {
          if (error instanceof AppError) {
            if (
              error.code === ErrorCodes.VALIDATION ||
              error.code === ErrorCodes.UNAUTHORIZED ||
              error.code === ErrorCodes.FORBIDDEN ||
              error.code === ErrorCodes.NOT_FOUND
            ) {
              return false;
            }
          }
          return failureCount < 1;
        },
        refetchOnWindowFocus: false,
      },
      mutations: {
        retry: false,
      },
    },
  });
}
