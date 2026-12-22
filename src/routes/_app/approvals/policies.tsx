import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { APP_NAME } from "@/config/app";
import { DataTable } from "@/components/shared/data-table";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { listApprovalPoliciesFn } from "@/server/functions/approvals";

export const Route = createFileRoute("/_app/approvals/policies")({
  head: () => ({ meta: [{ title: `Approval Policies · ${APP_NAME}` }] }),
  component: ApprovalPoliciesPage,
});

interface PolicyRow {
  id: string;
  actionCode: string;
  requiredRoleName: string | null;
  requiredPermissionCode: string | null;
  approvalLevels: number;
  isActive: boolean;
}

const columns: ColumnDef<PolicyRow>[] = [
  { accessorKey: "actionCode", header: "Action Code", cell: ({ row }) => <span className="font-mono text-xs">{row.original.actionCode}</span> },
  { accessorKey: "requiredRoleName", header: "Required Role", cell: ({ row }) => row.original.requiredRoleName ?? "—" },
  { accessorKey: "requiredPermissionCode", header: "Required Permission", cell: ({ row }) => row.original.requiredPermissionCode ? <span className="font-mono text-xs">{row.original.requiredPermissionCode}</span> : "—" },
  { accessorKey: "approvalLevels", header: "Levels" },
  {
    accessorKey: "isActive",
    header: "Status",
    cell: ({ row }) => <Badge variant={row.original.isActive ? "default" : "secondary"}>{row.original.isActive ? "Active" : "Inactive"}</Badge>,
  },
];

function ApprovalPoliciesPage() {
  const query = useQuery({
    queryKey: ["approvals", "policies"],
    queryFn: () => listApprovalPoliciesFn({ data: {} }),
  });

  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  return (
    <div className="space-y-6">
      <PageHeader title="Approval Policies" description="Configure approval levels and authorized approvers per action." />
      <DataTable columns={columns} data={query.data ?? []} isLoading={query.isPending} emptyMessage="No approval policies configured." />
    </div>
  );
}
