import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  History,
  QrCode,
  Search,
  Settings2,
  ShieldAlert,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { PermissionGuard, ProtectedRoute } from "@/components/auth/permission-guard";
import { DataTable } from "@/components/shared/data-table";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { CameraQrScanner } from "@/features/access/components/camera-qr-scanner";
import { membersListQueryOptions } from "@/features/members/queries";
import { useAttendanceRealtime } from "@/hooks/use-attendance-realtime";
import { useAuthorization } from "@/hooks/use-permission";
import { getErrorMessage } from "@/lib/errors";
import { useI18n } from "@/lib/i18n";
import { queueOfflineAttendanceEvent } from "@/lib/offline/operations";
import { membershipKeys } from "@/lib/query-keys";
import { useSyncState } from "@/stores/sync-store";
import {
  listAccessAttemptsFn,
  listAccessDevicesFn,
  listAccessPointsFn,
  overrideAccessAndCheckInFn,
  validateMembershipAccessFn,
} from "@/server/functions/access";
import { checkInFn } from "@/server/functions/attendance";

export const Route = createFileRoute("/_app/access/")({
  head: () => ({ meta: [{ title: `Access Scanner · ${APP_NAME}` }] }),
  component: AccessScannerPage,
});

interface AttemptRow {
  id: string;
  branchName: string;
  memberName: string | null;
  memberNumber: string | null;
  entryMethod: string;
  accessResult: string;
  decision: string | null;
  denialReasonCode: string | null;
  denialReasonMessage: string | null;
  denialReasonMessageAr: string | null;
  deviceName: string | null;
  evaluatedAt: string;
}

