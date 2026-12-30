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
import { getErrorMessage } from "@/lib/errors";
import { useI18n } from "@/lib/i18n";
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
  const { t } = useI18n();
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
      toast.success(`Generated ${res.generatedCount}, skipped ${res.skippedCount}, conflicts ${res.conflictCount}`);
      await qc.invalidateQueries({ queryKey: schedulingKeys.all() });
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  const statusM = useMutation({
    mutationFn: transitionScheduleSeriesStatusFn,
    onSuccess: async (res) => {
      toast.success(`Series status: ${res.status}`);
      await qc.invalidateQueries({ queryKey: schedulingKeys.all() });
    },
    onError: (e) => toast.error(getErrorMessage(e)),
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
                      Generate Future Sessions
                    </Button>
                  </PermissionGuard>
                )}
                {s.status === "active" && (
                  <PermissionGuard anyOf={["class_scheduling.deactivate_series", "class_scheduling.update"]}>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => statusM.mutate({ data: { seriesId: s.id, action: "pause", reason: "Paused by administrator" } })}
                    >
                      <Pause className="size-4" aria-hidden="true" />
                      Pause
                    </Button>
                  </PermissionGuard>
                )}
                {s.status === "paused" && (
                  <PermissionGuard anyOf={["class_scheduling.resume_series", "class_scheduling.update"]}>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => statusM.mutate({ data: { seriesId: s.id, action: "resume", reason: "Resumed by administrator" } })}
                    >
                      <Play className="size-4" aria-hidden="true" />
                      Resume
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
                          data: { seriesId: s.id, action: "cancel", cancelFutureSessions: true, reason: "Series cancelled" },
                        })
                      }
                    >
                      <XCircle className="size-4" aria-hidden="true" />
                      Cancel Future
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
                <CardHeader><CardTitle className="text-xs text-muted-foreground">Status</CardTitle></CardHeader>
                <CardContent><Badge className="capitalize">{s.status}</Badge></CardContent>
              </Card>
              <Card>
                <CardHeader><CardTitle className="text-xs text-muted-foreground">Recurrence</CardTitle></CardHeader>
                <CardContent className="text-sm font-medium capitalize">{s.recurrenceType} · every {s.recurrenceInterval}</CardContent>
              </Card>
              <Card>
                <CardHeader><CardTitle className="text-xs text-muted-foreground">Local Time</CardTitle></CardHeader>
                <CardContent className="text-sm font-medium">{s.localStartTime}–{s.localEndTime}</CardContent>
              </Card>
              <Card>
                <CardHeader><CardTitle className="text-xs text-muted-foreground">Generated Until</CardTitle></CardHeader>
                <CardContent className="text-sm font-medium">{s.lastGeneratedUntil ?? "Not generated"}</CardContent>
              </Card>
            </div>

            {s.rruleString && (
              <div className="rounded-md border bg-muted/40 p-3 font-mono text-xs">{s.rruleString}</div>
            )}

            <Card>
              <CardHeader><CardTitle className="text-base">Generated Sessions ({s.sessions.length})</CardTitle></CardHeader>
              <CardContent>
                <DataTable
                  data={s.sessions}
                  isLoading={q.isPending}
                  emptyMessage="No sessions generated yet."
                  columns={[
                    {
                      accessorKey: "occurrenceDate",
                      header: "Date",
                      cell: ({ row }) => (
                        <Link to="/scheduling/$sessionId" params={{ sessionId: row.original.id }} className="font-medium hover:underline">
                          {row.original.occurrenceDate}
                        </Link>
                      ),
                    },
                    { id: "cap", header: "Booked / Cap", cell: ({ row }) => `${row.original.bookedCount} / ${row.original.capacity}` },
                    { accessorKey: "status", header: "Status", cell: ({ row }) => <SessionStatusBadge status={row.original.status} /> },
                    { accessorKey: "isException", header: "Override", cell: ({ row }) => (row.original.isException ? "Yes" : "—") },
                  ]}
                />
              </CardContent>
            </Card>

            <Card>
              <CardHeader><CardTitle className="text-base">Generation Logs</CardTitle></CardHeader>
              <CardContent>
                <DataTable
                  data={s.generationLogs}
                  isLoading={q.isPending}
                  emptyMessage="No generation runs yet."
                  columns={[
                    { accessorKey: "triggerSource", header: "Trigger", cell: ({ row }) => <Badge variant="outline" className="capitalize">{row.original.triggerSource}</Badge> },
                    { id: "win", header: "Window", cell: ({ row }) => `${row.original.windowStart} → ${row.original.windowEnd}` },
                    { accessorKey: "generatedCount", header: "Gen" },
                    { accessorKey: "skippedCount", header: "Skip" },
                    { accessorKey: "conflictCount", header: "Conf" },
                    { accessorKey: "failedCount", header: "Fail" },
                    { accessorKey: "status", header: "Status", cell: ({ row }) => <Badge variant={row.original.status === "completed" ? "default" : "destructive"} className="capitalize">{row.original.status.replace("_", " ")}</Badge> },
                    {
                      id: "retry",
                      header: "",
                      cell: ({ row }) =>
                        row.original.status !== "completed" ? (
                          <Button size="sm" variant="outline" onClick={() => genM.mutate(row.original.id)}>
                            Retry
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
