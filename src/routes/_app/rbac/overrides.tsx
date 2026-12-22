import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { DataTable } from "@/components/shared/data-table";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { getErrorMessage } from "@/lib/errors";
import { listPermissionOverridesFn, revokePermissionOverrideFn } from "@/server/functions/rbac";

export const Route = createFileRoute("/_app/rbac/overrides")({
  head: () => ({ meta: [{ title: `Permission Overrides · ${APP_NAME}` }] }),
  component: PermissionOverridesPage,
});

interface OverrideRow {
  id: string;
  userName: string;
  userEmail: string;
  permissionCode: string;
  effect: string;
  scopeType: string;
  branchName: string | null;
  reason: string;
  expiresAt: string | null;
}

function PermissionOverridesPage() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ["rbac", "overrides"],
    queryFn: () => listPermissionOverridesFn({ data: {} }),
  });

  const revoke = useMutation({
    mutationFn: revokePermissionOverrideFn,
    onSuccess: async () => {
      toast.success("Override revoked");
      await queryClient.invalidateQueries({ queryKey: ["rbac", "overrides"] });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const columns: ColumnDef<OverrideRow>[] = [
    { accessorKey: "userName", header: "User" },
    { accessorKey: "permissionCode", header: "Permission", cell: ({ row }) => <span className="font-mono text-xs">{row.original.permissionCode}</span> },
    {
      accessorKey: "effect",
      header: "Effect",
      cell: ({ row }) => (
        <Badge variant={row.original.effect === "deny" ? "destructive" : "default"} className="uppercase">
          {row.original.effect}
        </Badge>
      ),
    },
    { accessorKey: "scopeType", header: "Scope", cell: ({ row }) => row.original.branchName ?? "Organization" },
    { accessorKey: "reason", header: "Reason" },
    {
      id: "actions",
      header: "Actions",
      cell: ({ row }) => (
        <Button
          size="sm"
          variant="outline"
          disabled={revoke.isPending}
          onClick={() => revoke.mutate({ data: { assignmentId: row.original.id } })}
        >
          Revoke
        </Button>
      ),
    },
  ];

  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Permission Overrides"
        description="Explicit grant/deny overrides. Deny always wins across scopes; grants never bypass suspension or isolation."
      />
      <DataTable columns={columns} data={query.data ?? []} isLoading={query.isPending} emptyMessage="No active permission overrides." />
    </div>
  );
}
