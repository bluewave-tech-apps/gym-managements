import { useQuery } from "@tanstack/react-query";
import { Info, RefreshCw } from "lucide-react";
import { dashboardSummaryQueryOptions } from "@/features/dashboard/queries";
import { StatCard } from "@/features/dashboard/components/stat-card";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/** Foundation dashboard: real shell + TanStack Query flow, mock aggregates. */
export function DashboardPage() {
  const query = useQuery(dashboardSummaryQueryOptions);

  if (query.isPending) {
    return (
      <div className="space-y-6">
        <PageHeader title="Dashboard" description="Loading your gym overview…" />
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-28" />
          ))}
        </div>
        <Skeleton className="h-64" />
      </div>
    );
  }

  if (query.isError) {
    return (
      <div className="space-y-6">
        <PageHeader title="Dashboard" />
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      </div>
    );
  }

  const { stats, weeklyCheckIns, recentActivity } = query.data;
  const maxCheckIns = Math.max(...weeklyCheckIns.map((d) => d.checkIns), 1);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Dashboard"
        description="Company-wide overview across all branches."
        actions={
          <Button
            variant="outline"
            size="sm"
            onClick={() => void query.refetch()}
            disabled={query.isFetching}
          >
            <RefreshCw
              className={cn("size-4", query.isFetching && "animate-spin")}
              aria-hidden="true"
            />
            Refresh
          </Button>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {stats.map((stat) => (
          <StatCard key={stat.id} stat={stat} />
        ))}
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader>
            <CardTitle>Check-ins this week</CardTitle>
            <CardDescription>Daily member check-ins across branches (mock data).</CardDescription>
          </CardHeader>
          <CardContent>
            <div
              className="flex h-44 items-end gap-2 md:gap-4"
              role="img"
              aria-label={`Weekly check-ins: ${weeklyCheckIns
                .map((d) => `${d.day} ${d.checkIns}`)
                .join(", ")}`}
            >
              {weeklyCheckIns.map((day) => (
                <div key={day.day} className="flex flex-1 flex-col items-center gap-1.5">
                  <span className="text-xs font-medium text-muted-foreground">{day.checkIns}</span>
                  <div
                    className="w-full max-w-10 rounded-t-md bg-primary/85 transition-colors hover:bg-primary"
                    style={{ height: `${Math.max(6, (day.checkIns / maxCheckIns) * 130)}px` }}
                    title={`${day.day}: ${day.checkIns} check-ins`}
                  />
                  <span className="text-xs text-muted-foreground">{day.day}</span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Recent activity</CardTitle>
            <CardDescription>Latest operational events (mock data).</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="space-y-3">
              {recentActivity.map((activity) => (
                <li key={activity.id} className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{activity.label}</p>
                    <p className="truncate text-xs text-muted-foreground">{activity.detail}</p>
                  </div>
                  <span className="shrink-0 text-xs text-muted-foreground">{activity.time}</span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      </div>

      <Card className="border-dashed">
        <CardContent className="flex items-start gap-3 px-6 py-2 text-sm">
          <Info className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <p className="text-muted-foreground">
            <span className="font-medium text-foreground">Foundation phase:</span> this dashboard
            renders through the real TanStack Start (SSR) + TanStack Query + server-function
            pipeline, but the numbers are deterministic mock data. Prisma models, migrations and
            live branch data arrive in the database phase.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
