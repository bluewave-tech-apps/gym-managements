import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { Check, Copy, KeyRound, Plus } from "lucide-react";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { ProtectedRoute } from "@/components/auth/permission-guard";
import { DataTable } from "@/components/shared/data-table";
import { PageHeader } from "@/components/shared/page-header";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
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
import { formatLocaleDateTime, getLocalizedErrorMessage } from "@/lib/i18n-utils";
import { membershipKeys } from "@/lib/query-keys";
import {
  createAccessDeviceFn,
  listAccessDevicesFn,
  listAccessPointsFn,
  rotateAccessDeviceApiKeyFn,
  updateAccessDeviceFn,
} from "@/server/functions/access";

export const Route = createFileRoute("/_app/access/devices")({
  head: () => ({ meta: [{ title: `Scanner Devices · ${APP_NAME}` }] }),
  component: AccessDevicesPage,
});

interface DeviceRow {
  id: string;
  branchId: string;
  branchName: string;
  accessPointName: string;
  accessPointDirection: string;
  deviceCode: string;
  name: string;
  deviceType: string;
  status: "online" | "offline" | "maintenance" | "retired";
  lastSeenAt: string | null;
}

function AccessDevicesPage() {
  useDocumentTitle("access.devices.title");
  const auth = useAuthorization();
  const { locale, t } = useI18n();
  const qc = useQueryClient();
  const [open, setOpen] = React.useState(false);
  const [branchId, setBranchId] = React.useState(auth.accessibleBranches[0]?.id ?? "");
  const [accessPointId, setAccessPointId] = React.useState("");
  const [deviceCode, setDeviceCode] = React.useState("");
  const [name, setName] = React.useState("");
  const [deviceType, setDeviceType] = React.useState<
    "qr_scanner" | "barcode_scanner" | "rfid_reader" | "turnstile_controller" | "tablet"
  >("qr_scanner");

  const [oneTimeKey, setOneTimeKey] = React.useState<string | null>(null);
  const [copied, setCopied] = React.useState(false);

  const devicesQuery = useQuery({
    queryKey: membershipKeys.access.devices(),
    queryFn: () => listAccessDevicesFn({ data: {} }),
  });

  const pointsQuery = useQuery({
    queryKey: membershipKeys.access.points({ branchId }),
    queryFn: () => listAccessPointsFn({ data: { branchId: branchId || null } }),
    enabled: Boolean(branchId),
  });

  const createMutation = useMutation({
    mutationFn: createAccessDeviceFn,
    onSuccess: async (res) => {
      toast.success(t("access.devices.registered"));
      setOpen(false);
      setDeviceCode("");
      setName("");
      if (res.rawApiKey) setOneTimeKey(res.rawApiKey);
      await qc.invalidateQueries({ queryKey: membershipKeys.access.devices() });
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  const updateMutation = useMutation({
    mutationFn: updateAccessDeviceFn,
    onSuccess: async () => {
      toast.success(t("access.devices.statusUpdated"));
      await qc.invalidateQueries({ queryKey: membershipKeys.access.devices() });
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  const rotateMutation = useMutation({
    mutationFn: rotateAccessDeviceApiKeyFn,
    onSuccess: (res) => {
      toast.success(t("access.devices.keyRotated"));
      setOneTimeKey(res.rawApiKey);
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  const columns: ColumnDef<DeviceRow>[] = [
    {
      accessorKey: "name",
      header: t("access.devices.device"),
      cell: ({ row }) => (
        <div>
          <div className="font-medium">{row.original.name}</div>
          <span dir="ltr" className="inline-block font-mono text-xs text-muted-foreground">
            {row.original.deviceCode}
          </span>
        </div>
      ),
    },
    { accessorKey: "branchName", header: t("common.branch") },
    {
      accessorKey: "accessPointName",
      header: t("access.devices.accessPoint"),
      cell: ({ row }) => (
        <span>
          {row.original.accessPointName}{" "}
          <span className="text-xs text-muted-foreground">
            (
            {t(
              `access.enum.directionShort.${row.original.accessPointDirection}`,
              row.original.accessPointDirection,
            )}
            )
          </span>
        </span>
      ),
    },
    {
      accessorKey: "deviceType",
      header: t("access.devices.type"),
      cell: ({ row }) => (
        <Badge variant="outline">
          {t(
            `access.enum.deviceType.${row.original.deviceType}`,
            row.original.deviceType.replace(/_/g, " "),
          )}
        </Badge>
      ),
    },
    {
      accessorKey: "status",
      header: t("access.devices.status"),
      cell: ({ row }) => (
        <Badge
          variant={
            row.original.status === "online"
              ? "default"
              : row.original.status === "retired"
                ? "destructive"
                : "secondary"
          }
        >
          {t(`access.enum.deviceStatus.${row.original.status}`, row.original.status)}
        </Badge>
      ),
    },
    {
      accessorKey: "lastSeenAt",
      header: t("access.devices.lastSeen"),
      cell: ({ row }) =>
        row.original.lastSeenAt
          ? formatLocaleDateTime(row.original.lastSeenAt, locale)
          : t("access.devices.never"),
    },
    {
      id: "actions",
      header: "",
      cell: ({ row }) => (
        <div className="flex justify-end gap-1.5">
          <Button
            size="sm"
            variant="outline"
            disabled={rotateMutation.isPending || row.original.status === "retired"}
            onClick={() => rotateMutation.mutate({ data: { id: row.original.id } })}
          >
            <KeyRound className="size-3.5" aria-hidden="true" />
            {t("access.devices.rotateKey")}
          </Button>
          <Button
            size="sm"
            variant={row.original.status === "retired" ? "default" : "ghost"}
            disabled={updateMutation.isPending}
            onClick={() =>
              updateMutation.mutate({
                data: {
                  id: row.original.id,
                  status: row.original.status === "retired" ? "online" : "retired",
                },
              })
            }
          >
            {row.original.status === "retired"
              ? t("access.devices.reactivate")
              : t("access.devices.retire")}
          </Button>
        </div>
      ),
    },
  ];

  return (
    <ProtectedRoute permission="membership_access.manage_devices" screenCode="SCR-ACC-03">
      <div className="space-y-6">
        <PageHeader
          title={t("access.devices.title")}
          description={t("access.devices.subtitle")}
          actions={
            <div className="flex gap-2">
              <Button variant="outline" size="sm" asChild>
                <Link to="/access/points">{t("access.points.title")}</Link>
              </Button>
              <Button size="sm" onClick={() => setOpen(true)}>
                <Plus className="size-4" aria-hidden="true" />
                {t("access.devices.register")}
              </Button>
            </div>
          }
        />

        <DataTable
          columns={columns}
          data={devicesQuery.data ?? []}
          isLoading={devicesQuery.isPending}
          emptyMessage={t("access.devices.empty")}
        />

        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t("access.devices.dialogTitle")}</DialogTitle>
              <DialogDescription>{t("access.devices.dialogDescription")}</DialogDescription>
            </DialogHeader>
            <div className="space-y-3">
              <div className="space-y-1">
                <Label>{t("common.branch")}</Label>
                <Select
                  value={branchId}
                  onValueChange={(v) => {
                    setBranchId(v);
                    setAccessPointId("");
                  }}
                >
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
              <div className="space-y-1">
                <Label>{t("access.devices.accessPoint")}</Label>
                <Select value={accessPointId} onValueChange={setAccessPointId}>
                  <SelectTrigger>
                    <SelectValue placeholder={t("access.devices.selectAccessPoint")} />
                  </SelectTrigger>
                  <SelectContent>
                    {(pointsQuery.data ?? []).map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.name} ({t(`access.enum.directionShort.${p.direction}`, p.direction)})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {(pointsQuery.data ?? []).length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    {t("access.devices.createPointHint")}{" "}
                    <Link to="/access/points" className="underline">
                      {t("access.points.title")}
                    </Link>
                    .
                  </p>
                ) : null}
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label>{t("access.devices.code")}</Label>
                  <Input
                    dir="ltr"
                    placeholder={t("access.devices.codePlaceholder")}
                    value={deviceCode}
                    onChange={(e) => setDeviceCode(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label>{t("access.devices.name")}</Label>
                  <Input
                    placeholder={t("access.devices.namePlaceholder")}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                </div>
              </div>
              <div className="space-y-1">
                <Label>{t("access.devices.type")}</Label>
                <Select
                  value={deviceType}
                  onValueChange={(v) => setDeviceType(v as typeof deviceType)}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="qr_scanner">
                      {t("access.enum.deviceType.qr_scanner")}
                    </SelectItem>
                    <SelectItem value="tablet">{t("access.enum.deviceType.tablet")}</SelectItem>
                    <SelectItem value="turnstile_controller">
                      {t("access.enum.deviceType.turnstile_controller")}
                    </SelectItem>
                    <SelectItem value="barcode_scanner">
                      {t("access.enum.deviceType.barcode_scanner")}
                    </SelectItem>
                    <SelectItem value="rfid_reader">
                      {t("access.enum.deviceType.rfid_reader")}
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setOpen(false)}>
                {t("common.cancel")}
              </Button>
              <Button
                disabled={
                  createMutation.isPending ||
                  !branchId ||
                  !accessPointId ||
                  !deviceCode.trim() ||
                  !name.trim()
                }
                onClick={() =>
                  createMutation.mutate({
                    data: {
                      branchId,
                      accessPointId,
                      deviceCode: deviceCode.trim(),
                      name: name.trim(),
                      deviceType,
                      status: "online",
                      generateApiKey: true,
                    },
                  })
                }
              >
                {t("access.devices.registerAndIssue")}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <Dialog open={Boolean(oneTimeKey)} onOpenChange={(o) => !o && setOneTimeKey(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t("access.devices.oneTimeKeyTitle")}</DialogTitle>
              <DialogDescription>{t("access.devices.oneTimeKeyDescription")}</DialogDescription>
            </DialogHeader>
            <Alert>
              <AlertTitle dir="ltr" className="font-mono text-xs">
                x-device-api-key
              </AlertTitle>
              <AlertDescription className="flex items-center justify-between gap-2 pt-1">
                <code dir="ltr" className="truncate text-xs">
                  {oneTimeKey}
                </code>
                <Button
                  size="icon-sm"
                  variant="outline"
                  aria-label={t("access.devices.copyKeyAria")}
                  onClick={async () => {
                    if (!oneTimeKey) return;
                    await navigator.clipboard.writeText(oneTimeKey);
                    setCopied(true);
                    toast.success(t("access.devices.keyCopied"));
                    setTimeout(() => setCopied(false), 1800);
                  }}
                >
                  {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                </Button>
              </AlertDescription>
            </Alert>
            <DialogFooter>
              <Button onClick={() => setOneTimeKey(null)}>{t("access.devices.done")}</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </ProtectedRoute>
  );
}
