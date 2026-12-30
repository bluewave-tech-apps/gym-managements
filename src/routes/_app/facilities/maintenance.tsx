import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { APP_NAME } from "@/config/app";
import { ProtectedRoute } from "@/components/auth/permission-guard";
import { DataTable } from "@/components/shared/data-table";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import { formatLocaleDateTime, formatStatusLabel } from "@/lib/i18n-utils";
import { facilityKeys } from "@/lib/query-keys";
import { listMaintenanceFn } from "@/server/functions/facilities";

export const Route = createFileRoute("/_app/facilities/maintenance")({
  head: () => ({ meta: [{ title: `Maintenance · ${APP_NAME}` }] }),
  component: MaintenancePage,
});

function MaintenancePage() {
  useDocumentTitle("facilities.maintenance.title");
  const { locale, t } = useI18n();
  const q = useQuery({
    queryKey: facilityKeys.maintenance(),
    queryFn: () => listMaintenanceFn({ data: {} }),
  });
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;

  return (
    <ProtectedRoute permission="facilities.manage_maintenance" screenCode="SCR-FAC-05">
      <div className="space-y-6">
        <PageHeader title={t("facilities.maintenance.title")} description={t("facilities.maintenance.subtitle")} />
        <DataTable
          data={q.data ?? []}
          isLoading={q.isPending}
          emptyMessage={t("facilities.maintenance.empty")}
          columns={[
            { accessorKey: "title", header: t("facilities.maintenance.col.title") },
            { accessorKey: "branchName", header: t("facilities.maintenance.col.branch") },
            { accessorKey: "facilityName", header: t("facilities.maintenance.col.facility"), cell: ({ row }) => row.original.facilityName ?? "—" },
            {
              accessorKey: "priority",
              header: t("facilities.maintenance.col.priority"),
              cell: ({ row }) => (
                <Badge variant="outline">
                  {formatStatusLabel(row.original.priority, locale, "facilities.maintenance.priority")}
                </Badge>
              ),
            },
            {
              accessorKey: "status",
              header: t("facilities.maintenance.col.status"),
              cell: ({ row }) => (
                <Badge variant="secondary">
                  {formatStatusLabel(row.original.status, locale, "facilities.maintenance.status")}
                </Badge>
              ),
            },
            {
              accessorKey: "startsAt",
              header: t("facilities.maintenance.col.starts"),
              cell: ({ row }) => (
                <span dir="ltr" className="inline-block tabular-nums">
                  {formatLocaleDateTime(row.original.startsAt, locale)}
                </span>
              ),
            },
          ]}
        />
      </div>
    </ProtectedRoute>
  );
}
