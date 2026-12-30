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
import { getErrorMessage } from "@/lib/errors";
import { useI18n } from "@/lib/i18n";
import { schedulingKeys } from "@/lib/query-keys";
import { listScheduleSeriesFn, runDueGenerationsFn } from "@/server/functions/class-schedules";

export const Route = createFileRoute("/_app/scheduling/series/")({
  head: () => ({ meta: [{ title: `Schedule Series · ${APP_NAME}` }] }),
  component: ScheduleSeriesListPage,
});

function ScheduleSeriesListPage() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: schedulingKeys.series.list(),
    queryFn: () => listScheduleSeriesFn({ data: { page: 1, pageSize: 50 } }),
  });

  const dueM = useMutation({
    mutationFn: () => runDueGenerationsFn({ data: {} }),
    onSuccess: async (res) => {
      toast.success(`Processed ${res.processedSeries} due recurring series`);
      await qc.invalidateQueries({ queryKey: schedulingKeys.all() });
    },
    onError: (e) => toast.error(getErrorMessage(e)),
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
                  Run Due Generation
                </Button>
              </PermissionGuard>
              <PermissionGuard anyOf={["class_scheduling.create_series", "class_scheduling.create"]}>
                <Button asChild size="sm">
                  <Link to="/scheduling/new">
                    <Plus className="size-4" aria-hidden="true" />
                    New Series
                  </Link>
                </Button>
              </PermissionGuard>
            </div>
          }
        />

        <DataTable
          data={q.data?.items ?? []}
          isLoading={q.isPending}
          emptyMessage="No schedule series created yet."
          columns={[
            { accessorKey: "seriesCode", header: "Code", cell: ({ row }) => row.original.seriesCode ?? "—" },
            {
              accessorKey: "title",
              header: "Title",
              cell: ({ row }) => (
                <Link to="/scheduling/series/$seriesId" params={{ seriesId: row.original.id }} className="font-medium hover:underline">
                  {row.original.title}
                </Link>
              ),
            },
            { accessorKey: "className", header: "Class" },
            { accessorKey: "branchName", header: "Branch" },
            {
              id: "rule",
              header: "Rule",
              cell: ({ row }) => `${row.original.recurrenceType} · ${row.original.localStartTime} (${row.original.timezone})`,
            },
            { accessorKey: "lastGeneratedUntil", header: "Generated Until", cell: ({ row }) => row.original.lastGeneratedUntil ?? "Not run" },
            { accessorKey: "sessionCount", header: "Sessions" },
            {
              accessorKey: "status",
              header: "Status",
              cell: ({ row }) => <Badge variant={row.original.status === "active" ? "default" : "secondary"} className="capitalize">{row.original.status}</Badge>,
            },
          ]}
        />
      </div>
    </ProtectedRoute>
  );
}
