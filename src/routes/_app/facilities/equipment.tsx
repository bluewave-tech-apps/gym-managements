import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { APP_NAME } from "@/config/app";
import { ProtectedRoute } from "@/components/auth/permission-guard";
import { DataTable } from "@/components/shared/data-table";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { facilityKeys } from "@/lib/query-keys";
import { listFacilityEquipmentFn } from "@/server/functions/facilities";

export const Route = createFileRoute("/_app/facilities/equipment")({
  head: () => ({ meta: [{ title: `Equipment · ${APP_NAME}` }] }),
  component: EquipmentPage,
});

function EquipmentPage() {
  const q = useQuery({
    queryKey: facilityKeys.equipment(),
    queryFn: () => listFacilityEquipmentFn({ data: {} }),
  });
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;

  return (
    <ProtectedRoute permission="facilities.view" screenCode="SCR-FAC-04">
      <div className="space-y-6">
        <PageHeader title="Equipment Inventory" description="Operational equipment tracked for class compatibility checks." />
        <DataTable
          data={q.data ?? []}
          isLoading={q.isPending}
          emptyMessage="No equipment records yet."
          columns={[
            { accessorKey: "equipmentCode", header: "Code" },
            { accessorKey: "name", header: "Equipment" },
            { accessorKey: "categoryName", header: "Category" },
            { accessorKey: "facilityName", header: "Facility" },
            { accessorKey: "branchName", header: "Branch" },
            { accessorKey: "operationalStatus", header: "Status", cell: ({ row }) => <Badge variant="outline" className="capitalize">{row.original.operationalStatus.replace("_", " ")}</Badge> },
          ]}
        />
      </div>
    </ProtectedRoute>
  );
}
