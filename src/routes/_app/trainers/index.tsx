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
import { trainerKeys } from "@/lib/query-keys";
import { listTrainersDetailedFn } from "@/server/functions/trainers-admin";

export const Route = createFileRoute("/_app/trainers/")({
  head: () => ({ meta: [{ title: `Trainers · ${APP_NAME}` }] }),
  component: TrainersPage,
});

function TrainersPage() {
  const query = useQuery({
    queryKey: trainerKeys.list(),
    queryFn: () => listTrainersDetailedFn({ data: {} }),
  });

  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  return (
    <ProtectedRoute permission="trainers.view" screenCode="SCR-TRN-01">
      <div className="space-y-6">
        <PageHeader
          title="Trainers"
          description="Manage trainer profiles, branch assignments, availability, and qualifications."
          actions={
            <PermissionGuard permission="trainers.create">
              <Button asChild size="sm">
                <Link to="/trainers/new">
                  <Plus className="size-4" aria-hidden="true" />
                  New trainer
                </Link>
              </Button>
            </PermissionGuard>
          }
        />
        <DataTable
          data={query.data ?? []}
          isLoading={query.isPending}
          emptyMessage="No trainers found."
          columns={[
            {
              accessorKey: "name",
              header: "Trainer",
              cell: ({ row }) => (
                <Link
                  to="/trainers/$trainerId"
                  params={{ trainerId: row.original.id }}
                  className="font-medium underline-offset-4 hover:underline"
                >
                  {row.original.name}
                </Link>
              ),
            },
            { accessorKey: "specialization", header: "Specialization", cell: ({ row }) => row.original.specialization ?? "—" },
            {
              id: "branches",
              header: "Branches",
              cell: ({ row }) =>
                row.original.branches.length > 0
                  ? row.original.branches.map((b) => b.branchName).join(", ")
                  : "—",
            },
            {
              id: "quals",
              header: "Qualifications",
              cell: ({ row }) => row.original.qualifications.length,
            },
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
