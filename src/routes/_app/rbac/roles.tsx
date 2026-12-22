import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { APP_NAME } from "@/config/app";
import { DataTable } from "@/components/shared/data-table";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { listRolesFn } from "@/server/functions/rbac";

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
  const query = useQuery({
    queryKey: ["rbac", "roles"],
    queryFn: () => listRolesFn({ data: {} }),
  });

  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  return (
    <div className="space-y-6">
      <PageHeader title="Roles" description="Platform system roles and organization-specific custom roles." />
      <DataTable columns={columns} data={query.data ?? []} isLoading={query.isPending} emptyMessage="No roles found." />
    </div>
  );
}
