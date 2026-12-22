import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { APP_NAME } from "@/config/app";
import { DataTable } from "@/components/shared/data-table";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { listSecurityEventsFn, type SecurityEventRow } from "@/server/functions/audit";

export const Route = createFileRoute("/_app/security/suspicious")({
  head: () => ({ meta: [{ title: `Suspicious Activity · ${APP_NAME}` }] }),
  component: SuspiciousActivityPage,
});

const columns: ColumnDef<SecurityEventRow>[] = [
  { accessorKey: "createdAt", header: "Timestamp", cell: ({ row }) => new Date(row.original.createdAt).toLocaleString() },
  { accessorKey: "eventType", header: "Event", cell: ({ row }) => <span className="font-mono text-xs">{row.original.eventType}</span> },
  { accessorKey: "severity", header: "Severity", cell: ({ row }) => <Badge variant="destructive" className="capitalize">{row.original.severity}</Badge> },
  { accessorKey: "actorName", header: "Actor" },
];

function SuspiciousActivityPage() {
  const query = useQuery({
    queryKey: ["security", "suspicious"],
    queryFn: () => listSecurityEventsFn({ data: { page: 1, pageSize: 50, suspiciousOnly: true } }),
  });

  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  return (
    <div className="space-y-6">
      <PageHeader title="Suspicious Activity" description="High/critical events, escalation attempts, self-approval blocks, and invitation abuse." />
      <DataTable columns={columns} data={query.data?.items ?? []} isLoading={query.isPending} emptyMessage="No suspicious activity detected." />
    </div>
  );
}
