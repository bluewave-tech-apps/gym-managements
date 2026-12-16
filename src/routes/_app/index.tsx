import { createFileRoute } from "@tanstack/react-router";
import { APP_NAME } from "@/config/app";
import { DashboardPage } from "@/features/dashboard/components/dashboard-page";
import { dashboardSummaryQueryOptions } from "@/features/dashboard/queries";

export const Route = createFileRoute("/_app/")({
  head: () => ({
    meta: [{ title: `Dashboard · ${APP_NAME}` }],
  }),
  // Prefetch during SSR so the first paint already contains data; the page
  // reads the same query options with `useQuery`.
  loader: async ({ context }) => {
    await context.queryClient.ensureQueryData(dashboardSummaryQueryOptions);
  },
  component: DashboardPage,
});
