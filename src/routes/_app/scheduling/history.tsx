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
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import { formatLocaleDateTime, formatLocaleNumber, formatStatusLabel } from "@/lib/i18n/index";

export const Route = createFileRoute("/_app/scheduling/history")({
  head: () => ({ meta: [{ title: `Schedule Audit History · ${APP_NAME}` }] }),
  component: ScheduleHistoryPage,
});

function ScheduleHistoryPage() {
  const { t, locale } = useI18n();
  useDocumentTitle("scheduling.history.title");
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
                <SelectItem value="all">{t("scheduling.history.entity.all")}</SelectItem>
                <SelectItem value="series">{t("scheduling.history.entity.series")}</SelectItem>
                <SelectItem value="session">{t("scheduling.history.entity.session")}</SelectItem>
                <SelectItem value="exception">{t("scheduling.history.entity.exception")}</SelectItem>
                <SelectItem value="conflict">{t("scheduling.history.entity.conflict")}</SelectItem>
                <SelectItem value="settings">{t("scheduling.history.entity.settings")}</SelectItem>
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
            { accessorKey: "actorName", header: t("scheduling.history.col.user") },
            { accessorKey: "branchName", header: t("scheduling.history.col.branch") },
            {
              accessorKey: "action",
              header: t("scheduling.history.col.action"),
              cell: ({ row }) => <span className="font-mono text-xs" dir="ltr">{row.original.action}</span>,
            },
            {
              accessorKey: "changeScope",
              header: t("scheduling.history.col.scope"),
              cell: ({ row }) =>
                row.original.changeScope
                  ? formatStatusLabel(row.original.changeScope, locale, "scheduling.scope")
                  : "—",
            },
            {
              accessorKey: "affectedBookingCount",
              header: t("scheduling.history.col.bookingsImpacted"),
              cell: ({ row }) => formatLocaleNumber(row.original.affectedBookingCount, locale),
            },
            {
              id: "diffs",
              header: t("scheduling.history.col.changes"),
              cell: ({ row }) => {
                const fc = (row.original.fieldChanges as Array<{ field: string; oldValue: unknown; newValue: unknown }>) ?? [];
                return fc.length > 0 ? (
                  <div className="max-w-xs space-y-0.5 text-[11px]" dir="ltr">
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
              header: t("scheduling.history.col.approval"),
              cell: ({ row }) =>
                row.original.approvalRequestId ? (
                  <Badge variant="outline" dir="ltr">{row.original.approvalRequestId.slice(0, 8)}</Badge>
                ) : (
                  "—"
                ),
            },
          ]}
        />
      </div>
    </ProtectedRoute>
  );
}
