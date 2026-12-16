import type { ColumnDef } from "@tanstack/react-table";
import { MoreHorizontal } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { DataTableColumnHeader } from "@/components/shared/data-table";
import type { MemberPreviewRow } from "@/server/functions/members";
import { cn } from "@/lib/utils";

const STATUS_VARIANTS: Record<MemberPreviewRow["status"], string> = {
  Active: "bg-emerald-600 text-white hover:bg-emerald-600/90 border-transparent",
  Expiring: "bg-amber-500 text-white hover:bg-amber-500/90 border-transparent",
  Frozen: "bg-sky-600 text-white hover:bg-sky-600/90 border-transparent",
  Expired: "bg-destructive text-white hover:bg-destructive/90 border-transparent",
};

/**
 * Members table columns (foundation preview).
 * Sortable columns map to the server function's `sortBy` enum.
 */
export const memberColumns: ColumnDef<MemberPreviewRow>[] = [
  {
    accessorKey: "name",
    header: ({ column }) => <DataTableColumnHeader column={column} title="Member" />,
    cell: ({ row }) => (
      <div className="min-w-0">
        <p className="truncate font-medium">{row.original.name}</p>
        <p className="truncate text-xs text-muted-foreground">{row.original.email}</p>
      </div>
    ),
  },
  {
    accessorKey: "branch",
    header: ({ column }) => <DataTableColumnHeader column={column} title="Branch" />,
    cell: ({ row }) => <Badge variant="outline">{row.original.branch}</Badge>,
  },
  {
    accessorKey: "plan",
    header: ({ column }) => <DataTableColumnHeader column={column} title="Plan" />,
  },
  {
    accessorKey: "status",
    header: ({ column }) => <DataTableColumnHeader column={column} title="Status" />,
    cell: ({ row }) => (
      <span
        className={cn(
          "inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium",
          STATUS_VARIANTS[row.original.status],
        )}
      >
        {row.original.status}
      </span>
    ),
  },
  {
    accessorKey: "joinedAt",
    header: ({ column }) => <DataTableColumnHeader column={column} title="Joined" />,
    cell: ({ row }) => (
      <span className="text-muted-foreground">
        {new Date(`${row.original.joinedAt}T00:00:00`).toLocaleDateString()}
      </span>
    ),
  },
  {
    accessorKey: "phone",
    header: "Phone",
    enableSorting: false,
    cell: ({ row }) => <span className="text-muted-foreground">{row.original.phone}</span>,
  },
  {
    id: "actions",
    enableHiding: false,
    enableSorting: false,
    cell: ({ row }) => (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${row.original.name}`}>
            <MoreHorizontal className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem
            onClick={() =>
              toast.info("Member detail arrives in the members phase", {
                description: row.original.name,
              })
            }
          >
            View member
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={() =>
              toast.info("Editing arrives in the members phase", {
                description: row.original.name,
              })
            }
          >
            Edit member
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    ),
  },
];
