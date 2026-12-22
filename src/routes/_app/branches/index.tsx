import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { APP_NAME } from "@/config/app";
import { DataTable } from "@/components/shared/data-table";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { listBranchesFn, type BranchRow } from "@/server/functions/organization";

export const Route = createFileRoute("/_app/branches/")({
  head: () => ({ meta: [{ title: `Branches · ${APP_NAME}` }] }),
  component: BranchesPage,
});

const columns: ColumnDef<BranchRow>[] = [
  { accessorKey: "branchCode", header: "Code" },
  { accessorKey: "name", header: "Branch Name" },
  { accessorKey: "city", header: "City", cell: ({ row }) => row.original.city ?? "—" },
  { accessorKey: "timezone", header: "Timezone" },
  {
    accessorKey: "status",
    header: "Status",
    cell: ({ row }) => (
      <Badge variant={row.original.status === "active" ? "default" : "secondary"} className="capitalize">
        {row.original.status}
      </Badge>
    ),
  },
];

function BranchesPage() {
  const query = useQuery({
    queryKey: ["branches", "list"],
    queryFn: () => listBranchesFn({ data: { page: 1, pageSize: 50 } }),
  });

  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  return (
    <div className="space-y-6">
      <PageHeader title="Branches" description="Manage physical gym locations in your organization." />
      <DataTable
        columns={columns}
        data={query.data?.items ?? []}
        isLoading={query.isPending}
        emptyMessage="No branches found."
      />
    </div>
  );
}
