import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { APP_NAME } from "@/config/app";
import { DataTable } from "@/components/shared/data-table";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { listSecurityEventsFn, type SecurityEventRow } from "@/server/functions/audit";

export const Route = createFileRoute("/_app/security/events")({
  head: () => ({ meta: [{ title: `Security Events · ${APP_NAME}` }] }),
  component: SecurityEventsPage,
});

const columns: ColumnDef<SecurityEventRow>[] = [
  { accessorKey: "createdAt", header: "Timestamp", cell: ({ row }) => new Date(row.original.createdAt).toLocaleString() },
  { accessorKey: "eventType", header: "Event", cell: ({ row }) => <span className="font-mono text-xs">{row.original.eventType}</span> },
  {
    accessorKey: "severity",
    header: "Severity",
    cell: ({ row }) => (
      <Badge
        variant={row.original.severity === "critical" || row.original.severity === "high" ? "destructive" : "secondary"}
        className="capitalize"
      >
        {row.original.severity}
      </Badge>
    ),
  },
  { accessorKey: "actorName", header: "Actor" },
  { accessorKey: "targetName", header: "Target", cell: ({ row }) => row.original.targetName ?? "—" },
];

function SecurityEventsPage() {
  const query = useQuery({
    queryKey: ["security", "events"],
    queryFn: () => listSecurityEventsFn({ data: { page: 1, pageSize: 50, suspiciousOnly: false } }),
  });

  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  return (
    <div className="space-y-6">
      <PageHeader title="Security Events" description="Authentication, authorization, MFA, and administrative security telemetry." />
      <DataTable columns={columns} data={query.data?.items ?? []} isLoading={query.isPending} emptyMessage="No security events recorded." />
    </div>
  );
}
