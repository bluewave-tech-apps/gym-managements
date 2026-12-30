import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Pause, Play, RefreshCw, XCircle } from "lucide-react";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { PermissionGuard, ProtectedRoute } from "@/components/auth/permission-guard";
import { DataTable } from "@/components/shared/data-table";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { SessionStatusBadge } from "@/features/scheduling/components/status-badges";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import {
  formatLocaleDate,
  formatLocaleNumber,
  formatStatusLabel,
  getLocalizedErrorMessage,
} from "@/lib/i18n/index";
import { schedulingKeys } from "@/lib/query-keys";
import {
  generateSeriesSessionsFn,
  getScheduleSeriesFn,
  transitionScheduleSeriesStatusFn,
} from "@/server/functions/class-schedules";

export const Route = createFileRoute("/_app/scheduling/series/$seriesId")({
  head: () => ({ meta: [{ title: `Manage Series · ${APP_NAME}` }] }),
  component: ManageSeriesPage,
});

function ManageSeriesPage() {
  const { t, locale } = useI18n();
  useDocumentTitle("scheduling.series.detail");
  const { seriesId } = Route.useParams();
  const qc = useQueryClient();

  const q = useQuery({
    queryKey: schedulingKeys.series.detail(seriesId),
    queryFn: () => getScheduleSeriesFn({ data: { seriesId } }),
  });

  const genM = useMutation({
    mutationFn: (retryOfLogId?: string | null) =>
      generateSeriesSessionsFn({ data: { seriesId, retryOfLogId: retryOfLogId ?? null } }),
    onSuccess: async (res) => {
      toast.success(
        t("scheduling.series.toastGenerated", {
          generated: formatLocaleNumber(res.generatedCount, locale),
          skipped: formatLocaleNumber(res.skippedCount, locale),
          conflicts: formatLocaleNumber(res.conflictCount, locale),
        }),
      );
      await qc.invalidateQueries({ queryKey: schedulingKeys.all() });
    },
    onError: (e) => toast.error(getLocalizedErrorMessage(e, locale)),
  });

  const statusM = useMutation({
    mutationFn: transitionScheduleSeriesStatusFn,
    onSuccess: async (res) => {
      toast.success(
        t("scheduling.series.toastStatus", {
          status: formatStatusLabel(res.status, locale, "scheduling.seriesStatus"),
        }),
      );
      await qc.invalidateQueries({ queryKey: schedulingKeys.all() });
    },
    onError: (e) => toast.error(getLocalizedErrorMessage(e, locale)),
  });

  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const s = q.data;

  return (
    <ProtectedRoute anyOf={["class_scheduling.view_series", "class_scheduling.view"]} screenCode="SCR-SCH-08">
      <div className="space-y-6">
        <PageHeader
          title={s?.title ?? t("scheduling.series.detail")}
          description={s ? `${s.seriesCode ?? ""} · ${s.className} · ${s.branchName} (${s.timezone})` : ""}
          actions={
            s && (
              <div className="flex flex-wrap gap-2">
                {s.status !== "cancelled" && (
                  <PermissionGuard anyOf={["class_scheduling.generate_sessions", "class_scheduling.create"]}>
                    <Button size="sm" disabled={genM.isPending} onClick={() => genM.mutate(null)}>
                      <RefreshCw className="size-4" aria-hidden="true" />
                      {t("scheduling.series.generateFuture")}
                    </Button>
                  </PermissionGuard>
                )}
                {s.status === "active" && (
                  <PermissionGuard anyOf={["class_scheduling.deactivate_series", "class_scheduling.update"]}>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => statusM.mutate({ data: { seriesId: s.id, action: "pause", reason: t("scheduling.series.pauseReason") } })}
                    >
                      <Pause className="size-4" aria-hidden="true" />
                      {t("scheduling.action.pause")}
                    </Button>
                  </PermissionGuard>
                )}
                {s.status === "paused" && (
                  <PermissionGuard anyOf={["class_scheduling.resume_series", "class_scheduling.update"]}>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => statusM.mutate({ data: { seriesId: s.id, action: "resume", reason: t("scheduling.series.resumeReason") } })}
                    >
                      <Play className="size-4" aria-hidden="true" />
                      {t("scheduling.action.resume")}
                    </Button>
                  </PermissionGuard>
                )}
                {s.status !== "cancelled" && (
                  <PermissionGuard anyOf={["class_scheduling.cancel_series", "class_scheduling.cancel"]}>
                    <Button
                      size="sm"
                      variant="destructive"
                      onClick={() =>
                        statusM.mutate({
                          data: { seriesId: s.id, action: "cancel", cancelFutureSessions: true, reason: t("scheduling.series.cancelReason") },
                        })
                      }
                    >
                      <XCircle className="size-4" aria-hidden="true" />
                      {t("scheduling.series.cancelFuture")}
                    </Button>
                  </PermissionGuard>
                )}
              </div>
            )
          }
        />

        {s && (
          <>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
              <Card>
                <CardHeader><CardTitle className="text-xs text-muted-foreground">{t("scheduling.series.card.status")}</CardTitle></CardHeader>
                <CardContent>
                  <Badge>{formatStatusLabel(s.status, locale, "scheduling.seriesStatus")}</Badge>
                </CardContent>
              </Card>
              <Card>
                <CardHeader><CardTitle className="text-xs text-muted-foreground">{t("scheduling.series.card.recurrence")}</CardTitle></CardHeader>
                <CardContent className="text-sm font-medium">
                  {t("scheduling.series.card.recurrenceValue", {
                    type: formatStatusLabel(
                      s.recurrenceType === "one_time" ? "one_time_short" : s.recurrenceType,
                      locale,
                      "scheduling.recurrenceType",
                    ),
                    interval: formatLocaleNumber(s.recurrenceInterval, locale),
                  })}
                </CardContent>
              </Card>
              <Card>
                <CardHeader><CardTitle className="text-xs text-muted-foreground">{t("scheduling.series.card.localTime")}</CardTitle></CardHeader>
                <CardContent className="text-sm font-medium" dir="ltr">{s.localStartTime}–{s.localEndTime}</CardContent>
              </Card>
              <Card>
                <CardHeader><CardTitle className="text-xs text-muted-foreground">{t("scheduling.series.card.generatedUntil")}</CardTitle></CardHeader>
                <CardContent className="text-sm font-medium">
                  {s.lastGeneratedUntil ? formatLocaleDate(s.lastGeneratedUntil, locale) : t("scheduling.series.notGenerated")}
                </CardContent>
              </Card>
            </div>

            {s.rruleString && (
              <div className="rounded-md border bg-muted/40 p-3 font-mono text-xs" dir="ltr">{s.rruleString}</div>
            )}

            <Card>
              <CardHeader>
                <CardTitle className="text-base">
                  {t("scheduling.series.sessionsTitle", {
                    count: formatLocaleNumber(s.sessions.length, locale),
                  })}
                </CardTitle>
              </CardHeader>
              <CardContent>
                <DataTable
                  data={s.sessions}
                  isLoading={q.isPending}
                  emptyMessage={t("scheduling.series.sessionsEmpty")}
                  columns={[
                    {
                      accessorKey: "occurrenceDate",
                      header: t("scheduling.col.date"),
                      cell: ({ row }) => (
                        <Link to="/scheduling/$sessionId" params={{ sessionId: row.original.id }} className="font-medium hover:underline">
                          {formatLocaleDate(row.original.occurrenceDate, locale)}
                        </Link>
                      ),
                    },
                    {
                      id: "cap",
                      header: t("scheduling.col.bookedCap"),
                      cell: ({ row }) => (
                        <span dir="ltr">
                          {formatLocaleNumber(row.original.bookedCount, locale)} / {formatLocaleNumber(row.original.capacity, locale)}
                        </span>
                      ),
                    },
                    { accessorKey: "status", header: t("scheduling.col.status"), cell: ({ row }) => <SessionStatusBadge status={row.original.status} /> },
                    { accessorKey: "isException", header: t("scheduling.series.col.override"), cell: ({ row }) => (row.original.isException ? t("common.yes") : "—") },
                  ]}
                />
              </CardContent>
            </Card>

            <Card>
              <CardHeader><CardTitle className="text-base">{t("scheduling.series.logsTitle")}</CardTitle></CardHeader>
              <CardContent>
                <DataTable
                  data={s.generationLogs}
                  isLoading={q.isPending}
                  emptyMessage={t("scheduling.series.logsEmpty")}
                  columns={[
                    {
                      accessorKey: "triggerSource",
                      header: t("scheduling.series.col.trigger"),
                      cell: ({ row }) => (
                        <Badge variant="outline">
                          {formatStatusLabel(row.original.triggerSource, locale, "scheduling.triggerSource")}
                        </Badge>
                      ),
                    },
                    {
                      id: "win",
                      header: t("scheduling.series.col.window"),
                      cell: ({ row }) => <span dir="ltr">{row.original.windowStart} → {row.original.windowEnd}</span>,
                    },
                    { accessorKey: "generatedCount", header: t("scheduling.series.col.gen"), cell: ({ row }) => formatLocaleNumber(row.original.generatedCount, locale) },
                    { accessorKey: "skippedCount", header: t("scheduling.series.col.skip"), cell: ({ row }) => formatLocaleNumber(row.original.skippedCount, locale) },
                    { accessorKey: "conflictCount", header: t("scheduling.series.col.conf"), cell: ({ row }) => formatLocaleNumber(row.original.conflictCount, locale) },
                    { accessorKey: "failedCount", header: t("scheduling.series.col.fail"), cell: ({ row }) => formatLocaleNumber(row.original.failedCount, locale) },
                    {
                      accessorKey: "status",
                      header: t("scheduling.col.status"),
                      cell: ({ row }) => (
                        <Badge variant={row.original.status === "completed" ? "default" : "destructive"}>
                          {formatStatusLabel(row.original.status, locale, "scheduling.generationStatus")}
                        </Badge>
                      ),
                    },
                    {
                      id: "retry",
                      header: "",
                      cell: ({ row }) =>
                        row.original.status !== "completed" ? (
                          <Button size="sm" variant="outline" onClick={() => genM.mutate(row.original.id)}>
                            {t("scheduling.action.retry")}
                          </Button>
                        ) : null,
                    },
                  ]}
                />
              </CardContent>
            </Card>
          </>
        )}
      </div>
    </ProtectedRoute>
  );
}
