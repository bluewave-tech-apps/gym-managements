import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { APP_NAME } from "@/config/app";
import { ProtectedRoute } from "@/components/auth/permission-guard";
import { DataTable } from "@/components/shared/data-table";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { facilityKeys } from "@/lib/query-keys";
import { listMaintenanceFn } from "@/server/functions/facilities";

export const Route = createFileRoute("/_app/facilities/maintenance")({
  head: () => ({ meta: [{ title: `Maintenance · ${APP_NAME}` }] }),
  component: MaintenancePage,
});

function MaintenancePage() {
  const q = useQuery({
    queryKey: facilityKeys.maintenance(),
    queryFn: () => listMaintenanceFn({ data: {} }),
  });
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;

  return (
    <ProtectedRoute permission="facilities.manage_maintenance" screenCode="SCR-FAC-05">
      <div className="space-y-6">
        <PageHeader title="Maintenance Queue" description="Facility and equipment maintenance windows impacting class scheduling." />
        <DataTable
          data={q.data ?? []}
          isLoading={q.isPending}
          emptyMessage="No maintenance records."
          columns={[
            { accessorKey: "title", header: "Title" },
            { accessorKey: "branchName", header: "Branch" },
            { accessorKey: "facilityName", header: "Facility", cell: ({ row }) => row.original.facilityName ?? "—" },
            { accessorKey: "priority", header: "Priority", cell: ({ row }) => <Badge variant="outline" className="capitalize">{row.original.priority}</Badge> },
            { accessorKey: "status", header: "Status", cell: ({ row }) => <Badge variant="secondary" className="capitalize">{row.original.status.replace("_", " ")}</Badge> },
            { accessorKey: "startsAt", header: "Starts" },
          ]}
        />
      </div>
    </ProtectedRoute>
  );
}
