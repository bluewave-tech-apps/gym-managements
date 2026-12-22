import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { APP_NAME } from "@/config/app";
import { DataTable } from "@/components/shared/data-table";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { getEffectivePermissionsTraceFn } from "@/server/functions/rbac";

export const Route = createFileRoute("/_app/rbac/effective")({
  head: () => ({ meta: [{ title: `Effective Permissions · ${APP_NAME}` }] }),
  component: EffectivePermissionsPage,
});

interface TraceRow {
  code: string;
  isSensitive: boolean;
  allowed: boolean;
  source: string;
  reason: string;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const columns: ColumnDef<TraceRow>[] = [
  { accessorKey: "code", header: "Permission", cell: ({ row }) => <span className="font-mono text-xs">{row.original.code}</span> },
  {
    accessorKey: "allowed",
    header: "Decision",
    cell: ({ row }) => (
      <Badge variant={row.original.allowed ? "default" : "destructive"}>
        {row.original.allowed ? "Allow" : "Deny"}
      </Badge>
    ),
  },
  { accessorKey: "source", header: "Source", cell: ({ row }) => <span className="font-mono text-xs">{row.original.source}</span> },
  { accessorKey: "reason", header: "Explanation" },
];

function EffectivePermissionsPage() {
  const [userIdInput, setUserIdInput] = React.useState("");
  const [branchIdInput, setBranchIdInput] = React.useState("");
  const [submitted, setSubmitted] = React.useState<{ userId: string; branchId: string | null } | null>(null);

  const query = useQuery({
    queryKey: ["rbac", "effective", submitted],
    queryFn: () =>
      getEffectivePermissionsTraceFn({
        data: { userId: submitted!.userId, branchId: submitted!.branchId },
      }),
    enabled: Boolean(submitted),
  });

  const handleInspect = (e: React.FormEvent) => {
    e.preventDefault();
    if (!UUID_RE.test(userIdInput.trim())) return;
    setSubmitted({
      userId: userIdInput.trim(),
      branchId: UUID_RE.test(branchIdInput.trim()) ? branchIdInput.trim() : null,
    });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Effective Permission Viewer"
        description="Trace the 9-step RBAC decision precedence for any user and optional branch."
      />
      <form onSubmit={handleInspect} className="flex flex-wrap items-end gap-3 rounded-md border p-4">
        <div className="min-w-72 flex-1 space-y-1.5">
          <Label htmlFor="eff-user">User ID (UUID)</Label>
          <Input id="eff-user" placeholder="00000000-0000-0000-0000-000000000000" value={userIdInput} onChange={(e) => setUserIdInput(e.target.value)} required />
        </div>
        <div className="min-w-72 flex-1 space-y-1.5">
          <Label htmlFor="eff-branch">Branch ID (optional UUID)</Label>
          <Input id="eff-branch" placeholder="Leave blank for org-wide check" value={branchIdInput} onChange={(e) => setBranchIdInput(e.target.value)} />
        </div>
        <Button type="submit">Inspect</Button>
      </form>
      {query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : (
        <DataTable
          columns={columns}
          data={query.data ?? []}
          isLoading={query.isFetching}
          emptyMessage="Enter a User ID above to inspect effective permissions."
        />
      )}
    </div>
  );
}
