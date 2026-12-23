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
import { classKeys } from "@/lib/query-keys";
import { listClassesFn } from "@/server/functions/classes";

export const Route = createFileRoute("/_app/classes/")({
  head: () => ({ meta: [{ title: `Classes · ${APP_NAME}` }] }),
  component: ClassesPage,
});

function ClassesPage() {
  const q = useQuery({ queryKey: classKeys.list(), queryFn: () => listClassesFn({ data: {} }) });
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;

  return (
    <ProtectedRoute permission="classes.view" screenCode="SCR-CLS-01">
      <div className="space-y-6">
        <PageHeader
          title="Classes"
          description="Class templates defining duration, capacity, category, and facility requirements."
          actions={
            <PermissionGuard permission="classes.create">
              <Button asChild size="sm">
                <Link to="/classes/new">
                  <Plus className="size-4" aria-hidden="true" />
                  New class
                </Link>
              </Button>
            </PermissionGuard>
          }
        />
        <DataTable
          data={q.data ?? []}
          isLoading={q.isPending}
          emptyMessage="No classes created yet."
          columns={[
            { accessorKey: "code", header: "Code" },
            {
              accessorKey: "name",
              header: "Class",
              cell: ({ row }) => (
                <Link to="/classes/$classId" params={{ classId: row.original.id }} className="font-medium hover:underline">
                  {row.original.name}
                </Link>
              ),
            },
            { accessorKey: "programName", header: "Program" },
            { accessorKey: "categoryName", header: "Category" },
            { accessorKey: "durationMinutes", header: "Duration (min)" },
            { accessorKey: "maxCapacity", header: "Max Cap" },
            {
              accessorKey: "requiresFacility",
              header: "Room Req.",
              cell: ({ row }) => (row.original.requiresFacility ? "Yes" : "No"),
            },
            { accessorKey: "status", header: "Status", cell: ({ row }) => <Badge variant="outline" className="capitalize">{row.original.status}</Badge> },
          ]}
        />
      </div>
    </ProtectedRoute>
  );
}
