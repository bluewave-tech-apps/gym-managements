import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { APP_NAME } from "@/config/app";
import { DataTable } from "@/components/shared/data-table";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { listAuditLogsFn, type AuditLogRow } from "@/server/functions/audit";

export const Route = createFileRoute("/_app/audit/permissions")({
  head: () => ({ meta: [{ title: `Permission Change History · ${APP_NAME}` }] }),
  component: PermissionAuditPage,
});

const columns: ColumnDef<AuditLogRow>[] = [
  { accessorKey: "createdAt", header: "Timestamp", cell: ({ row }) => new Date(row.original.createdAt).toLocaleString() },
  { accessorKey: "actorName", header: "Actor" },
  { accessorKey: "action", header: "Action", cell: ({ row }) => <span className="font-mono text-xs">{row.original.action}</span> },
  { accessorKey: "entityType", header: "Target" },
];

function PermissionAuditPage() {
  const query = useQuery({
    queryKey: ["audit", "permissions"],
    queryFn: () => listAuditLogsFn({ data: { page: 1, pageSize: 50, permissionOnly: true } }),
  });

  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  return (
    <div className="space-y-6">
      <PageHeader title="Permission Change History" description="All role, assignment, and override changes." />
      <DataTable columns={columns} data={query.data?.items ?? []} isLoading={query.isPending} emptyMessage="No permission changes recorded yet." />
    </div>
  );
}
