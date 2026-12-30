import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { APP_NAME } from "@/config/app";
import { ProtectedRoute } from "@/components/auth/permission-guard";
import { DataTable } from "@/components/shared/data-table";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { schedulingKeys } from "@/lib/query-keys";
import { listScheduleChangeLogsFn } from "@/server/functions/class-schedules";
import { useI18n } from "@/lib/i18n";
import { formatLocaleDateTime } from "@/lib/i18n/index";

export const Route = createFileRoute("/_app/scheduling/history")({
  head: () => ({ meta: [{ title: `Schedule Audit History · ${APP_NAME}` }] }),
  component: ScheduleHistoryPage,
});

function ScheduleHistoryPage() {
  const { t, locale } = useI18n();
  const [entityType, setEntityType] = React.useState("all");
  const q = useQuery({
    queryKey: schedulingKeys.history({ entityType }),
    queryFn: () =>
      listScheduleChangeLogsFn({
        data: {
          entityType: entityType === "all" ? null : entityType,
          page: 1,
          pageSize: 50,
        },
      }),
  });

  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;

  return (
    <ProtectedRoute permission="class_scheduling.view_audit" screenCode="SCR-SCH-13">
      <div className="space-y-6">
        <PageHeader
          title={t("scheduling.history.title")}
          description={t("scheduling.history.subtitle")}
          actions={
            <Select value={entityType} onValueChange={setEntityType}>
              <SelectTrigger className="w-48"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All entity types</SelectItem>
                <SelectItem value="series">Series</SelectItem>
                <SelectItem value="session">Session</SelectItem>
                <SelectItem value="exception">Exception</SelectItem>
                <SelectItem value="conflict">Conflict</SelectItem>
                <SelectItem value="settings">Settings</SelectItem>
              </SelectContent>
            </Select>
          }
        />

        <DataTable
          data={q.data?.items ?? []}
          isLoading={q.isPending}
          emptyMessage={t("scheduling.history.empty")}
          columns={[
            { accessorKey: "createdAt", header: t("common.date"), cell: ({ row }) => formatLocaleDateTime(row.original.createdAt, locale) },
            { accessorKey: "actorName", header: "User" },
            { accessorKey: "branchName", header: "Branch" },
            { accessorKey: "action", header: "Action", cell: ({ row }) => <span className="font-mono text-xs">{row.original.action}</span> },
            { accessorKey: "changeScope", header: "Scope", cell: ({ row }) => row.original.changeScope ?? "—" },
            { accessorKey: "affectedBookingCount", header: "Bookings Impacted" },
            {
              id: "diffs",
              header: "Changes",
              cell: ({ row }) => {
                const fc = (row.original.fieldChanges as Array<{ field: string; oldValue: unknown; newValue: unknown }>) ?? [];
                return fc.length > 0 ? (
                  <div className="max-w-xs space-y-0.5 text-[11px]">
                    {fc.map((f, i) => (
                      <div key={i}>
                        <strong>{f.field}:</strong> {String(f.oldValue ?? "—")} → {String(f.newValue ?? "—")}
                      </div>
                    ))}
                  </div>
                ) : (
                  <span className="text-muted-foreground text-xs">{row.original.reason ?? "—"}</span>
                );
              },
            },
            {
              accessorKey: "approvalRequestId",
              header: "Approval",
              cell: ({ row }) => (row.original.approvalRequestId ? <Badge variant="outline">{row.original.approvalRequestId.slice(0, 8)}</Badge> : "—"),
            },
          ]}
        />
      </div>
    </ProtectedRoute>
  );
}
