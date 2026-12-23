import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { CalendarOff, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { PermissionGuard, ProtectedRoute } from "@/components/auth/permission-guard";
import { DataTable } from "@/components/shared/data-table";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { createBranchSchema } from "@/features/organization/schemas";
import { getErrorMessage } from "@/lib/errors";
import { schedulingKeys } from "@/lib/query-keys";
import {
  createBranchFn,
  deleteBranchClosureFn,
  listBranchClosuresFn,
  listBranchesFn,
  toggleBranchStatusFn,
  updateBranchFn,
  upsertBranchClosureFn,
  type BranchRow,
} from "@/server/functions/organization";

export const Route = createFileRoute("/_app/branches/")({
  head: () => ({ meta: [{ title: `Branches · ${APP_NAME}` }] }),
  component: BranchesPage,
});

const DAY_LIST = [
  { key: "sun", label: "Sunday" },
  { key: "mon", label: "Monday" },
  { key: "tue", label: "Tuesday" },
  { key: "wed", label: "Wednesday" },
  { key: "thu", label: "Thursday" },
  { key: "fri", label: "Friday" },
  { key: "sat", label: "Saturday" },
] as const;

type DayHours = { open: string; close: string; closed: boolean };

function parseHoursState(raw: Record<string, unknown>): Record<string, DayHours> {
  const out: Record<string, DayHours> = {};
  for (const d of DAY_LIST) {
    const val = raw?.[d.key] as { open?: string; close?: string; closed?: boolean } | undefined;
    out[d.key] = {
      open: val?.open ?? "06:00",
      close: val?.close ?? "22:00",
      closed: Boolean(val?.closed),
    };
  }
  return out;
}

function BranchesPage() {
  const queryClient = useQueryClient();
  const [open, setOpen] = React.useState(false);
  const [branchCode, setBranchCode] = React.useState("");
  const [name, setName] = React.useState("");
  const [city, setCity] = React.useState("");
  const [timezone, setTimezone] = React.useState("UTC");

  // Edit dialog state
  const [editing, setEditing] = React.useState<BranchRow | null>(null);
  const [editName, setEditName] = React.useState("");
  const [editCity, setEditCity] = React.useState("");
  const [editTimezone, setEditTimezone] = React.useState("UTC");
  const [editHours, setEditHours] = React.useState<Record<string, DayHours>>(() => parseHoursState({}));

  // Closures dialog state
  const [closureOpen, setClosureOpen] = React.useState(false);
  const [closureBranchId, setClosureBranchId] = React.useState("");
  const [closureType, setClosureType] = React.useState<"holiday" | "closure" | "special_hours">("holiday");
  const [closureTitle, setClosureTitle] = React.useState("");
  const [closureStart, setClosureStart] = React.useState("");
  const [closureEnd, setClosureEnd] = React.useState("");
  const [closureFullDay, setClosureFullDay] = React.useState(true);
  const [closureOpenTime, setClosureOpenTime] = React.useState("09:00");
  const [closureCloseTime, setClosureCloseTime] = React.useState("17:00");
  const [closureRecurring, setClosureRecurring] = React.useState(false);

  const query = useQuery({
    queryKey: ["branches", "list"],
    queryFn: () => listBranchesFn({ data: { page: 1, pageSize: 50 } }),
  });

  const closuresQuery = useQuery({
    queryKey: schedulingKeys.closures(null),
    queryFn: () => listBranchClosuresFn({ data: {} }),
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

  const updateMutation = useMutation({
    mutationFn: updateBranchFn,
    onSuccess: async () => {
      toast.success("Branch & operating hours updated");
      setEditing(null);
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

  const closureMutation = useMutation({
    mutationFn: upsertBranchClosureFn,
    onSuccess: async () => {
      toast.success("Holiday/closure saved");
      setClosureOpen(false);
      setClosureTitle("");
      await queryClient.invalidateQueries({ queryKey: schedulingKeys.closures(null) });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const deleteClosureMutation = useMutation({
    mutationFn: deleteBranchClosureFn,
    onSuccess: async () => {
      toast.success("Closure removed");
      await queryClient.invalidateQueries({ queryKey: schedulingKeys.closures(null) });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const openEdit = (b: BranchRow) => {
    setEditing(b);
    setEditName(b.name);
    setEditCity(b.city ?? "");
    setEditTimezone(b.timezone);
    setEditHours(parseHoursState(b.operatingHours ?? {}));
  };

  const columns: ColumnDef<BranchRow>[] = [
    { accessorKey: "branchCode", header: "Code" },
    { accessorKey: "name", header: "Branch Name" },
    { accessorKey: "city", header: "City", cell: ({ row }) => row.original.city ?? "—" },
    { accessorKey: "timezone", header: "Timezone" },
    {
      id: "hours",
      header: "Operating Hours",
      cell: ({ row }) =>
        Object.keys(row.original.operatingHours ?? {}).length > 0 ? (
          <Badge variant="outline">Configured</Badge>
        ) : (
          <span className="text-muted-foreground text-xs">Not set</span>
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
    {
      id: "actions",
      header: "Actions",
      cell: ({ row }) => (
        <div className="flex items-center gap-2">
          <PermissionGuard permission="branches.update">
            <Button size="sm" variant="outline" onClick={() => openEdit(row.original)}>
              <Pencil className="size-3.5" aria-hidden="true" />
              Edit / Hours
            </Button>
          </PermissionGuard>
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
        </div>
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

  const branches = query.data?.items ?? [];

  return (
    <ProtectedRoute permission="branches.view" screenCode="SCR-BR-01">
      <div className="space-y-6">
        <PageHeader
          title="Branches"
          description="Manage physical gym locations, timezones, operating hours, holidays, and closures."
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
                      <Label htmlFor="br-tz">IANA Timezone</Label>
                      <Input id="br-tz" placeholder="Africa/Cairo" value={timezone} onChange={(e) => setTimezone(e.target.value)} required />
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

        <Tabs defaultValue="branches" className="space-y-4">
          <TabsList>
            <TabsTrigger value="branches">Branches ({branches.length})</TabsTrigger>
            <TabsTrigger value="closures">
              <CalendarOff className="me-1.5 size-4" aria-hidden="true" />
              Holidays &amp; Closures ({closuresQuery.data?.length ?? 0})
            </TabsTrigger>
          </TabsList>

          <TabsContent value="branches">
            <DataTable
              columns={columns}
              data={branches}
              isLoading={query.isPending}
              emptyMessage="No branches found."
            />
          </TabsContent>

          <TabsContent value="closures" className="space-y-4">
            <div className="flex justify-end">
              <PermissionGuard permission="branches.update">
                <Dialog open={closureOpen} onOpenChange={setClosureOpen}>
                  <DialogTrigger asChild>
                    <Button
                      size="sm"
                      onClick={() => {
                        if (!closureBranchId && branches[0]) setClosureBranchId(branches[0].id);
                      }}
                    >
                      <Plus className="size-4" aria-hidden="true" />
                      Add holiday / closure
                    </Button>
                  </DialogTrigger>
                  <DialogContent>
                    <DialogHeader>
                      <DialogTitle>Add holiday or closure</DialogTitle>
                      <DialogDescription>Scheduling automatically validates against branch closures and special operating hours.</DialogDescription>
                    </DialogHeader>
                    <form
                      className="space-y-3"
                      onSubmit={(e) => {
                        e.preventDefault();
                        closureMutation.mutate({
                          data: {
                            branchId: closureBranchId,
                            closureType,
                            title: closureTitle,
                            startDate: closureStart,
                            endDate: closureEnd || closureStart,
                            isFullDay: closureFullDay,
                            specialOpenTime: !closureFullDay ? closureOpenTime : null,
                            specialCloseTime: !closureFullDay ? closureCloseTime : null,
                            isRecurringYearly: closureRecurring,
                            status: "active",
                          },
                        });
                      }}
                    >
                      <div className="space-y-1">
                        <Label>Branch</Label>
                        <Select value={closureBranchId} onValueChange={setClosureBranchId}>
                          <SelectTrigger><SelectValue placeholder="Select branch" /></SelectTrigger>
                          <SelectContent>
                            {branches.map((b) => (
                              <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-1">
                        <Label>Type</Label>
                        <Select value={closureType} onValueChange={(v) => setClosureType(v as typeof closureType)}>
                          <SelectTrigger><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="holiday">Holiday</SelectItem>
                            <SelectItem value="closure">Closure</SelectItem>
                            <SelectItem value="special_hours">Special Hours</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-1">
                        <Label>Title</Label>
                        <Input value={closureTitle} onChange={(e) => setClosureTitle(e.target.value)} placeholder="National Holiday" required />
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <Label>Start date</Label>
                          <Input type="date" value={closureStart} onChange={(e) => setClosureStart(e.target.value)} required />
                        </div>
                        <div className="space-y-1">
                          <Label>End date</Label>
                          <Input type="date" value={closureEnd || closureStart} onChange={(e) => setClosureEnd(e.target.value)} required />
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <Checkbox id="cl-fullday" checked={closureFullDay} onCheckedChange={(c) => setClosureFullDay(Boolean(c))} />
                        <Label htmlFor="cl-fullday">Full day closure</Label>
                      </div>
                      {!closureFullDay && (
                        <div className="grid grid-cols-2 gap-3">
                          <div className="space-y-1">
                            <Label>Special open</Label>
                            <Input type="time" value={closureOpenTime} onChange={(e) => setClosureOpenTime(e.target.value)} />
                          </div>
                          <div className="space-y-1">
                            <Label>Special close</Label>
                            <Input type="time" value={closureCloseTime} onChange={(e) => setClosureCloseTime(e.target.value)} />
                          </div>
                        </div>
                      )}
                      <div className="flex items-center gap-2">
                        <Checkbox id="cl-yearly" checked={closureRecurring} onCheckedChange={(c) => setClosureRecurring(Boolean(c))} />
                        <Label htmlFor="cl-yearly">Repeats yearly</Label>
                      </div>
                      <DialogFooter>
                        <Button type="button" variant="outline" onClick={() => setClosureOpen(false)}>Cancel</Button>
                        <Button type="submit" disabled={closureMutation.isPending}>Save</Button>
                      </DialogFooter>
                    </form>
                  </DialogContent>
                </Dialog>
              </PermissionGuard>
            </div>
            <DataTable
              data={closuresQuery.data ?? []}
              isLoading={closuresQuery.isPending}
              emptyMessage="No holidays or closures configured."
              columns={[
                { accessorKey: "branchName", header: "Branch" },
                { accessorKey: "title", header: "Title" },
                {
                  accessorKey: "closureType",
                  header: "Type",
                  cell: ({ row }) => <Badge variant="outline" className="capitalize">{row.original.closureType.replace("_", " ")}</Badge>,
                },
                {
                  id: "dates",
                  header: "Dates",
                  cell: ({ row }) => `${row.original.startDate}${row.original.endDate !== row.original.startDate ? ` → ${row.original.endDate}` : ""}`,
                },
                {
                  id: "window",
                  header: "Hours",
                  cell: ({ row }) =>
                    row.original.isFullDay
                      ? "Full day"
                      : `${row.original.specialOpenTime ?? ""}–${row.original.specialCloseTime ?? ""}`,
                },
                {
                  id: "actions",
                  header: "",
                  cell: ({ row }) => (
                    <PermissionGuard permission="branches.update">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => deleteClosureMutation.mutate({ data: { id: row.original.id } })}
                      >
                        <Trash2 className="size-4 text-destructive" aria-hidden="true" />
                      </Button>
                    </PermissionGuard>
                  ),
                },
              ]}
            />
          </TabsContent>
        </Tabs>

        <Dialog open={Boolean(editing)} onOpenChange={(o) => !o && setEditing(null)}>
          <DialogContent className="max-w-2xl">
            <DialogHeader>
              <DialogTitle>Edit Branch &amp; Operating Hours</DialogTitle>
              <DialogDescription>Configure timezone and weekly operating windows used by Class Scheduling validation.</DialogDescription>
            </DialogHeader>
            {editing && (
              <form
                className="space-y-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  updateMutation.mutate({
                    data: {
                      branchId: editing.id,
                      name: editName,
                      city: editCity || undefined,
                      timezone: editTimezone,
                      operatingHours: editHours,
                    },
                  });
                }}
              >
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="space-y-1">
                    <Label>Name</Label>
                    <Input value={editName} onChange={(e) => setEditName(e.target.value)} required />
                  </div>
                  <div className="space-y-1">
                    <Label>City</Label>
                    <Input value={editCity} onChange={(e) => setEditCity(e.target.value)} />
                  </div>
                  <div className="space-y-1">
                    <Label>IANA Timezone</Label>
                    <Input value={editTimezone} onChange={(e) => setEditTimezone(e.target.value)} placeholder="Africa/Cairo" required />
                  </div>
                </div>
                <div className="space-y-2 rounded-md border p-3">
                  <div className="text-sm font-medium">Weekly Operating Hours</div>
                  {DAY_LIST.map((d) => {
                    const row = editHours[d.key]!;
                    return (
                      <div key={d.key} className="grid grid-cols-12 items-center gap-2 text-sm">
                        <div className="col-span-3 font-medium">{d.label}</div>
                        <div className="col-span-3 flex items-center gap-2">
                          <Checkbox
                            checked={row.closed}
                            onCheckedChange={(c) =>
                              setEditHours((prev) => ({
                                ...prev,
                                [d.key]: { ...prev[d.key]!, closed: Boolean(c) },
                              }))
                            }
                          />
                          <span className="text-xs text-muted-foreground">Closed</span>
                        </div>
                        <div className="col-span-3">
                          <Input
                            type="time"
                            disabled={row.closed}
                            value={row.open}
                            onChange={(e) =>
                              setEditHours((prev) => ({
                                ...prev,
                                [d.key]: { ...prev[d.key]!, open: e.target.value },
                              }))
                            }
                          />
                        </div>
                        <div className="col-span-3">
                          <Input
                            type="time"
                            disabled={row.closed}
                            value={row.close}
                            onChange={(e) =>
                              setEditHours((prev) => ({
                                ...prev,
                                [d.key]: { ...prev[d.key]!, close: e.target.value },
                              }))
                            }
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
                <DialogFooter>
                  <Button type="button" variant="outline" onClick={() => setEditing(null)}>Cancel</Button>
                  <Button type="submit" disabled={updateMutation.isPending}>Save changes</Button>
                </DialogFooter>
              </form>
            )}
          </DialogContent>
        </Dialog>
      </div>
    </ProtectedRoute>
  );
}
