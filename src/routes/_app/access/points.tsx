import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { ArrowLeft, Plus } from "lucide-react";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { ProtectedRoute } from "@/components/auth/permission-guard";
import { DataTable } from "@/components/shared/data-table";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useAuthorization } from "@/hooks/use-permission";
import { useI18n } from "@/lib/i18n";
import { getErrorMessage } from "@/lib/errors";
import { membershipKeys } from "@/lib/query-keys";
import {
  createAccessPointFn,
  listAccessPointsFn,
  updateAccessPointFn,
} from "@/server/functions/access";

export const Route = createFileRoute("/_app/access/points")({
  head: () => ({ meta: [{ title: `Access Points · ${APP_NAME}` }] }),
  component: AccessPointsPage,
});

interface PointRow {
  id: string;
  branchId: string;
  branchName: string;
  code: string;
  name: string;
  pointType: string;
  direction: "entry" | "exit" | "bidirectional";
  status: "active" | "inactive" | "maintenance";
  deviceCount: number;
}

function AccessPointsPage() {
  const auth = useAuthorization();
  const { t } = useI18n();
  const qc = useQueryClient();
  const [open, setOpen] = React.useState(false);
  const [branchId, setBranchId] = React.useState(auth.accessibleBranches[0]?.id ?? "");
  const [code, setCode] = React.useState("");
  const [name, setName] = React.useState("");
  const [pointType, setPointType] = React.useState<"main_gate" | "turnstile" | "studio_door" | "pool_gate" | "desk">("main_gate");
  const [direction, setDirection] = React.useState<"entry" | "exit" | "bidirectional">("bidirectional");

  const q = useQuery({
    queryKey: membershipKeys.access.points(),
    queryFn: () => listAccessPointsFn({ data: {} }),
  });

  const createMutation = useMutation({
    mutationFn: createAccessPointFn,
    onSuccess: async () => {
      toast.success("Access point registered");
      setOpen(false);
      setCode("");
      setName("");
      await qc.invalidateQueries({ queryKey: membershipKeys.access.points() });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const statusMutation = useMutation({
    mutationFn: updateAccessPointFn,
    onSuccess: async () => {
      toast.success("Access point status updated");
      await qc.invalidateQueries({ queryKey: membershipKeys.access.points() });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const columns: ColumnDef<PointRow>[] = [
    { accessorKey: "name", header: t("access.points.name") },
    { accessorKey: "code", header: t("access.points.code"), cell: ({ row }) => <span className="font-mono text-xs">{row.original.code}</span> },
    { accessorKey: "branchName", header: t("common.branch") },
    { accessorKey: "pointType", header: t("access.points.type"), cell: ({ row }) => <Badge variant="outline" className="capitalize">{row.original.pointType.replace("_", " ")}</Badge> },
    { accessorKey: "direction", header: t("access.points.direction"), cell: ({ row }) => <Badge variant="secondary" className="capitalize">{row.original.direction}</Badge> },
    { accessorKey: "deviceCount", header: t("access.devices.title") },
    {
      accessorKey: "status",
      header: t("common.status"),
      cell: ({ row }) => (
        <Badge variant={row.original.status === "active" ? "default" : "destructive"} className="capitalize">
          {row.original.status}
        </Badge>
      ),
    },
    {
      id: "actions",
      header: "",
      cell: ({ row }) => (
        <Button
          size="sm"
          variant="outline"
          disabled={statusMutation.isPending}
          onClick={() =>
            statusMutation.mutate({
              data: {
                id: row.original.id,
                status: row.original.status === "active" ? "inactive" : "active",
              },
            })
          }
        >
          {row.original.status === "active" ? "Deactivate" : "Activate"}
        </Button>
      ),
    },
  ];

  return (
    <ProtectedRoute permission="membership_access.manage_devices" screenCode="SCR-ACC-02">
      <div className="space-y-6">
        <PageHeader
          title={t("access.points.title")}
          description={t("access.points.subtitle")}
          actions={
            <div className="flex gap-2">
              <Button variant="outline" size="sm" asChild>
                <Link to="/access/devices"><ArrowLeft className="size-4 rtl:rotate-180" />Devices</Link>
              </Button>
              <Button size="sm" onClick={() => setOpen(true)}>
                <Plus className="size-4" aria-hidden="true" />
                Add Access Point
              </Button>
            </div>
          }
        />

        <DataTable
          columns={columns}
          data={q.data ?? []}
          isLoading={q.isPending}
          emptyMessage="No access points configured yet."
        />

        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent>
            <DialogHeader><DialogTitle>Register Access Point</DialogTitle></DialogHeader>
            <div className="space-y-3">
              <div className="space-y-1">
                <Label>Branch</Label>
                <Select value={branchId} onValueChange={setBranchId}>
                  <SelectTrigger><SelectValue placeholder="Select branch" /></SelectTrigger>
                  <SelectContent>
                    {auth.accessibleBranches.map((b) => <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label>Code</Label>
                  <Input placeholder="MAIN_GATE_1" value={code} onChange={(e) => setCode(e.target.value)} />
                </div>
                <div className="space-y-1">
                  <Label>Name</Label>
                  <Input placeholder="Main Reception Gate" value={name} onChange={(e) => setName(e.target.value)} />
                </div>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label>Type</Label>
                  <Select value={pointType} onValueChange={(v) => setPointType(v as typeof pointType)}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="main_gate">Main Gate</SelectItem>
                      <SelectItem value="turnstile">Turnstile</SelectItem>
                      <SelectItem value="desk">Front Desk</SelectItem>
                      <SelectItem value="studio_door">Studio Door</SelectItem>
                      <SelectItem value="pool_gate">Pool Gate</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label>Direction</Label>
                  <Select value={direction} onValueChange={(v) => setDirection(v as typeof direction)}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="bidirectional">Bidirectional (In/Out)</SelectItem>
                      <SelectItem value="entry">Entry Only</SelectItem>
                      <SelectItem value="exit">Exit Only</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
              <Button
                disabled={createMutation.isPending || !branchId || !code.trim() || !name.trim()}
                onClick={() =>
                  createMutation.mutate({
                    data: { branchId, code: code.trim(), name: name.trim(), pointType, direction, status: "active" },
                  })
                }
              >
                Create
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </ProtectedRoute>
  );
}
