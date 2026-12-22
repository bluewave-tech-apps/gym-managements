import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { getErrorMessage } from "@/lib/errors";
import { listPermissionsFn, listRolesFn, setRolePermissionsFn } from "@/server/functions/rbac";

export const Route = createFileRoute("/_app/rbac/matrix")({
  head: () => ({ meta: [{ title: `Role-Permission Matrix · ${APP_NAME}` }] }),
  component: RoleMatrixPage,
});

function RoleMatrixPage() {
  const queryClient = useQueryClient();
  const rolesQuery = useQuery({ queryKey: ["rbac", "roles"], queryFn: () => listRolesFn({ data: {} }) });
  const permsQuery = useQuery({ queryKey: ["rbac", "permissions"], queryFn: () => listPermissionsFn() });
  const [busyRoleId, setBusyRoleId] = React.useState<string | null>(null);

  const updateMutation = useMutation({
    mutationFn: setRolePermissionsFn,
    onSuccess: async () => {
      toast.success("Role permissions updated");
      await queryClient.invalidateQueries({ queryKey: ["rbac", "roles"] });
      await queryClient.invalidateQueries({ queryKey: ["navigation"] });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
    onSettled: () => setBusyRoleId(null),
  });

  if (rolesQuery.isPending || permsQuery.isPending) return <Skeleton className="h-96 w-full" />;
  if (rolesQuery.isError) return <ErrorState error={rolesQuery.error} />;
  if (permsQuery.isError) return <ErrorState error={permsQuery.error} />;

  const roles = rolesQuery.data ?? [];
  const perms = permsQuery.data ?? [];

  const toggle = (roleId: string, currentIds: string[], permId: string, checked: boolean) => {
    const next = checked
      ? Array.from(new Set([...currentIds, permId]))
      : currentIds.filter((id) => id !== permId);
    setBusyRoleId(roleId);
    updateMutation.mutate({ data: { roleId, permissionIds: next } });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Role-Permission Matrix"
        description="System roles are read-only. Toggle permissions on organization custom roles."
      />
      <div className="overflow-x-auto rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="min-w-52">Permission</TableHead>
              {roles.map((r) => (
                <TableHead key={r.id} className="min-w-28 text-center">
                  <div className="flex flex-col items-center gap-1">
                    <span className="text-xs font-medium">{r.name}</span>
                    {r.isSystem ? <Badge variant="outline" className="text-[10px]">Locked</Badge> : null}
                  </div>
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {perms.map((p) => (
              <TableRow key={p.id}>
                <TableCell>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs">{p.code}</span>
                    {p.isSensitive ? <Badge variant="destructive" className="text-[10px]">Sensitive</Badge> : null}
                  </div>
                </TableCell>
                {roles.map((r) => {
                  const hasPerm = r.permissionIds.includes(p.id);
                  return (
                    <TableCell key={`${r.id}-${p.id}`} className="text-center">
                      <Switch
                        checked={hasPerm}
                        disabled={r.isSystem || busyRoleId === r.id}
                        aria-label={`${r.name} ${p.code}`}
                        onCheckedChange={(checked) => toggle(r.id, r.permissionIds, p.id, checked)}
                      />
                    </TableCell>
                  );
                })}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