function AccessScannerPage() {
  const auth = useAuthorization();
  const { locale } = useI18n();
  const queryClient = useQueryClient();
  const syncState = useSyncState();

  const [branchId, setBranchId] = React.useState(auth.accessibleBranches[0]?.id ?? "");
  const [accessPointId, setAccessPointId] = React.useState<string>("none");
  const [deviceId, setDeviceId] = React.useState<string>("none");
  const [scanMode, setScanMode] = React.useState<"auto" | "check_in" | "check_out">("auto");
  const [qrInput, setQrInput] = React.useState("");
  const [memberSearch, setMemberSearch] = React.useState("");
  const [autoCheckIn, setAutoCheckIn] = React.useState(true);
  const [overrideOpen, setOverrideOpen] = React.useState(false);
  const [overrideMemberId, setOverrideMemberId] = React.useState("");
  const [overrideReason, setOverrideReason] = React.useState("");
  const [networkError, setNetworkError] = React.useState<string | null>(null);

  const effectiveBranchId = branchId || auth.accessibleBranches[0]?.id || "";
  useAttendanceRealtime(auth.organizationId, effectiveBranchId, Boolean(effectiveBranchId));

  const canCheckIn =
    auth.hasPermission("attendance.check_in") || auth.hasPermission("attendance.checkin");

  const pointsQuery = useQuery({
    queryKey: membershipKeys.access.points({ branchId: effectiveBranchId }),
    queryFn: () => listAccessPointsFn({ data: { branchId: effectiveBranchId || null } }),
    enabled: Boolean(effectiveBranchId),
  });

  const devicesQuery = useQuery({
    queryKey: membershipKeys.access.devices({ branchId: effectiveBranchId }),
    queryFn: () => listAccessDevicesFn({ data: { branchId: effectiveBranchId || null } }),
    enabled: Boolean(effectiveBranchId),
  });

  const membersQuery = useQuery({
    ...membersListQueryOptions({ query: memberSearch.trim() || undefined, page: 1, pageSize: 10 }),
    enabled: memberSearch.trim().length >= 2,
  });

  const attemptsQuery = useQuery({
    queryKey: membershipKeys.access.attempts({ branchId: effectiveBranchId }),
    queryFn: () =>
      listAccessAttemptsFn({ data: { branchId: effectiveBranchId || null, page: 1, pageSize: 20 } }),
  });

  const refreshLogs = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: membershipKeys.access.all() }),
      queryClient.invalidateQueries({ queryKey: membershipKeys.attendance.all() }),
    ]);
  };

  const validateMutation = useMutation({
    mutationFn: validateMembershipAccessFn,
    onMutate: () => setNetworkError(null),
    onSuccess: async (res) => {
      setQrInput("");
      await refreshLogs();
      if (res.result === "allowed") {
        if (res.actionPerformed === "check_out") {
          toast.success("Member checked out successfully");
        } else {
          toast.success(
            res.attendanceRecordId ? "Access Allowed — Checked In" : "Access Allowed",
          );
        }
      } else if (res.decision === "ALREADY_CHECKED_IN" || res.denialReasonCode === "DUPLICATE_CHECKIN") {
        toast.warning(
          locale === "ar"
            ? (res.denialReasonMessageAr ?? res.denialReasonMessage ?? "Already checked in")
            : (res.denialReasonMessage ?? "Already checked in"),
        );
      } else {
        toast.error(
          locale === "ar"
            ? (res.denialReasonMessageAr ?? res.denialReasonMessage ?? "Access Denied")
            : (res.denialReasonMessage ?? "Access Denied"),
        );
      }
    },
    onError: (err) => {
      const msg = getErrorMessage(err);
      setNetworkError(msg);
      toast.error(msg);
    },
  });

  const checkInMutation = useMutation({
    mutationFn: checkInFn,
    onSuccess: async () => {
      toast.success("Member checked in");
      await refreshLogs();
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const overrideMutation = useMutation({
    mutationFn: overrideAccessAndCheckInFn,
    onSuccess: async () => {
      toast.warning("Emergency override logged & member checked in");
      setOverrideOpen(false);
      setOverrideReason("");
      await refreshLogs();
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const submitQr = React.useCallback(
    (token: string) => {
      if (!effectiveBranchId || !token.trim() || validateMutation.isPending) return;
      const isOffline =
        (typeof navigator !== "undefined" && !navigator.onLine) ||
        syncState.connectivity !== "online";
      if (isOffline && syncState.activeUserId && auth.organizationId) {
        void queueOfflineAttendanceEvent({
          userId: syncState.activeUserId,
          orgId: auth.organizationId,
          branchId: effectiveBranchId,
          qrToken: token.trim(),
          entryMethod: "qr",
          scanMode,
        }).then(() => {
          setQrInput("");
          toast.warning("Saved locally (Provisional — NOT server verified). Will validate when online.");
        });
        return;
      }
      validateMutation.mutate({
        data: {
          branchId: effectiveBranchId,
          accessPointId: accessPointId !== "none" ? accessPointId : null,
          deviceId: deviceId !== "none" ? deviceId : null,
          entryMethod: "qr",
          qrToken: token.trim(),
          scanMode,
          autoCheckIn: autoCheckIn && canCheckIn,
          requestId: crypto.randomUUID(),
          idempotencyKey: `scan-${crypto.randomUUID()}`,
        },
      });
    },
    [
      effectiveBranchId,
      accessPointId,
      deviceId,
      scanMode,
      autoCheckIn,
      canCheckIn,
      validateMutation,
      syncState.connectivity,
      syncState.activeUserId,
      auth.organizationId,
    ],
  );

  const attemptColumns: ColumnDef<AttemptRow>[] = [
    {
      accessorKey: "evaluatedAt",
      header: "Time",
      cell: ({ row }) => new Date(row.original.evaluatedAt).toLocaleTimeString(),
    },
    {
      accessorKey: "memberName",
      header: "Member",
      cell: ({ row }) =>
        row.original.memberName
          ? `${row.original.memberName} (${row.original.memberNumber})`
          : "Unknown / Forged QR",
    },
    { accessorKey: "branchName", header: "Branch" },
    {
      accessorKey: "entryMethod",
      header: "Method",
      cell: ({ row }) => (
        <Badge variant="outline" className="capitalize">
          {row.original.entryMethod.replace("_", " ")}
        </Badge>
      ),
    },
    {
      accessorKey: "deviceName",
      header: "Device",
      cell: ({ row }) => row.original.deviceName ?? "—",
    },
    {
      accessorKey: "accessResult",
      header: "Decision",
      cell: ({ row }) => {
        const d = row.original.decision;
        const variant =
          row.original.accessResult === "allowed"
            ? "default"
            : d === "ALREADY_CHECKED_IN" || d === "MANUAL_REVIEW_REQUIRED"
              ? "secondary"
              : "destructive";
        return (
          <Badge variant={variant} className="capitalize">
            {(d ?? row.original.accessResult).replace(/_/g, " ").toLowerCase()}
          </Badge>
        );
      },
    },
    {
      accessorKey: "denialReasonMessage",
      header: "Reason",
      cell: ({ row }) =>
        (locale === "ar"
          ? row.original.denialReasonMessageAr ?? row.original.denialReasonMessage
          : row.original.denialReasonMessage) ?? "—",
    },
  ];

  const decision = validateMutation.data;

  return (
    <ProtectedRoute permission="membership_access.validate" screenCode="SCR-ACC-01">
      <div className="space-y-6">
        <PageHeader
          title="QR Attendance Scanner"
          description="Live camera, USB scanner, and manual member validation backed by the atomic Access Eligibility Engine."
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" size="sm" asChild>
                <Link to="/access/devices">
                  <Cpu className="size-4" aria-hidden="true" />
                  Devices
                </Link>
              </Button>
              <Button variant="outline" size="sm" asChild>
                <Link to="/access/logs">
                  <History className="size-4" aria-hidden="true" />
                  Scan Logs
                </Link>
              </Button>
              <Button variant="outline" size="sm" asChild>
                <Link to="/access/policies">
                  <Settings2 className="size-4" aria-hidden="true" />
                  Policies
                </Link>
              </Button>
            </div>
          }
        />

        {/* Branch / Access Point / Device / Mode Bar */}
        <Card>
          <CardContent className="grid gap-3 pt-5 sm:grid-cols-2 lg:grid-cols-5">
            <div className="space-y-1">
              <Label className="text-xs">Branch</Label>
              <Select value={effectiveBranchId} onValueChange={(v) => { setBranchId(v); setAccessPointId("none"); setDeviceId("none"); }}>
                <SelectTrigger><SelectValue placeholder="Select branch" /></SelectTrigger>
                <SelectContent>
                  {auth.accessibleBranches.map((b) => (
                    <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Access Point</Label>
              <Select value={accessPointId} onValueChange={setAccessPointId}>
                <SelectTrigger><SelectValue placeholder="Optional gate" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Any / Front Desk</SelectItem>
                  {(pointsQuery.data ?? []).map((p) => (
                    <SelectItem key={p.id} value={p.id}>{p.name} ({p.direction})</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Scanner Device</Label>
              <Select value={deviceId} onValueChange={setDeviceId}>
                <SelectTrigger><SelectValue placeholder="Optional device" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Browser Session</SelectItem>
                  {(devicesQuery.data ?? []).map((d) => (
                    <SelectItem key={d.id} value={d.id}>{d.name} ({d.deviceCode})</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Scan Mode</Label>
              <Select value={scanMode} onValueChange={(v) => setScanMode(v as "auto" | "check_in" | "check_out")}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="auto">Auto (In / Out)</SelectItem>
                  <SelectItem value="check_in">Check-In Only</SelectItem>
                  <SelectItem value="check_out">Check-Out Only</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-end gap-2 pb-1">
              <Switch
                id="acc-auto-ci"
                checked={autoCheckIn && canCheckIn}
                disabled={!canCheckIn}
                onCheckedChange={setAutoCheckIn}
              />
              <Label htmlFor="acc-auto-ci" className="text-xs">Auto check-in</Label>
            </div>
          </CardContent>
        </Card>

        {networkError ? (
          <Card className="border-destructive/50 bg-destructive/5">
            <CardContent className="flex items-center gap-2 py-3 text-sm text-destructive">
              <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
              <span>{networkError}</span>
            </CardContent>
          </Card>
        ) : null}

        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <QrCode className="size-4" aria-hidden="true" />
                Scan QR Credential (Camera or USB)
              </CardTitle>
              <CardDescription>
                Supports dynamic HMAC tokens (`gmd_v1.…`) and static cards (`gml_…`). Zero PII decoded on client.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <CameraQrScanner
                disabled={!effectiveBranchId || validateMutation.isPending}
                onScan={submitQr}
              />
              <form
                className="flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  submitQr(qrInput);
                }}
              >
                <Input
                  autoFocus
                  placeholder="Scan with USB wedge or paste QR token…"
                  value={qrInput}
                  onChange={(e) => setQrInput(e.target.value)}
                />
                <Button type="submit" disabled={validateMutation.isPending || !effectiveBranchId || !qrInput.trim()}>
                  {validateMutation.isPending ? "Checking…" : "Validate"}
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Search className="size-4" aria-hidden="true" />
                Manual Member Search
              </CardTitle>
              <CardDescription>Runs the exact same authoritative Access Eligibility Engine.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <Input
                placeholder="Type name, phone, member code, or national ID…"
                value={memberSearch}
                onChange={(e) => setMemberSearch(e.target.value)}
              />
              {memberSearch.trim().length >= 2 && (membersQuery.data?.items ?? []).length > 0 ? (
                <ul className="space-y-1.5">
                  {membersQuery.data!.items.map((m) => (
                    <li
                      key={m.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-2 text-sm"
                    >
                      <div>
                        <span className="font-medium">{m.fullName}</span>{" "}
                        <span className="font-mono text-xs text-muted-foreground">({m.memberNumber})</span>
                      </div>
                      <div className="flex gap-1.5">
                        <Button
                          size="sm"
                          disabled={validateMutation.isPending || !effectiveBranchId}
                          onClick={() =>
                            validateMutation.mutate({
                              data: {
                                branchId: effectiveBranchId,
                                accessPointId: accessPointId !== "none" ? accessPointId : null,
                                deviceId: deviceId !== "none" ? deviceId : null,
                                entryMethod: "manual_search",
                                memberId: m.id,
                                scanMode,
                                autoCheckIn: autoCheckIn && canCheckIn,
                                requestId: crypto.randomUUID(),
                                idempotencyKey: `manual-${crypto.randomUUID()}`,
                              },
                            })
                          }
                        >
                          Validate
                        </Button>
                        <PermissionGuard permission="membership_access.override">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setOverrideMemberId(m.id);
                              setOverrideOpen(true);
                            }}
                          >
                            <ShieldAlert className="size-3.5" aria-hidden="true" />
                          </Button>
                        </PermissionGuard>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : null}
            </CardContent>
          </Card>
        </div>

        {/* Rich Decision Result Card */}
        {decision ? (
          <Card
            className={
              decision.result === "allowed"
                ? "border-emerald-500/60 bg-emerald-500/5"
                : decision.decision === "ALREADY_CHECKED_IN" || decision.denialReasonCode === "DUPLICATE_CHECKIN"
                  ? "border-amber-500/60 bg-amber-500/5"
                  : "border-destructive/60 bg-destructive/5"
            }
          >
            <CardContent className="flex flex-wrap items-center justify-between gap-4 py-5">
              <div className="flex items-start gap-4">
                {decision.member?.photoUrl ? (
                  <img
                    src={decision.member.photoUrl}
                    alt={decision.member.fullName}
                    className="size-16 rounded-full border object-cover"
                  />
                ) : null}
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    {decision.result === "allowed" ? (
                      <CheckCircle2 className="size-6 text-emerald-600" aria-hidden="true" />
                    ) : decision.decision === "ALREADY_CHECKED_IN" || decision.denialReasonCode === "DUPLICATE_CHECKIN" ? (
                      <AlertTriangle className="size-6 text-amber-600" aria-hidden="true" />
                    ) : (
                      <XCircle className="size-6 text-destructive" aria-hidden="true" />
                    )}
                    <h3 className="text-lg font-bold">
                      {decision.result === "allowed"
                        ? decision.actionPerformed === "check_out"
                          ? "Checked Out"
                          : "Access Allowed"
                        : decision.decision === "ALREADY_CHECKED_IN"
                          ? "Already Checked In"
                          : "Access Denied"}
                    </h3>
                    {decision.denialReasonCode ? (
                      <Badge variant="outline" className="font-mono text-xs">{decision.denialReasonCode}</Badge>
                    ) : null}
                  </div>

                  {decision.denialReasonMessage ? (
                    <div className="text-sm font-medium">
                      <p>{decision.denialReasonMessage}</p>
                      {decision.denialReasonMessageAr ? (
                        <p dir="rtl" className="text-muted-foreground">{decision.denialReasonMessageAr}</p>
                      ) : null}
                    </div>
                  ) : null}

                  {decision.member ? (
                    <p className="text-sm">
                      <strong>{decision.member.fullName}</strong> ({decision.member.memberNumber}) · Status:{" "}
                      <span className="capitalize">{decision.member.status}</span>
                      {decision.member.homeBranchName ? ` · Home: ${decision.member.homeBranchName}` : ""}
                    </p>
                  ) : (
                    <p className="text-sm text-muted-foreground">No member matched (security event logged).</p>
                  )}

                  {decision.subscription ? (
                    <p className="text-xs text-muted-foreground">
                      Plan: <strong>{decision.subscription.planName}</strong> · Status:{" "}
                      <span className="capitalize">{decision.subscription.status}</span> · Valid:{" "}
                      {decision.subscription.startDate} → {decision.subscription.endDate}
                    </p>
                  ) : null}

                  <p className="text-xs text-muted-foreground">
                    Branch: {decision.branch.name} · Server time: {new Date(decision.evaluatedAt).toLocaleString()}
                  </p>
                </div>
              </div>

              {decision.result === "allowed" &&
              decision.actionPerformed === "validate_only" &&
              !decision.duplicateOpenSession ? (
                <PermissionGuard permission="attendance.check_in">
                  <Button
                    disabled={checkInMutation.isPending}
                    onClick={() => checkInMutation.mutate({ data: { attemptId: decision.attemptId } })}
                  >
                    Check In Now
                  </Button>
                </PermissionGuard>
              ) : null}
            </CardContent>
          </Card>
        ) : null}

        <div className="space-y-3">
          <h2 className="text-base font-semibold">Recent Scan Attempts</h2>
          <DataTable
            columns={attemptColumns}
            data={attemptsQuery.data?.items ?? []}
            isLoading={attemptsQuery.isPending}
            emptyMessage="No access attempts recorded yet."
          />
        </div>

        <Dialog open={overrideOpen} onOpenChange={setOverrideOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Emergency Access Override</DialogTitle>
              <DialogDescription>
                Generates a high-severity security event and permanent audit log entry.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-2">
              <Label htmlFor="ov-reason">Mandatory Override Reason *</Label>
              <Textarea
                id="ov-reason"
                value={overrideReason}
                onChange={(e) => setOverrideReason(e.target.value)}
                placeholder="Explain why emergency access is granted (min 5 characters)"
              />
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setOverrideOpen(false)}>Cancel</Button>
              <Button
                variant="destructive"
                disabled={overrideMutation.isPending || overrideReason.trim().length < 5}
                onClick={() =>
                  overrideMutation.mutate({
                    data: {
                      branchId: effectiveBranchId,
                      memberId: overrideMemberId,
                      reason: overrideReason.trim(),
                    },
                  })
                }
              >
                Grant Override & Check In
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </ProtectedRoute>
  );
}
