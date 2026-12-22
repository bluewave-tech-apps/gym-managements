import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { APP_NAME } from "@/config/app";
import { DataTable } from "@/components/shared/data-table";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { listMembersFn, type MemberRow } from "@/server/functions/members";

export const Route = createFileRoute("/_app/members/")({
  head: () => ({ meta: [{ title: `Members · ${APP_NAME}` }] }),
  component: MembersPage,
});

const columns: ColumnDef<MemberRow>[] = [
  { accessorKey: "memberNumber", header: "Member #" },
  { accessorKey: "fullName", header: "Name" },
  {
    accessorKey: "hasAuthAccount",
    header: "Auth Account",
    cell: ({ row }) => (
      <Badge variant={row.original.hasAuthAccount ? "outline" : "secondary"}>
        {row.original.hasAuthAccount ? "Linked" : "Pending"}
      </Badge>
    ),
  },
  {
    accessorKey: "status",
    header: "Status",
    cell: ({ row }) => (
      <Badge variant={row.original.status === "active" ? "default" : "secondary"} className="capitalize">
        {row.original.status}
      </Badge>
    ),
  },
];

function MembersPage() {
  const query = useQuery({
    queryKey: ["members", "list"],
    queryFn: () => listMembersFn({ data: { page: 1, pageSize: 50 } }),
  });

  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  return (
    <div className="space-y-6">
      <PageHeader title="Members" description="Manage gym member profiles and account verification status." />
      <DataTable columns={columns} data={query.data?.items ?? []} isLoading={query.isPending} emptyMessage="No members found." />
    </div>
  );
}
