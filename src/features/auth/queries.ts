import { queryOptions } from "@tanstack/react-query";
import { getClientSession } from "@/server/functions/session";

/**
 * Client session query. Fetched once for the shell and cached for a few
 * minutes; the auth phase will refetch/expire it on sign-in/sign-out.
 */
export const clientSessionQueryOptions = queryOptions({
  queryKey: ["auth", "session"] as const,
  queryFn: () => getClientSession(),
  staleTime: 5 * 60_000,
});
