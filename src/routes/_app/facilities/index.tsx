import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Plus } from "lucide-react";
import { APP_NAME } from "@/config/app";
import { PermissionGuard, ProtectedRoute } from "@/components/auth/permission-guard";
import { DataTable } from "@/components/shared/data-table";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { facilityKeys } from "@/lib/query-keys";
import { listFacilitiesFn } from "@/server/functions/facilities";

export const Route = createFileRoute("/_app/facilities/")({
  head: () => ({ meta: [{ title: `Facilities · ${APP_NAME}` }] }),
  component: FacilitiesPage,
});

function FacilitiesPage() {
  const query = useQuery({
    queryKey: facilityKeys.list(),
    queryFn: () => listFacilitiesFn({ data: {} }),
  });

  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  return (
    <ProtectedRoute permission="facilities.view" screenCode="SCR-FAC-01">
      <div className="space-y-6">
        <PageHeader
          title="Facilities & Rooms"
          description="Manage studios, rooms, courts, and zones available for class scheduling."
          actions={
            <PermissionGuard permission="facilities.create">
              <Button asChild size="sm">
                <Link to="/facilities/new">
                  <Plus className="size-4" aria-hidden="true" />
                  New facility
                </Link>
              </Button>
            </PermissionGuard>
          }
        />
        <DataTable
          data={query.data ?? []}
          isLoading={query.isPending}
          emptyMessage="No facilities created yet."
          columns={[
            { accessorKey: "code", header: "Code" },
            {
              accessorKey: "name",
              header: "Facility",
              cell: ({ row }) => (
                <Link
                  to="/facilities/$facilityId"
                  params={{ facilityId: row.original.id }}
                  className="font-medium underline-offset-4 hover:underline"
                >
                  {row.original.name}
                </Link>
              ),
            },
            { accessorKey: "branchName", header: "Branch" },
            { accessorKey: "facilityTypeName", header: "Type" },
            { accessorKey: "capacity", header: "Capacity" },
            {
              accessorKey: "status",
              header: "Status",
              cell: ({ row }) => (
                <Badge variant={row.original.status === "active" ? "default" : "secondary"} className="capitalize">
                  {row.original.status}
                </Badge>
              ),
            },
          ]}
        />
      </div>
    </ProtectedRoute>
  );
}
