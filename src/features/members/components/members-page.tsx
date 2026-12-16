import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import type { PaginationState, SortingState } from "@tanstack/react-table";
import { membersQueryOptions } from "@/features/members/queries";
import { memberColumns } from "@/features/members/components/members-columns";
import { DataTable } from "@/components/shared/data-table";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { ListMembersInput } from "@/server/functions/members";
import type { SortDirection } from "@/types/api";

export interface MembersSearchParams {
  page: number;
  pageSize: number;
  query?: string;
  sortBy: ListMembersInput["sortBy"];
  sortDir: SortDirection;
}

const SORTABLE_FIELDS: ListMembersInput["sortBy"][] = ["name", "plan", "status", "joinedAt"];

function isSortableField(value: string | undefined): value is ListMembersInput["sortBy"] {
  return SORTABLE_FIELDS.includes(value as ListMembersInput["sortBy"]);
}

/**
 * Members preview page — demonstrates the production list pattern:
 * URL search params (validated with Zod) → route loader prefetch →
 * TanStack Query → server function (validated again, permission-checked)
 * → server-side pagination/sorting/filtering → reusable DataTable.
 */
export function MembersPage({ search }: { search: MembersSearchParams }) {
  const navigate = useNavigate();

  // Local filter text state, debounced into the URL/query.
  // Synced from the URL during render (React-recommended pattern for
  // adjusting state when a prop changes — no effect needed).
  const [filterText, setFilterText] = React.useState(search.query ?? "");
  const [prevSearchQuery, setPrevSearchQuery] = React.useState(search.query);
  if (search.query !== prevSearchQuery) {
    setPrevSearchQuery(search.query);
    setFilterText(search.query ?? "");
  }

  const updateSearch = React.useCallback(
    (patch: Partial<MembersSearchParams>) => {
      void navigate({
        to: "/members",
        search: { ...search, ...patch, page: patch.page ?? 1 },
        replace: true,
      });
    },
    [navigate, search],
  );

  const filterTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const handleFilterChange = (value: string) => {
    setFilterText(value);
    if (filterTimer.current) clearTimeout(filterTimer.current);
    filterTimer.current = setTimeout(() => {
      updateSearch({ query: value.trim() === "" ? undefined : value.trim() });
    }, 400);
  };

  React.useEffect(
    () => () => {
      if (filterTimer.current) clearTimeout(filterTimer.current);
    },
    [],
  );

  const params: ListMembersInput = {
    page: search.page,
    pageSize: search.pageSize,
    query: search.query,
    sortBy: search.sortBy,
    sortDir: search.sortDir,
  };

  const query = useQuery(membersQueryOptions(params));

  const pagination: PaginationState = {
    pageIndex: Math.max(0, search.page - 1),
    pageSize: search.pageSize,
  };
  const sorting: SortingState = [{ id: search.sortBy, desc: search.sortDir === "desc" }];

  const handlePaginationChange = React.useCallback(
    (updater: React.SetStateAction<PaginationState>) => {
      const next =
        typeof updater === "function"
          ? updater({
              pageIndex: Math.max(0, search.page - 1),
              pageSize: search.pageSize,
            })
          : updater;
      updateSearch({ page: next.pageIndex + 1, pageSize: next.pageSize });
    },
    // search.page/search.pageSize are the source of truth (URL)
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [search.page, search.pageSize],
  );

  const handleSortingChange = React.useCallback(
    (updater: React.SetStateAction<SortingState>) => {
      const next =
        typeof updater === "function"
          ? updater([{ id: search.sortBy, desc: search.sortDir === "desc" }])
          : updater;
      const first = next[0];
      if (first && isSortableField(first.id)) {
        updateSearch({ sortBy: first.id, sortDir: first.desc ? "desc" : "asc" });
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [search.sortBy, search.sortDir],
  );

  if (query.isError) {
    return (
      <div className="space-y-6">
        <PageHeader title="Members" />
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      </div>
    );
  }

  const result = query.data;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Members"
        description="Server-side filtering, sorting and pagination over a server function (mock dataset in this phase)."
        actions={<Badge>Foundation preview</Badge>}
      />
      <Card>
        <CardHeader>
          <CardTitle>All members</CardTitle>
          <CardDescription>
            Search, sort and paginate — every interaction re-queries the server with validated
            parameters and updates the URL.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <DataTable
            columns={memberColumns}
            data={result?.items ?? []}
            getRowId={(row) => row.id}
            isLoading={query.isPending || query.isFetching}
            manualPagination
            manualSorting
            manualFiltering
            pageCount={result?.pagination.totalPages ?? 1}
            rowCount={result?.pagination.totalItems ?? 0}
            pagination={pagination}
            onPaginationChange={handlePaginationChange}
            sorting={sorting}
            onSortingChange={handleSortingChange}
            globalFilter={filterText}
            onGlobalFilterChange={handleFilterChange}
            searchPlaceholder="Search name, email or phone…"
            emptyMessage="No members match your search."
          />
        </CardContent>
      </Card>
    </div>
  );
}
