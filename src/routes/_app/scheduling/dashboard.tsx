import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { CalendarDays, Plus } from "lucide-react";
import { APP_NAME } from "@/config/app";
import { PermissionGuard, ProtectedRoute } from "@/components/auth/permission-guard";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { schedulingKeys } from "@/lib/query-keys";
import { listBranchesFn } from "@/server/functions/organization";
import { getSchedulingDashboardFn } from "@/server/functions/class-sessions";
import { useI18n } from "@/lib/i18n";
import { formatLocaleNumber } from "@/lib/i18n/index";
import { useDocumentTitle } from "@/hooks/use-document-title";

export const Route = createFileRoute("/_app/scheduling/dashboard")({
  head: () => ({ meta: [{ title: `Scheduling Dashboard · ${APP_NAME}` }] }),
  component: SchedulingDashboardPage,
});

function BarList({ title, items }: { title: string; items: Array<{ label: string; count: number }> }) {
  const { t, locale } = useI18n();
  const max = Math.max(1, ...items.map((i) => i.count));
  return (
    <Card>
      <CardHeader><CardTitle className="text-sm font-semibold">{title}</CardTitle></CardHeader>
      <CardContent className="space-y-2.5">
        {items.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("scheduling.dashboard.noSessionsInWindow")}</p>
        ) : (
          items.map((i) => (
            <div key={i.label} className="space-y-1">
              <div className="flex justify-between text-xs">
                <span className="truncate font-medium">{i.label}</span>
                <span className="text-muted-foreground">{formatLocaleNumber(i.count, locale)}</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                <div className="h-full rounded-full bg-primary" style={{ width: `${(i.count / max) * 100}%` }} />
              </div>
            </div>
          ))
        )}
      </CardContent>
    </Card>
  );
}

function SchedulingDashboardPage() {
  const { t, locale } = useI18n();
  useDocumentTitle("scheduling.dashboard.title");
  const [branchId, setBranchId] = React.useState<string>("all");
  const branchesQ = useQuery({
    queryKey: ["branches", "list"],
    queryFn: () => listBranchesFn({ data: { page: 1, pageSize: 100 } }),
  });
  const q = useQuery({
    queryKey: schedulingKeys.dashboard(branchId === "all" ? null : branchId),
    queryFn: () => getSchedulingDashboardFn({ data: { branchId: branchId === "all" ? null : branchId } }),
  });

  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const k = q.data?.kpis;

  const cards = [
    { label: t("scheduling.dashboard.kpi.todaySessions"), value: formatLocaleNumber(k?.todaySessions ?? 0, locale) },
    { label: t("scheduling.dashboard.kpi.upcomingWeek"), value: formatLocaleNumber(k?.upcomingWeekSessions ?? 0, locale) },
    { label: t("scheduling.dashboard.kpi.inProgress"), value: formatLocaleNumber(k?.inProgressSessions ?? 0, locale) },
    { label: t("scheduling.dashboard.kpi.cancelled"), value: formatLocaleNumber(k?.cancelledSessions ?? 0, locale) },
    { label: t("scheduling.dashboard.kpi.trainerConflicts"), value: formatLocaleNumber(k?.trainerConflicts ?? 0, locale) },
    { label: t("scheduling.dashboard.kpi.facilityConflicts"), value: formatLocaleNumber(k?.facilityConflicts ?? 0, locale) },
    { label: t("scheduling.dashboard.kpi.requiringAttention"), value: formatLocaleNumber(k?.requiringAttention ?? 0, locale) },
    { label: t("scheduling.dashboard.kpi.capacityUtilization"), value: `${formatLocaleNumber(k?.capacityUtilizationPercent ?? 0, locale)}%` },
  ];

  return (
    <ProtectedRoute permission="class_scheduling.view" screenCode="SCR-SCH-04">
      <div className="space-y-6">
        <PageHeader
          title={t("scheduling.dashboard.title")}
          description={t("scheduling.dashboard.subtitle")}
          actions={
            <div className="flex items-center gap-2">
              <Select value={branchId} onValueChange={setBranchId}>
                <SelectTrigger className="w-44"><SelectValue placeholder={t("common.allBranches")} /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t("common.allBranches")}</SelectItem>
                  {(branchesQ.data?.items ?? []).map((b) => (
                    <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button asChild size="sm" variant="outline">
                <Link to="/scheduling">
                  <CalendarDays className="size-4" aria-hidden="true" />
                  {t("scheduling.title")}
                </Link>
              </Button>
              <PermissionGuard anyOf={["class_scheduling.create_series", "class_scheduling.create"]}>
                <Button asChild size="sm">
                  <Link to="/scheduling/new">
                    <Plus className="size-4" aria-hidden="true" />
                    {t("scheduling.action.newSchedule")}
                  </Link>
                </Button>
              </PermissionGuard>
            </div>
          }
        />

        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {cards.map((c) => (
            <Card key={c.label}>
              <CardHeader className="pb-2">
                <CardTitle className="text-xs font-medium text-muted-foreground">{c.label}</CardTitle>
              </CardHeader>
              <CardContent className="text-2xl font-bold">{q.isPending ? "…" : c.value}</CardContent>
            </Card>
          ))}
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <BarList title={t("scheduling.dashboard.chart.byBranch")} items={q.data?.byBranch ?? []} />
          <BarList title={t("scheduling.dashboard.chart.byClass")} items={q.data?.byClass ?? []} />
          <BarList title={t("scheduling.dashboard.chart.byTrainer")} items={q.data?.byTrainer ?? []} />
        </div>
      </div>
    </ProtectedRoute>
  );
}
