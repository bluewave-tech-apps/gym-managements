import { queryOptions } from "@tanstack/react-query";
import { getDashboardSummary } from "@/server/functions/dashboard";
import { summaryKey } from "@/lib/query-keys";

/**
 * Dashboard query options factory.
 * The route loader prefetches with these exact options (`ensureQueryData`)
 * and the page reads with `useQuery` — same key + fn on both sides.
 */
export const dashboardSummaryQueryOptions = queryOptions({
  queryKey: summaryKey("dashboard"),
  queryFn: () => getDashboardSummary(),
});
