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
import { formatStatusLabel } from "@/lib/i18n-utils";
import { facilityKeys } from "@/lib/query-keys";
import { listFacilityEquipmentFn } from "@/server/functions/facilities";

export const Route = createFileRoute("/_app/facilities/equipment")({
  head: () => ({ meta: [{ title: `Equipment · ${APP_NAME}` }] }),
  component: EquipmentPage,
});

function EquipmentPage() {
  useDocumentTitle("facilities.equipment.title");
  const { locale, t } = useI18n();
  const q = useQuery({
    queryKey: facilityKeys.equipment(),
    queryFn: () => listFacilityEquipmentFn({ data: {} }),
  });
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;

  return (
    <ProtectedRoute permission="facilities.view" screenCode="SCR-FAC-04">
      <div className="space-y-6">
        <PageHeader title={t("facilities.equipment.title")} description={t("facilities.equipment.subtitle")} />
        <DataTable
          data={q.data ?? []}
          isLoading={q.isPending}
          emptyMessage={t("facilities.equipment.empty")}
          columns={[
            {
              accessorKey: "equipmentCode",
              header: t("facilities.equipment.col.code"),
              cell: ({ row }) => (
                <span dir="ltr" className="inline-block font-mono text-xs">
                  {row.original.equipmentCode}
                </span>
              ),
            },
            { accessorKey: "name", header: t("facilities.equipment.col.equipment") },
            { accessorKey: "categoryName", header: t("facilities.equipment.col.category") },
            { accessorKey: "facilityName", header: t("facilities.equipment.col.facility") },
            { accessorKey: "branchName", header: t("facilities.equipment.col.branch") },
            {
              accessorKey: "operationalStatus",
              header: t("facilities.equipment.col.status"),
              cell: ({ row }) => (
                <Badge variant="outline">
                  {formatStatusLabel(row.original.operationalStatus, locale, "facilities.equipment.status")}
                </Badge>
              ),
            },
          ]}
        />
      </div>
    </ProtectedRoute>
  );
}
