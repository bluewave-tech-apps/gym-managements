import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { PermissionGuard, ProtectedRoute } from "@/components/auth/permission-guard";
import { DataTable } from "@/components/shared/data-table";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createCustomRoleSchema } from "@/features/rbac/schemas";
import { getErrorMessage } from "@/lib/errors";
import { createCustomRoleFn, listRolesFn } from "@/server/functions/rbac";

export const Route = createFileRoute("/_app/rbac/roles")({
  head: () => ({ meta: [{ title: `Roles · ${APP_NAME}` }] }),
  component: RolesPage,
});

interface RoleRow {
  id: string;
  code: string;
  name: string;
  roleType: string;
  isSystem: boolean;
  permissionIds: string[];
  assignedUsersCount: number;
}

const columns: ColumnDef<RoleRow>[] = [
  { accessorKey: "name", header: "Role" },
  { accessorKey: "code", header: "Code", cell: ({ row }) => <span className="font-mono text-xs">{row.original.code}</span> },
  {
    accessorKey: "roleType",
    header: "Type",
    cell: ({ row }) => (
      <Badge variant={row.original.isSystem ? "default" : "secondary"} className="capitalize">
        {row.original.isSystem ? "System (locked)" : "Custom"}
      </Badge>
    ),
  },
  { id: "perms", header: "Permissions", cell: ({ row }) => row.original.permissionIds.length },
  { accessorKey: "assignedUsersCount", header: "Assigned Users" },
];

function RolesPage() {
  const queryClient = useQueryClient();
  const [open, setOpen] = React.useState(false);
  const [code, setCode] = React.useState("");
  const [name, setName] = React.useState("");
  const [description, setDescription] = React.useState("");

  const query = useQuery({
    queryKey: ["rbac", "roles"],
    queryFn: () => listRolesFn({ data: {} }),
  });

  const createMutation = useMutation({
    mutationFn: createCustomRoleFn,
    onSuccess: async () => {
      toast.success("Custom role created");
      setOpen(false);
      setCode("");
      setName("");
      setDescription("");
      await queryClient.invalidateQueries({ queryKey: ["rbac", "roles"] });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = createCustomRoleSchema.safeParse({
      code,
      name,
      description: description || undefined,
      permissionIds: [],
    });
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message ?? "Check role fields.");
      return;
    }
    createMutation.mutate({ data: parsed.data });
  };

  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  return (
    <ProtectedRoute permission="roles.view" screenCode="SCR-RBAC-01">
    <div className="space-y-6">
      <PageHeader
        title="Roles"
        description="Platform system roles (immutable) and organization-specific custom roles."
        actions={
          <PermissionGuard permission="roles.manage">
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
              <Button size="sm">
                <Plus className="size-4" aria-hidden="true" />
                New custom role
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Create custom role</DialogTitle>
                <DialogDescription>Scoped strictly to your organization. Assign permissions in the Matrix.</DialogDescription>
              </DialogHeader>
              <form onSubmit={handleCreate} className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="role-code">Code</Label>
                  <Input id="role-code" placeholder="shift_supervisor" value={code} onChange={(e) => setCode(e.target.value.toLowerCase())} required />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="role-name">Display name</Label>
                  <Input id="role-name" placeholder="Shift Supervisor" value={name} onChange={(e) => setName(e.target.value)} required />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="role-desc">Description</Label>
                  <Input id="role-desc" placeholder="Optional description" value={description} onChange={(e) => setDescription(e.target.value)} />
                </div>
                <DialogFooter>
                  <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
                  <Button type="submit" disabled={createMutation.isPending}>
                    {createMutation.isPending ? "Creating…" : "Create role"}
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
          </PermissionGuard>
        }
      />
      <DataTable columns={columns} data={query.data ?? []} isLoading={query.isPending} emptyMessage="No roles found." />
    </div>
    </ProtectedRoute>
  );
}
