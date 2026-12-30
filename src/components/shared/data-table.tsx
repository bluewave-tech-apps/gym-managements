import * as React from "react";
import {
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type Column,
  type ColumnDef,
  type PaginationState,
  type SortingState,
  type VisibilityState,
} from "@tanstack/react-table";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Settings2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useI18n } from "@/lib/i18n";
import { formatLocaleNumber } from "@/lib/i18n/index";
import { cn } from "@/lib/utils";

/** Sortable header cell content (icon reflects current direction). */
export function DataTableColumnHeader<TData, TValue>({
  column,
  title,
  className,
}: {
  column: Column<TData, TValue>;
  title: string;
  className?: string;
}) {
  const { t } = useI18n();
  if (!column.getCanSort()) {
    return <div className={cn(className)}>{title}</div>;
  }

  const sorted = column.getIsSorted();
  return (
    <Button
      variant="ghost"
      size="sm"
      className="-ms-3 h-8 data-[state=open]:bg-accent"
      onClick={() => column.toggleSorting(sorted === "asc")}
      aria-label={t("table.sortBy", { title })}
    >
      <span>{title}</span>
      {sorted === "desc" ? (
        <ArrowDown className="size-3.5" aria-hidden="true" />
      ) : sorted === "asc" ? (
        <ArrowUp className="size-3.5" aria-hidden="true" />
      ) : (
        <ArrowUpDown className="size-3.5 opacity-50" aria-hidden="true" />
      )}
    </Button>
  );
}

export interface DataTableProps<TData> {
  columns: ColumnDef<TData>[];
  data: TData[];
  /** Stable row identifier for rendering + selection keys. */
  getRowId?: (row: TData) => string;
  isLoading?: boolean;
  /** Total pages when paginating on the server (manual mode). */
  pageCount?: number;
  /** Total row count label source (server mode); falls back to rows length. */
  rowCount?: number;
  manualPagination?: boolean;
  manualSorting?: boolean;
  manualFiltering?: boolean;
  pagination?: PaginationState;
  onPaginationChange?: React.Dispatch<React.SetStateAction<PaginationState>>;
  sorting?: SortingState;
  onSortingChange?: React.Dispatch<React.SetStateAction<SortingState>>;
  /** Controlled global filter; omit to hide the search box. */
  globalFilter?: string;
  onGlobalFilterChange?: (value: string) => void;
  searchPlaceholder?: string;
  emptyMessage?: string;
  /** Optional custom mobile card renderer (< md). Defaults to an auto-stacked field card. */
  renderMobileCard?: (row: TData) => React.ReactNode;
}

/**
 * Reusable data table (TanStack Table v8).
 *
 * Two modes:
 * - Client mode (default): sorting/filtering/pagination run in the browser
 *   on the provided rows.
 * - Server mode (`manual*` = true): the parent owns state and fetches the
 *   current page from a server function; this component stays presentational
 *   and stateless beyond column visibility.
 *
 * Column visibility is always client-side UI state (never sent to server).
 */
