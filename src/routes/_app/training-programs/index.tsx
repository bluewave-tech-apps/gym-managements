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
import { programKeys } from "@/lib/query-keys";
import { listTrainingProgramsFn } from "@/server/functions/training-programs";

export const Route = createFileRoute("/_app/training-programs/")({
  head: () => ({ meta: [{ title: `Training Programs · ${APP_NAME}` }] }),
  component: ProgramsPage,
});

function ProgramsPage() {
  const q = useQuery({ queryKey: programKeys.list(), queryFn: () => listTrainingProgramsFn({ data: {} }) });
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;

  return (
    <ProtectedRoute permission="training_programs.view" screenCode="SCR-PRG-01">
      <div className="space-y-6">
        <PageHeader
          title="Training Programs"
          description="Parent program catalog defining categories, levels, and trainer qualifications."
          actions={
            <PermissionGuard permission="training_programs.create">
              <Button asChild size="sm">
                <Link to="/training-programs/new">
                  <Plus className="size-4" aria-hidden="true" />
                  New program
                </Link>
              </Button>
            </PermissionGuard>
          }
        />
        <DataTable
          data={q.data ?? []}
          isLoading={q.isPending}
          emptyMessage="No training programs created yet."
          columns={[
            { accessorKey: "code", header: "Code" },
            {
              accessorKey: "name",
              header: "Program",
              cell: ({ row }) => (
                <Link to="/training-programs/$programId" params={{ programId: row.original.id }} className="font-medium hover:underline">
                  {row.original.name}
                </Link>
              ),
            },
            { accessorKey: "categoryName", header: "Category" },
            { accessorKey: "levelName", header: "Level", cell: ({ row }) => row.original.levelName ?? "—" },
            { accessorKey: "classCount", header: "Classes" },
            { accessorKey: "status", header: "Status", cell: ({ row }) => <Badge variant="outline" className="capitalize">{row.original.status}</Badge> },
          ]}
        />
      </div>
    </ProtectedRoute>
  );
}
