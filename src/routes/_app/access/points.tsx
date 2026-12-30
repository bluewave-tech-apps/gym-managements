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
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useAuthorization } from "@/hooks/use-permission";
import { useI18n } from "@/lib/i18n";
import { formatLocaleNumber, getLocalizedErrorMessage } from "@/lib/i18n-utils";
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
  useDocumentTitle("access.points.title");
  const auth = useAuthorization();
  const { locale, t } = useI18n();
  const qc = useQueryClient();
  const [open, setOpen] = React.useState(false);
  const [branchId, setBranchId] = React.useState(auth.accessibleBranches[0]?.id ?? "");
  const [code, setCode] = React.useState("");
  const [name, setName] = React.useState("");
  const [pointType, setPointType] = React.useState<
    "main_gate" | "turnstile" | "studio_door" | "pool_gate" | "desk"
  >("main_gate");
  const [direction, setDirection] = React.useState<"entry" | "exit" | "bidirectional">(
    "bidirectional",
  );

  const q = useQuery({
    queryKey: membershipKeys.access.points(),
    queryFn: () => listAccessPointsFn({ data: {} }),
  });

  const createMutation = useMutation({
    mutationFn: createAccessPointFn,
    onSuccess: async () => {
      toast.success(t("access.points.created"));
      setOpen(false);
      setCode("");
      setName("");
      await qc.invalidateQueries({ queryKey: membershipKeys.access.points() });
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  const statusMutation = useMutation({
    mutationFn: updateAccessPointFn,
    onSuccess: async () => {
      toast.success(t("access.points.statusUpdated"));
      await qc.invalidateQueries({ queryKey: membershipKeys.access.points() });
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  const columns: ColumnDef<PointRow>[] = [
    { accessorKey: "name", header: t("access.points.name") },
    {
      accessorKey: "code",
      header: t("access.points.code"),
      cell: ({ row }) => (
        <span dir="ltr" className="inline-block font-mono text-xs">
          {row.original.code}
        </span>
      ),
    },
    { accessorKey: "branchName", header: t("common.branch") },
    {
      accessorKey: "pointType",
      header: t("access.points.type"),
      cell: ({ row }) => (
        <Badge variant="outline">
          {t(
            `access.enum.pointType.${row.original.pointType}`,
            row.original.pointType.replace(/_/g, " "),
          )}
        </Badge>
      ),
    },
    {
      accessorKey: "direction",
      header: t("access.points.direction"),
      cell: ({ row }) => (
        <Badge variant="secondary">
          {t(`access.enum.directionShort.${row.original.direction}`, row.original.direction)}
        </Badge>
      ),
    },
    {
      accessorKey: "deviceCount",
      header: t("access.devices.title"),
      cell: ({ row }) => formatLocaleNumber(row.original.deviceCount, locale),
    },
    {
      accessorKey: "status",
      header: t("common.status"),
      cell: ({ row }) => (
        <Badge variant={row.original.status === "active" ? "default" : "destructive"}>
          {t(`access.enum.pointStatus.${row.original.status}`, row.original.status)}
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
          {row.original.status === "active"
            ? t("access.points.deactivate")
            : t("access.points.activate")}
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
                <Link to="/access/devices">
                  <ArrowLeft className="size-4 rtl:rotate-180" aria-hidden="true" />
                  {t("access.points.devicesLink")}
                </Link>
              </Button>
              <Button size="sm" onClick={() => setOpen(true)}>
                <Plus className="size-4" aria-hidden="true" />
                {t("access.points.add")}
              </Button>
            </div>
          }
        />

        <DataTable
          columns={columns}
          data={q.data ?? []}
          isLoading={q.isPending}
          emptyMessage={t("access.points.empty")}
        />

        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t("access.points.dialogTitle")}</DialogTitle>
            </DialogHeader>
            <div className="space-y-3">
              <div className="space-y-1">
                <Label>{t("common.branch")}</Label>
                <Select value={branchId} onValueChange={setBranchId}>
                  <SelectTrigger>
                    <SelectValue placeholder={t("access.devices.selectBranch")} />
                  </SelectTrigger>
                  <SelectContent>
                    {auth.accessibleBranches.map((b) => (
                      <SelectItem key={b.id} value={b.id}>
                        {b.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label>{t("access.points.code")}</Label>
                  <Input
                    dir="ltr"
                    placeholder={t("access.points.codePlaceholder")}
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label>{t("access.points.nameLabel")}</Label>
                  <Input
                    placeholder={t("access.points.namePlaceholder")}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                </div>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label>{t("access.points.type")}</Label>
                  <Select
                    value={pointType}
                    onValueChange={(v) => setPointType(v as typeof pointType)}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="main_gate">
                        {t("access.enum.pointType.main_gate")}
                      </SelectItem>
                      <SelectItem value="turnstile">
                        {t("access.enum.pointType.turnstile")}
                      </SelectItem>
                      <SelectItem value="desk">{t("access.enum.pointType.desk")}</SelectItem>
                      <SelectItem value="studio_door">
                        {t("access.enum.pointType.studio_door")}
                      </SelectItem>
                      <SelectItem value="pool_gate">
                        {t("access.enum.pointType.pool_gate")}
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label>{t("access.points.direction")}</Label>
                  <Select
                    value={direction}
                    onValueChange={(v) => setDirection(v as typeof direction)}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="bidirectional">
                        {t("access.enum.direction.bidirectional")}
                      </SelectItem>
                      <SelectItem value="entry">{t("access.enum.direction.entry")}</SelectItem>
                      <SelectItem value="exit">{t("access.enum.direction.exit")}</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setOpen(false)}>
                {t("common.cancel")}
              </Button>
              <Button
                disabled={createMutation.isPending || !branchId || !code.trim() || !name.trim()}
                onClick={() =>
                  createMutation.mutate({
                    data: {
                      branchId,
                      code: code.trim(),
                      name: name.trim(),
                      pointType,
                      direction,
                      status: "active",
                    },
                  })
                }
              >
                {t("common.create")}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </ProtectedRoute>
  );
}