export function DataTable<TData>({
  columns,
  data,
  getRowId,
  isLoading = false,
  pageCount,
  rowCount,
  manualPagination = false,
  manualSorting = false,
  manualFiltering = false,
  pagination,
  onPaginationChange,
  sorting,
  onSortingChange,
  globalFilter,
  onGlobalFilterChange,
  searchPlaceholder,
  emptyMessage,
  renderMobileCard,
}: DataTableProps<TData>) {
  const { t, locale } = useI18n();
  const resolvedSearchPlaceholder = searchPlaceholder ?? t("common.search");
  const resolvedEmptyMessage = emptyMessage ?? t("table.empty");
  const [columnVisibility, setColumnVisibility] = React.useState<VisibilityState>({});
  const [internalSorting, setInternalSorting] = React.useState<SortingState>([]);
  const [internalPagination, setInternalPagination] = React.useState<PaginationState>({
    pageIndex: 0,
    pageSize: 10,
  });
  const [internalFilter, setInternalFilter] = React.useState("");

  // TanStack Table intentionally returns unmemoizable helpers; the React
  // Compiler warning for this API is a known false positive.
  // eslint-disable-next-line react-hooks/incompatible-library
  const table = useReactTable({
    data,
    columns,
    pageCount: manualPagination ? (pageCount ?? -1) : undefined,
    state: {
      columnVisibility,
      sorting: sorting ?? internalSorting,
      pagination: pagination ?? internalPagination,
      globalFilter: globalFilter ?? internalFilter,
    },
    onColumnVisibilityChange: setColumnVisibility,
    onSortingChange: onSortingChange ?? setInternalSorting,
    onPaginationChange: onPaginationChange ?? setInternalPagination,
    onGlobalFilterChange: onGlobalFilterChange ?? setInternalFilter,
    manualPagination,
    manualSorting,
    manualFiltering,
    getCoreRowModel: getCoreRowModel(),
    getFilteredRowModel: manualFiltering ? undefined : getFilteredRowModel(),
    getSortedRowModel: manualSorting ? undefined : getSortedRowModel(),
    getPaginationRowModel: manualPagination ? undefined : getPaginationRowModel(),
    getRowId,
  });

  const rows = table.getRowModel().rows;
  const totalRows = rowCount ?? data.length;
  const canPrevious = table.getCanPreviousPage();
  const canNext = table.getCanNextPage();
  const showSearch = onGlobalFilterChange !== undefined || globalFilter !== undefined;

  return (
    <div className="space-y-3">
      {(showSearch || table.getAllColumns().some((c) => c.getCanHide())) && (
        <div className="flex items-center gap-2">
          {showSearch ? (
            <Input
              placeholder={resolvedSearchPlaceholder}
              value={table.getState().globalFilter ?? ""}
              onChange={(event) => table.setGlobalFilter(event.target.value)}
              className="max-w-sm"
              aria-label={t("table.filterAria")}
            />
          ) : (
            <div className="flex-1" />
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm" className="ms-auto">
                <Settings2 className="size-4" aria-hidden="true" />
                {t("table.columns")}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuLabel>{t("table.toggleColumns")}</DropdownMenuLabel>
              {table
                .getAllColumns()
                .filter((column) => column.getCanHide())
                .map((column) => (
                  <DropdownMenuCheckboxItem
                    key={column.id}
                    checked={column.getIsVisible()}
                    onCheckedChange={(value) => column.toggleVisibility(!!value)}
                  >
                    {typeof column.columnDef.header === "string"
                      ? column.columnDef.header
                      : column.id}
                  </DropdownMenuCheckboxItem>
                ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )}

      {/* Mobile stacked cards (< md) — prevents cramped horizontal tables on phones */}
      <div className="space-y-2 md:hidden">
        {isLoading ? (
          Array.from({ length: 4 }).map((_, index) => (
            <div key={`m-skeleton-${index}`} className="rounded-lg border p-3 space-y-2">
              <Skeleton className="h-4 w-2/3" />
              <Skeleton className="h-3 w-1/2" />
              <Skeleton className="h-3 w-3/4" />
            </div>
          ))
        ) : rows.length > 0 ? (
          rows.map((row) =>
            renderMobileCard ? (
              <div key={`m-${row.id}`}>{renderMobileCard(row.original)}</div>
            ) : (
              <div
                key={`m-${row.id}`}
                className="rounded-lg border bg-card p-3 shadow-xs space-y-1.5 text-sm"
              >
                {row.getVisibleCells().map((cell) => {
                  const header = cell.column.columnDef.header;
                  const label = typeof header === "string" ? header : cell.column.id;
                  return (
                    <div
                      key={cell.id}
                      className="flex items-start justify-between gap-3 border-b border-border/50 pb-1 last:border-b-0 last:pb-0"
                    >
                      <span className="shrink-0 text-xs font-medium text-muted-foreground">
                        {label}
                      </span>
                      <div className="min-w-0 text-end">
                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                      </div>
                    </div>
                  );
                })}
              </div>
            ),
          )
        ) : (
          <div className="rounded-lg border p-6 text-center text-sm text-muted-foreground">
            {resolvedEmptyMessage}
          </div>
        )}
      </div>

      {/* Desktop & tablet data table (>= md) */}
      <div className="hidden rounded-md border md:block">
        <Table>
          <TableHeader>
            {table.getHeaderGroups().map((headerGroup) => (
              <TableRow key={headerGroup.id}>
                {headerGroup.headers.map((header) => (
                  <TableHead key={header.id}>
                    {header.isPlaceholder
                      ? null
                      : flexRender(header.column.columnDef.header, header.getContext())}
                  </TableHead>
                ))}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {isLoading ? (
              Array.from({ length: 5 }).map((_, index) => (
                <TableRow key={`skeleton-${index}`}>
                  {columns.map((_, columnIndex) => (
                    <TableCell key={columnIndex}>
                      <Skeleton className="h-4 w-full" />
                    </TableCell>
                  ))}
                </TableRow>
              ))
            ) : rows.length > 0 ? (
              rows.map((row) => (
                <TableRow key={row.id} data-state={row.getIsSelected() ? "selected" : undefined}>
                  {row.getVisibleCells().map((cell) => (
                    <TableCell key={cell.id}>
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </TableCell>
                  ))}
                </TableRow>
              ))
            ) : (
              <TableRow>
                <TableCell colSpan={columns.length} className="h-24 text-center">
                  <span className="inline-flex items-center gap-2 text-muted-foreground">
                    {isLoading ? (
                      <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                    ) : null}
                    {resolvedEmptyMessage}
                  </span>
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <p className="text-muted-foreground tabular-nums" aria-live="polite">
          {t(totalRows === 1 ? "table.pageSummaryOne" : "table.pageSummary", {
            page: formatLocaleNumber(table.getState().pagination.pageIndex + 1, locale),
            total: formatLocaleNumber(
              manualPagination ? Math.max(1, pageCount ?? 1) : Math.max(1, table.getPageCount()),
              locale,
            ),
            count: formatLocaleNumber(totalRows, locale),
          })}
        </p>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => table.previousPage()}
            disabled={!canPrevious || isLoading}
          >
            <ChevronLeft className="size-4 rtl:rotate-180" aria-hidden="true" />
            {t("common.previous")}
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => table.nextPage()}
            disabled={!canNext || isLoading}
          >
            {t("common.next")}
            <ChevronRight className="size-4 rtl:rotate-180" aria-hidden="true" />
          </Button>
        </div>
      </div>
    </div>
  );
}
