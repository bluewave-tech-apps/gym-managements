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
import { createBranchSchema } from "@/features/organization/schemas";
import { getErrorMessage } from "@/lib/errors";
import {
  createBranchFn,
  listBranchesFn,
  toggleBranchStatusFn,
  type BranchRow,
} from "@/server/functions/organization";

export const Route = createFileRoute("/_app/branches/")({
  head: () => ({ meta: [{ title: `Branches · ${APP_NAME}` }] }),
  component: BranchesPage,
});

function BranchesPage() {
  const queryClient = useQueryClient();
  const [open, setOpen] = React.useState(false);
  const [branchCode, setBranchCode] = React.useState("");
  const [name, setName] = React.useState("");
  const [city, setCity] = React.useState("");
  const [timezone, setTimezone] = React.useState("UTC");

  const query = useQuery({
    queryKey: ["branches", "list"],
    queryFn: () => listBranchesFn({ data: { page: 1, pageSize: 50 } }),
  });

  const createMutation = useMutation({
    mutationFn: createBranchFn,
    onSuccess: async () => {
      toast.success("Branch created");
      setOpen(false);
      setBranchCode("");
      setName("");
      setCity("");
      await queryClient.invalidateQueries({ queryKey: ["branches"] });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const toggleMutation = useMutation({
    mutationFn: toggleBranchStatusFn,
    onSuccess: async () => {
      toast.success("Branch status updated");
      await queryClient.invalidateQueries({ queryKey: ["branches"] });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const columns: ColumnDef<BranchRow>[] = [
    { accessorKey: "branchCode", header: "Code" },
    { accessorKey: "name", header: "Branch Name" },
    { accessorKey: "city", header: "City", cell: ({ row }) => row.original.city ?? "—" },
    { accessorKey: "timezone", header: "Timezone" },
    {
      accessorKey: "status",
      header: "Status",
      cell: ({ row }) => (
        <Badge variant={row.original.status === "active" ? "default" : "secondary"} className="capitalize">
          {row.original.status}
        </Badge>
      ),
    },
    {
      id: "actions",
      header: "Actions",
      cell: ({ row }) => (
        <PermissionGuard permission="branches.manage">
          <Button
            size="sm"
            variant="outline"
            disabled={toggleMutation.isPending}
            onClick={() =>
              toggleMutation.mutate({
                data: {
                  branchId: row.original.id,
                  status: row.original.status === "active" ? "inactive" : "active",
                },
              })
            }
          >
            {row.original.status === "active" ? "Deactivate" : "Activate"}
          </Button>
        </PermissionGuard>
      ),
    },
  ];

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = createBranchSchema.safeParse({
      branchCode,
      name,
      city: city || undefined,
      timezone,
    });
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message ?? "Check branch fields.");
      return;
    }
    createMutation.mutate({ data: parsed.data });
  };

  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  return (
    <ProtectedRoute permission="branches.view" screenCode="SCR-BR-01">
    <div className="space-y-6">
      <PageHeader
        title="Branches"
        description="Manage physical gym locations in your organization."
        actions={
          <PermissionGuard permission="branches.create">
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
              <Button size="sm">
                <Plus className="size-4" aria-hidden="true" />
                New branch
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Create branch</DialogTitle>
                <DialogDescription>Add a new physical gym location to this organization.</DialogDescription>
              </DialogHeader>
              <form onSubmit={handleCreate} className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="br-code">Branch code</Label>
                  <Input id="br-code" placeholder="DOWNTOWN" value={branchCode} onChange={(e) => setBranchCode(e.target.value.toUpperCase())} required />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="br-name">Branch name</Label>
                  <Input id="br-name" placeholder="Downtown Club" value={name} onChange={(e) => setName(e.target.value)} required />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="br-city">City</Label>
                  <Input id="br-city" placeholder="Cairo" value={city} onChange={(e) => setCity(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="br-tz">Timezone</Label>
                  <Input id="br-tz" placeholder="UTC" value={timezone} onChange={(e) => setTimezone(e.target.value)} required />
                </div>
                <DialogFooter>
                  <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
                  <Button type="submit" disabled={createMutation.isPending}>
                    {createMutation.isPending ? "Creating…" : "Create branch"}
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
          </PermissionGuard>
        }
      />
      <DataTable
        columns={columns}
        data={query.data?.items ?? []}
        isLoading={query.isPending}
        emptyMessage="No branches found."
      />
    </div>
    </ProtectedRoute>
  );
}
