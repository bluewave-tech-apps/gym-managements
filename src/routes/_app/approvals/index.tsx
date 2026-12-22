import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { APP_NAME } from "@/config/app";
import { DataTable } from "@/components/shared/data-table";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { listApprovalRequestsFn, type ApprovalRequestRow } from "@/server/functions/approvals";

export const Route = createFileRoute("/_app/approvals/")({
  head: () => ({ meta: [{ title: `Approval Inbox · ${APP_NAME}` }] }),
  component: ApprovalsInboxPage,
});

const columns: ColumnDef<ApprovalRequestRow>[] = [
  { accessorKey: "requestType", header: "Action", cell: ({ row }) => <span className="font-mono text-xs">{row.original.requestType}</span> },
  { accessorKey: "entityType", header: "Entity" },
  { accessorKey: "requestedByName", header: "Requested By" },
  { accessorKey: "branchName", header: "Branch", cell: ({ row }) => row.original.branchName ?? "Org-wide" },
  {
    id: "level",
    header: "Level",
    cell: ({ row }) => `${row.original.currentLevel} / ${row.original.requiredLevels}`,
  },
  {
    accessorKey: "status",
    header: "Approval",
    cell: ({ row }) => <Badge variant={row.original.status === "approved" ? "default" : row.original.status === "rejected" ? "destructive" : "secondary"} className="capitalize">{row.original.status.replace("_", " ")}</Badge>,
  },
  {
    accessorKey: "executionStatus",
    header: "Execution",
    cell: ({ row }) => <Badge variant={row.original.executionStatus === "executed" ? "default" : row.original.executionStatus === "execution_failed" ? "destructive" : "outline"} className="capitalize">{row.original.executionStatus.replace("_", " ")}</Badge>,
  },
];

function ApprovalsInboxPage() {
  const query = useQuery({
    queryKey: ["approvals", "list"],
    queryFn: () => listApprovalRequestsFn({ data: { page: 1, pageSize: 50 } }),
  });

  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  return (
    <div className="space-y-6">
      <PageHeader title="Approval Inbox" description="Maker-checker requests with decoupled approval and execution status." />
      <DataTable columns={columns} data={query.data ?? []} isLoading={query.isPending} emptyMessage="No approval requests found." />
    </div>
  );
}
