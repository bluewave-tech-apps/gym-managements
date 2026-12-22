import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { Plus, Search } from "lucide-react";
import { APP_NAME } from "@/config/app";
import { PermissionGuard, ProtectedRoute } from "@/components/auth/permission-guard";
import { DataTable } from "@/components/shared/data-table";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useAuthorization } from "@/hooks/use-permission";
import { membersListQueryOptions, type MemberListParams } from "@/features/members/queries";
import type { MemberRow } from "@/server/functions/members";

export const Route = createFileRoute("/_app/members/")({
  head: () => ({ meta: [{ title: `Members · ${APP_NAME}` }] }),
  component: MembersPage,
});

const STATUS_VARIANT: Record<string, "default" | "secondary" | "destructive" | "outline"> = {
  active: "default",
  pending: "secondary",
  inactive: "outline",
  suspended: "destructive",
  blocked: "destructive",
  archived: "outline",
};

const columns: ColumnDef<MemberRow>[] = [
  {
    accessorKey: "memberNumber",
    header: "Member Code",
    cell: ({ row }) => (
      <Link
        to="/members/$memberId"
        params={{ memberId: row.original.id }}
        className="font-mono text-xs font-medium text-primary hover:underline"
      >
        {row.original.memberNumber}
      </Link>
    ),
  },
  {
    accessorKey: "fullName",
    header: "Name",
    cell: ({ row }) => (
      <Link
        to="/members/$memberId"
        params={{ memberId: row.original.id }}
        className="font-medium hover:underline"
      >
        {row.original.fullName}
      </Link>
    ),
  },
  {
    accessorKey: "primaryPhone",
    header: "Phone",
    cell: ({ row }) => row.original.primaryPhone ?? "—",
  },
  {
    accessorKey: "registrationBranchName",
    header: "Branch",
    cell: ({ row }) => row.original.registrationBranchName ?? "—",
  },
  {
    accessorKey: "status",
    header: "Status",
    cell: ({ row }) => (
      <Badge variant={STATUS_VARIANT[row.original.status] ?? "secondary"} className="capitalize">
        {row.original.status}
      </Badge>
    ),
  },
];

function MembersPage() {
  const auth = useAuthorization();
  const [searchInput, setSearchInput] = React.useState("");
  const [query, setQuery] = React.useState("");
  const [status, setStatus] = React.useState<MemberListParams["status"]>(undefined);
  const [branchId, setBranchId] = React.useState<string>("all");
  const [page, setPage] = React.useState(1);

  const membersQuery = useQuery(
    membersListQueryOptions({
      branchId: branchId === "all" ? null : branchId,
      query: query || undefined,
      status,
      page,
      pageSize: 25,
    }),
  );

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    setQuery(searchInput.trim());
  };

  if (membersQuery.isError) {
    return <ErrorState error={membersQuery.error} onRetry={() => void membersQuery.refetch()} />;
  }

  const pagination = membersQuery.data?.pagination;

  return (
    <ProtectedRoute permission="members.view" screenCode="SCR-MEM-01">
      <div className="space-y-6">
        <PageHeader
          title="Members"
          description="Register walk-in or portal members, search by code/name/phone/national ID, and manage profiles."
          actions={
            <PermissionGuard permission="members.create">
              <Button asChild size="sm">
                <Link to="/members/new">
                  <Plus className="size-4" aria-hidden="true" />
                  Register Member
                </Link>
              </Button>
            </PermissionGuard>
          }
        />

        <div className="flex flex-wrap items-center gap-3">
          <form onSubmit={handleSearch} className="flex flex-1 min-w-[240px] max-w-md items-center gap-2">
            <Input
              placeholder="Search code, name, phone, email, national ID…"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
            />
            <Button type="submit" size="sm" variant="secondary">
              <Search className="size-4" aria-hidden="true" />
            </Button>
          </form>

          <Select
            value={status ?? "all"}
            onValueChange={(v) => {
              setPage(1);
              setStatus(v === "all" ? undefined : (v as MemberListParams["status"]));
            }}
          >
            <SelectTrigger className="w-40">
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All statuses</SelectItem>
              <SelectItem value="active">Active</SelectItem>
              <SelectItem value="pending">Pending</SelectItem>
              <SelectItem value="inactive">Inactive</SelectItem>
              <SelectItem value="suspended">Suspended</SelectItem>
              <SelectItem value="blocked">Blocked</SelectItem>
              <SelectItem value="archived">Archived</SelectItem>
            </SelectContent>
          </Select>

          <Select
            value={branchId}
            onValueChange={(v) => {
              setPage(1);
              setBranchId(v);
            }}
          >
            <SelectTrigger className="w-48">
              <SelectValue placeholder="All branches" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All accessible branches</SelectItem>
              {auth.accessibleBranches.map((b) => (
                <SelectItem key={b.id} value={b.id}>
                  {b.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <DataTable
          columns={columns}
          data={membersQuery.data?.items ?? []}
          isLoading={membersQuery.isPending}
          emptyMessage="No members matched your filters."
        />

        {pagination && pagination.totalPages > 1 ? (
          <div className="flex items-center justify-between text-sm text-muted-foreground">
            <span>
              Page {pagination.page} of {pagination.totalPages} ({pagination.totalItems} members)
            </span>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={!pagination.hasPreviousPage}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Previous
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={!pagination.hasNextPage}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </Button>
            </div>
          </div>
        ) : null}
      </div>
    </ProtectedRoute>
  );
}
