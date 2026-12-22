import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { APP_NAME } from "@/config/app";
import { DataTable } from "@/components/shared/data-table";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { listAuditLogsFn, type AuditLogRow } from "@/server/functions/audit";

export const Route = createFileRoute("/_app/audit/")({
  head: () => ({ meta: [{ title: `Audit Log Explorer · ${APP_NAME}` }] }),
  component: AuditLogsPage,
});

const columns: ColumnDef<AuditLogRow>[] = [
  { accessorKey: "createdAt", header: "Timestamp", cell: ({ row }) => new Date(row.original.createdAt).toLocaleString() },
  { accessorKey: "actorName", header: "Actor" },
  { accessorKey: "action", header: "Action", cell: ({ row }) => <span className="font-mono text-xs">{row.original.action}</span> },
  { accessorKey: "entityType", header: "Entity" },
  { accessorKey: "changeCount", header: "Diffs" },
  { accessorKey: "source", header: "Source", cell: ({ row }) => <Badge variant="outline">{row.original.source}</Badge> },
];

function AuditLogsPage() {
  const query = useQuery({
    queryKey: ["audit", "list"],
    queryFn: () => listAuditLogsFn({ data: { page: 1, pageSize: 50, permissionOnly: false } }),
  });

  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  return (
    <div className="space-y-6">
      <PageHeader title="Audit Log Explorer" description="Immutable business change history with redacted field diffs." />
      <DataTable columns={columns} data={query.data?.items ?? []} isLoading={query.isPending} emptyMessage="No audit logs recorded yet." />
    </div>
  );
}
