import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  Activity,
  AlertCircle,
  CalendarPlus,
  ChevronDown,
  CreditCard,
  LayoutGrid,
  RefreshCw,
  ScanLine,
  UserPlus,
} from "lucide-react";
import { dashboardSummaryQueryOptions } from "@/features/dashboard/queries";
import { StatCard } from "@/features/dashboard/components/stat-card";
import { WeeklyCheckInsChart } from "@/features/dashboard/components/weekly-check-ins-chart";
import { EmptyState } from "@/components/shared/empty-state";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuthorization } from "@/hooks/use-permission";
import { useI18n } from "@/lib/i18n";
import { formatLocaleTime } from "@/lib/i18n/index";
import { cn } from "@/lib/utils";

/** Live operational dashboard powered by SSR-prefetched TanStack Query data. */
export function DashboardPage() {
  const query = useQuery(dashboardSummaryQueryOptions);
  const auth = useAuthorization();
  const { t, locale } = useI18n();

  const canScanCheckIn = auth.hasAnyPermission([
    "membership_access.validate",
    "attendance.check_in",
    "attendance.checkin",
  ]);
  const canRegisterMember = auth.hasPermission("members.create");
  const canRecordPayment = auth.hasPermission("payments.create");
  const canCreateSession = auth.hasAnyPermission([
    "class_scheduling.create_series",
    "class_scheduling.create_session",
    "class_scheduling.create",
  ]);

  const secondaryActions = [
    canRegisterMember
      ? { to: "/members/new", label: t("dashboard.action.registerMember"), icon: UserPlus }
      : null,
    canRecordPayment
      ? { to: "/payments/new", label: t("dashboard.action.recordPayment"), icon: CreditCard }
      : null,
    canCreateSession
      ? { to: "/scheduling/new", label: t("dashboard.action.newSession"), icon: CalendarPlus }
      : null,
  ].filter((item): item is NonNullable<typeof item> => item !== null);

  if (query.isPending) {
    return (
      <div className="space-y-6" aria-busy="true">
        <PageHeader
          title={t("dashboard.title")}
          description={t("dashboard.loadingDescription")}
        />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="rounded-xl border border-border/80 bg-card p-5 space-y-3">
              <Skeleton className="h-3.5 w-24" />
              <Skeleton className="h-8 w-20" />
              <Skeleton className="h-3 w-16" />
            </div>
          ))}
        </div>
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
          <Skeleton className="h-80 rounded-xl xl:col-span-2" />
          <Skeleton className="h-80 rounded-xl" />
        </div>
      </div>
    );
  }

  if (query.isError && !query.data) {
    return (
      <div className="space-y-6">
        <PageHeader title={t("dashboard.title")} />
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      </div>
    );
  }

  const { stats, weeklyCheckIns, recentActivity } = query.data;

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("dashboard.title")}
        description={t("dashboard.description")}
        actions={
          <>
            {canScanCheckIn ? (
              <Button asChild size="sm" className="min-h-11 sm:min-h-9">
                <Link to="/access">
                  <ScanLine className="size-4" aria-hidden="true" />
                  {t("dashboard.action.scanCheckIn")}
                </Link>
              </Button>
            ) : null}

            {secondaryActions.length > 0 ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="sm" className="min-h-11 sm:min-h-9">
                    {t("dashboard.action.quickActions")}
                    <ChevronDown className="size-3.5 opacity-70" aria-hidden="true" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-52">
                  {secondaryActions.map((action) => {
                    const Icon = action.icon;
                    return (
                      <DropdownMenuItem key={action.to} asChild>
                        <Link to={action.to as "/"}>
                          <Icon className="size-4" aria-hidden="true" />
                          {action.label}
                        </Link>
                      </DropdownMenuItem>
                    );
                  })}
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}

            <Button
              variant="outline"
              size="sm"
              className="min-h-11 sm:min-h-9"
              onClick={() => void query.refetch()}
              disabled={query.isFetching}
              aria-busy={query.isFetching}
            >
              <RefreshCw
                className={cn("size-4", query.isFetching && "animate-spin")}
                aria-hidden="true"
              />
              <span className="sr-only sm:not-sr-only">
                {query.isFetching ? t("dashboard.refreshing") : t("dashboard.refresh")}
              </span>
            </Button>
          </>
        }
      />

      {query.isRefetchError ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-2.5 text-xs text-destructive"
        >
          <span className="flex items-center gap-2 font-medium">
            <AlertCircle className="size-4 shrink-0" aria-hidden="true" />
            {t("dashboard.status.refetchError")}
          </span>
          <Button
            variant="outline"
            size="sm"
            className="min-h-9 sm:min-h-7"
            onClick={() => void query.refetch()}
          >
            {t("error.retry")}
          </Button>
        </div>
      ) : null}

      {stats.length === 0 ? (
        <EmptyState
          icon={LayoutGrid}
          title={t("dashboard.kpi.emptyTitle")}
          description={t("dashboard.kpi.emptyDescription")}
        />
      ) : (
        <section
          aria-label={t("dashboard.title")}
          className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
        >
          {stats.map((stat) => (
            <StatCard key={stat.id} stat={stat} />
          ))}
        </section>
      )}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <WeeklyCheckInsChart data={weeklyCheckIns} />

        <Card className="@container border-border/80 shadow-none">
          <CardHeader className="pb-2">
            <CardTitle className="text-base font-semibold">
              {t("dashboard.activity.title")}
            </CardTitle>
            <CardDescription>{t("dashboard.activity.description")}</CardDescription>
          </CardHeader>
          <CardContent>
            {recentActivity.length === 0 ? (
              <EmptyState
                icon={Activity}
                title={t("dashboard.activity.emptyTitle")}
                description={t("dashboard.activity.emptyDescription")}
                className="min-h-56"
              />
            ) : (
              <ul className="divide-y divide-border/70">
                {recentActivity.map((activity) => (
                  <li
                    key={activity.id}
                    className="flex items-start justify-between gap-3 py-3 first:pt-1 last:pb-1"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <p className="truncate text-sm font-medium text-foreground">
                        {activity.action
                          ? t(`dashboard.audit.action.${activity.action}`, activity.label)
                          : activity.label}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        {activity.entityType
                          ? t(`dashboard.audit.entity.${activity.entityType}`, activity.detail)
                          : activity.detail}
                      </p>
                    </div>
                    <time className="shrink-0 text-xs tabular-nums text-muted-foreground">
                      {activity.createdAtIso
                        ? formatLocaleTime(activity.createdAtIso, locale)
                        : activity.time}
                    </time>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
