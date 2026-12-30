import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Play, Plus } from "lucide-react";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { PermissionGuard, ProtectedRoute } from "@/components/auth/permission-guard";
import { DataTable } from "@/components/shared/data-table";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import {
  formatLocaleDate,
  formatLocaleNumber,
  formatStatusLabel,
  getLocalizedErrorMessage,
} from "@/lib/i18n/index";
import { schedulingKeys } from "@/lib/query-keys";
import { listScheduleSeriesFn, runDueGenerationsFn } from "@/server/functions/class-schedules";

export const Route = createFileRoute("/_app/scheduling/series/")({
  head: () => ({ meta: [{ title: `Schedule Series · ${APP_NAME}` }] }),
  component: ScheduleSeriesListPage,
});

function ScheduleSeriesListPage() {
  const { t, locale } = useI18n();
  useDocumentTitle("scheduling.series.title");
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: schedulingKeys.series.list(),
    queryFn: () => listScheduleSeriesFn({ data: { page: 1, pageSize: 50 } }),
  });

  const dueM = useMutation({
    mutationFn: () => runDueGenerationsFn({ data: {} }),
    onSuccess: async (res) => {
      toast.success(
        t("scheduling.series.toastDueProcessed", {
          count: formatLocaleNumber(res.processedSeries, locale),
        }),
      );
      await qc.invalidateQueries({ queryKey: schedulingKeys.all() });
    },
    onError: (e) => toast.error(getLocalizedErrorMessage(e, locale)),
  });

  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;

  return (
    <ProtectedRoute anyOf={["class_scheduling.view_series", "class_scheduling.view"]} screenCode="SCR-SCH-07">
      <div className="space-y-6">
        <PageHeader
          title={t("scheduling.series.title")}
          description={t("scheduling.series.subtitle")}
          actions={
            <div className="flex gap-2">
              <PermissionGuard anyOf={["class_scheduling.generate_sessions", "class_scheduling.create"]}>
                <Button size="sm" variant="outline" disabled={dueM.isPending} onClick={() => dueM.mutate()}>
                  <Play className="size-4" aria-hidden="true" />
                  {t("scheduling.series.runDueGeneration")}
                </Button>
              </PermissionGuard>
              <PermissionGuard anyOf={["class_scheduling.create_series", "class_scheduling.create"]}>
                <Button asChild size="sm">
                  <Link to="/scheduling/new">
                    <Plus className="size-4" aria-hidden="true" />
                    {t("scheduling.action.newSeries")}
                  </Link>
                </Button>
              </PermissionGuard>
            </div>
          }
        />

        <DataTable
          data={q.data?.items ?? []}
          isLoading={q.isPending}
          emptyMessage={t("scheduling.series.emptyTable")}
          columns={[
            {
              accessorKey: "seriesCode",
              header: t("scheduling.series.col.code"),
              cell: ({ row }) => {
                if (!row.original.seriesCode) return "—";
                return <span dir="ltr">{row.original.seriesCode}</span>;
              },
            },
            {
              accessorKey: "title",
              header: t("scheduling.series.col.title"),
              cell: ({ row }) => (
                <Link to="/scheduling/series/$seriesId" params={{ seriesId: row.original.id }} className="font-medium hover:underline">
                  {row.original.title}
                </Link>
              ),
            },
            { accessorKey: "className", header: t("scheduling.series.col.class") },
            { accessorKey: "branchName", header: t("scheduling.series.col.branch") },
            {
              id: "rule",
              header: t("scheduling.series.col.rule"),
              cell: ({ row }) => (
                <>
                  {formatStatusLabel(
                    row.original.recurrenceType === "one_time"
                      ? "one_time_short"
                      : row.original.recurrenceType,
                    locale,
                    "scheduling.recurrenceType",
                  )}{" "}
                  ·{" "}
                  <span dir="ltr">
                    {row.original.localStartTime} ({row.original.timezone})
                  </span>
                </>
              ),
            },
            {
              accessorKey: "lastGeneratedUntil",
              header: t("scheduling.series.col.generatedUntil"),
              cell: ({ row }) =>
                row.original.lastGeneratedUntil
                  ? formatLocaleDate(row.original.lastGeneratedUntil, locale)
                  : t("scheduling.series.notRun"),
            },
            {
              accessorKey: "sessionCount",
              header: t("scheduling.series.col.sessions"),
              cell: ({ row }) => formatLocaleNumber(row.original.sessionCount, locale),
            },
            {
              accessorKey: "status",
              header: t("scheduling.series.col.status"),
              cell: ({ row }) => (
                <Badge variant={row.original.status === "active" ? "default" : "secondary"}>
                  {formatStatusLabel(row.original.status, locale, "scheduling.seriesStatus")}
                </Badge>
              ),
            },
          ]}
        />
      </div>
    </ProtectedRoute>
  );
}
