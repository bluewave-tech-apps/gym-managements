import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { APP_NAME } from "@/config/app";
import { DataTable } from "@/components/shared/data-table";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { listPermissionsFn } from "@/server/functions/rbac";

export const Route = createFileRoute("/_app/rbac/permissions")({
  head: () => ({ meta: [{ title: `Permission Catalog · ${APP_NAME}` }] }),
  component: PermissionsPage,
});

interface PermRow {
  id: string;
  code: string;
  moduleName: string;
  action: string;
  description: string | null;
  isSensitive: boolean;
}

const columns: ColumnDef<PermRow>[] = [
  { accessorKey: "moduleName", header: "Module" },
  { accessorKey: "code", header: "Code", cell: ({ row }) => <span className="font-mono text-xs">{row.original.code}</span> },
  { accessorKey: "description", header: "Description", cell: ({ row }) => row.original.description ?? "—" },
  {
    accessorKey: "isSensitive",
    header: "Sensitivity",
    cell: ({ row }) => (
      <Badge variant={row.original.isSensitive ? "destructive" : "outline"}>
        {row.original.isSensitive ? "Sensitive" : "Standard"}
      </Badge>
    ),
  },
];

function PermissionsPage() {
  const query = useQuery({
    queryKey: ["rbac", "permissions"],
    queryFn: () => listPermissionsFn(),
  });

  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  return (
    <div className="space-y-6">
      <PageHeader title="Permission Catalog" description="Canonical module permissions powering hybrid RBAC." />
      <DataTable columns={columns} data={query.data ?? []} isLoading={query.isPending} emptyMessage="No permissions found." />
    </div>
  );
}
