import * as React from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  HardDrive,
  Laptop,
  Loader2,
  RefreshCw,
  ShieldAlert,
  Wifi,
  WifiOff,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHeader } from "@/components/shared/page-header";
import { useI18n } from "@/lib/i18n";
import {
  attendanceLocalRepo,
  conflictCacheRepo,
  outboxRepo,
  paymentIntentLocalRepo,
} from "@/lib/offline/repositories";
import { syncEngine } from "@/lib/offline/sync-engine";
import type {
  LocalAttendanceRecord,
  LocalPaymentIntentRecord,
  SyncConflictRecord,
  SyncOperationRecord,
} from "@/lib/offline/types";
import { usePermission } from "@/hooks/use-permission";
import {
  listOfflinePaymentIntentsFn,
  listSyncConflictsFn,
  listSyncDevicesFn,
  resolveSyncConflictFn,
  reviewOfflinePaymentIntentFn,
  revokeSyncDeviceFn,
} from "@/server/functions/sync";
import { getAttentionCount, useSyncState } from "@/stores/sync-store";

export const Route = createFileRoute("/_app/sync/")({
  component: SyncCenterPage,
});

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 KB";
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function StatusBadge({ status }: { status: string }) {
  const s = status.toUpperCase();
  if (s === "SYNCED" || s === "VERIFIED" || s === "SERVER_VALIDATED" || s === "APPROVED") {
    return (
      <Badge variant="outline" className="border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400">
        {status}
      </Badge>
    );
  }
  if (s === "CONFLICT" || s === "REQUIRES_REVIEW" || s === "AWAITING_VERIFICATION") {
    return (
      <Badge variant="outline" className="border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300">
        {status.replace(/_/g, " ")}
      </Badge>
    );
  }
  if (s === "FAILED" || s === "REJECTED" || s === "DENIED" || s === "SYNC_FAILED") {
    return (
      <Badge variant="outline" className="border-destructive/40 bg-destructive/10 text-destructive">
        {status.replace(/_/g, " ")}
      </Badge>
    );
  }
  if (s === "PROCESSING") {
    return (
      <Badge variant="outline" className="border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300">
        {status}
      </Badge>
    );
  }
  return <Badge variant="secondary">{status.replace(/_/g, " ")}</Badge>;
}

function SyncCenterPage() {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const syncState = useSyncState();
  const attentionCount = getAttentionCount(syncState);

  const canResolveConflicts = usePermission("sync.resolve_conflict", syncState.activeBranchId);
  const canReviewAttendance = usePermission("sync.review_attendance", syncState.activeBranchId);
  const canReviewPayments = usePermission("sync.review_payment_intents", syncState.activeBranchId);
  const canManageDevices = usePermission("sync.manage_devices");

  const localDataQuery = useQuery({
    queryKey: [
      "sync",
      "local-idb",
      syncState.activeOrgId,
      syncState.isSyncing,
      syncState.lastSyncAt,
      syncState.pendingCount,
    ],
    queryFn: async () => {
      const orgId = syncState.activeOrgId;
      if (!orgId || typeof indexedDB === "undefined") {
        return {
          ops: [] as SyncOperationRecord[],
          attendance: [] as LocalAttendanceRecord[],
          intents: [] as LocalPaymentIntentRecord[],
          conflicts: [] as SyncConflictRecord[],
        };
      }
      const [ops, attendance, intents, conflicts] = await Promise.all([
        outboxRepo.listByOrg(orgId),
        attendanceLocalRepo.listRecent(orgId, 50),
        paymentIntentLocalRepo.list(orgId),
        conflictCacheRepo.list(orgId),
      ]);
      return { ops, attendance, intents, conflicts };
    },
  });

  const localOps = localDataQuery.data?.ops ?? [];
  const localAttendance = localDataQuery.data?.attendance ?? [];
  const localIntents = localDataQuery.data?.intents ?? [];
  const localConflicts = localDataQuery.data?.conflicts ?? [];

  const loadLocalData = React.useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: ["sync", "local-idb"] });
  }, [queryClient]);

  const serverConflictsQuery = useQuery({
    queryKey: ["sync", "conflicts", syncState.activeBranchId],
    queryFn: () => listSyncConflictsFn({ data: { branchId: syncState.activeBranchId } }),
    enabled: syncState.connectivity === "online",
    retry: false,
  });

  const serverIntentsQuery = useQuery({
    queryKey: ["sync", "payment-intents", syncState.activeBranchId],
    queryFn: () => listOfflinePaymentIntentsFn({ data: { branchId: syncState.activeBranchId } }),
    enabled: syncState.connectivity === "online",
    retry: false,
  });

  const serverDevicesQuery = useQuery({
    queryKey: ["sync", "devices"],
    queryFn: () => listSyncDevicesFn(),
    enabled: syncState.connectivity === "online",
    retry: false,
  });

  const resolveMutation = useMutation({
    mutationFn: (vars: {
      conflictId: string;
      resolution: "RESOLVED_SERVER" | "RESOLVED_LOCAL" | "APPROVED" | "REJECTED";
      notes?: string;
    }) => resolveSyncConflictFn({ data: vars }),
    onSuccess: () => {
      toast.success("Conflict resolution recorded.");
      void queryClient.invalidateQueries({ queryKey: ["sync"] });
      void loadLocalData();
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Resolution failed."),
  });

  const reviewIntentMutation = useMutation({
    mutationFn: (vars: { intentId: string; decision: "reject" | "cancel"; reason: string }) =>
      reviewOfflinePaymentIntentFn({ data: vars }),
    onSuccess: () => {
      toast.success("Payment intent updated.");
      void queryClient.invalidateQueries({ queryKey: ["sync"] });
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Action failed."),
  });

  const revokeDeviceMutation = useMutation({
    mutationFn: (deviceId: string) => revokeSyncDeviceFn({ data: { deviceId } }),
    onSuccess: () => {
      toast.success("Device revoked.");
      void queryClient.invalidateQueries({ queryKey: ["sync", "devices"] });
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Revocation failed."),
  });

  const handleRetryOp = async (id: string) => {
    const updated = await outboxRepo.resetForManualRetry(id);
    if (!updated) {
      toast.error("This operation cannot be retried automatically.");
      return;
    }
    await syncEngine.notifyOutboxChanged();
    await loadLocalData();
  };

  const handleRetryAll = async () => {
    const retryable = localOps.filter((o) => o.status === "FAILED" && !o.isPermanentError);
    for (const op of retryable) {
      await outboxRepo.resetForManualRetry(op.id);
    }
    await syncEngine.syncNow("manual_retry_all");
    await loadLocalData();
  };

  const pendingAndFailedOps = localOps.filter((o) => o.status !== "SYNCED");
  const syncedOps = localOps.filter((o) => o.status === "SYNCED");
  const conflicts =
    serverConflictsQuery.data && serverConflictsQuery.data.length > 0
      ? serverConflictsQuery.data
      : localConflicts;

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("sync.title")}
        description={t("sync.subtitle")}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={syncState.isSyncing || syncState.connectivity !== "online"}
              onClick={() => void handleRetryAll()}
            >
              {t("sync.action.retryAll")}
            </Button>
            <Button
              size="sm"
              disabled={syncState.isSyncing}
              onClick={async () => {
                await syncEngine.syncNow("sync_center_manual");
                await loadLocalData();
              }}
            >
              {syncState.isSyncing ? (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              ) : (
                <RefreshCw className="size-4" aria-hidden="true" />
              )}
              {t("sync.action.syncNow")}
            </Button>
          </div>
        }
      />

      {syncState.sessionExpired ? (
        <Alert variant="destructive">
          <ShieldAlert className="size-4" />
          <AlertTitle>{t("sync.status.sessionExpired")}</AlertTitle>
          <AlertDescription>
            Pending operations remain safely saved on this device and will sync after you sign back
            in.
          </AlertDescription>
        </Alert>
      ) : null}

      {/* Summary KPI cards */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1.5 text-xs">
              {syncState.connectivity === "online" ? (
                <Wifi className="size-3.5 text-emerald-600" />
              ) : (
                <WifiOff className="size-3.5 text-amber-600" />
              )}
              Connectivity
            </CardDescription>
            <CardTitle className="text-lg capitalize">
              {syncState.connectivity.replace(/_/g, " ")}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-muted-foreground text-xs">
            Last sync:{" "}
            {syncState.lastSyncAt
              ? new Date(syncState.lastSyncAt).toLocaleString()
              : "Not yet synced"}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1.5 text-xs">
              <Clock className="size-3.5 text-amber-600" />
              Pending Queue
            </CardDescription>
            <CardTitle className="text-lg">{syncState.pendingCount}</CardTitle>
          </CardHeader>
          <CardContent className="text-muted-foreground text-xs">
            {syncState.processingCount} syncing · {syncState.failedCount} failed
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1.5 text-xs">
              <AlertTriangle className="size-3.5 text-orange-600" />
              Needs Attention
            </CardDescription>
            <CardTitle className="text-lg">{attentionCount}</CardTitle>
          </CardHeader>
          <CardContent className="text-muted-foreground text-xs">
            {syncState.conflictCount} conflicts · {syncState.reviewCount} review
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1.5 text-xs">
              <HardDrive className="size-3.5" />
              Local Storage
            </CardDescription>
            <CardTitle className="text-lg">{formatBytes(syncState.storageUsageBytes)}</CardTitle>
          </CardHeader>
          <CardContent className="text-muted-foreground text-xs">
            {syncState.storageQuotaBytes > 0
              ? `of ${formatBytes(syncState.storageQuotaBytes)} quota`
              : "IndexedDB ready"}
          </CardContent>
        </Card>
      </div>

      <Tabs defaultValue="queue" className="space-y-4">
        <TabsList className="flex h-auto w-full flex-wrap justify-start gap-1">
          <TabsTrigger value="queue">Queue ({pendingAndFailedOps.length})</TabsTrigger>
          <TabsTrigger value="conflicts">Conflicts &amp; Review ({conflicts.length})</TabsTrigger>
          <TabsTrigger value="attendance">Local Attendance ({localAttendance.length})</TabsTrigger>
          <TabsTrigger value="payments">
            Payment Intents ({(serverIntentsQuery.data?.length ?? 0) + localIntents.length})
          </TabsTrigger>
          <TabsTrigger value="history">Synced ({syncedOps.length})</TabsTrigger>
          <TabsTrigger value="devices">Devices</TabsTrigger>
        </TabsList>

        <TabsContent value="queue" className="space-y-3">
          {pendingAndFailedOps.length === 0 ? (
            <Card>
              <CardContent className="flex flex-col items-center gap-2 py-10 text-center">
                <CheckCircle2 className="size-8 text-emerald-500" />
                <p className="font-medium">{t("sync.status.synced")}</p>
                <p className="text-muted-foreground text-sm">No pending or failed local operations.</p>
              </CardContent>
            </Card>
          ) : (
            pendingAndFailedOps.map((op) => (
              <Card key={op.id}>
                <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium capitalize">
                        {op.entityType.replace(/_/g, " ")} · {op.operationType}
                      </span>
                      <StatusBadge status={op.status} />
                    </div>
                    <p className="text-muted-foreground truncate text-xs">
                      Captured: {new Date(op.clientCapturedAt).toLocaleString()} · Retries:{" "}
                      {op.retryCount}/{op.maxRetries}
                    </p>
                    {op.lastError ? (
                      <p className="text-destructive text-xs">{op.lastError}</p>
                    ) : null}
                  </div>
                  {!op.isPermanentError && op.status === "FAILED" ? (
                    <Button size="sm" variant="outline" onClick={() => void handleRetryOp(op.id)}>
                      <RefreshCw className="size-3.5" aria-hidden="true" />
                      {t("sync.action.retry")}
                    </Button>
                  ) : null}
                </CardContent>
              </Card>
            ))
          )}
        </TabsContent>

        <TabsContent value="conflicts" className="space-y-3">
          {conflicts.length === 0 ? (
            <Card>
              <CardContent className="text-muted-foreground py-10 text-center text-sm">
                No conflicts or review items.
              </CardContent>
            </Card>
          ) : (
            conflicts.map((c) => {
              const canAct =
                c.resolutionStatus === "OPEN" &&
                (c.entityType === "attendance_event" ? canReviewAttendance : canResolveConflicts);
              return (
                <Card key={c.id}>
                  <CardHeader className="pb-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <CardTitle className="text-sm capitalize">
                        {c.entityType.replace(/_/g, " ")} — {c.conflictReason.replace(/_/g, " ")}
                      </CardTitle>
                      <StatusBadge status={c.resolutionStatus} />
                    </div>
                    <CardDescription className="text-xs">
                      {new Date(c.createdAt).toLocaleString()}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <div className="grid gap-3 md:grid-cols-2">
                      <div className="bg-muted/40 rounded-md border p-2.5">
                        <p className="text-muted-foreground mb-1 text-[11px] font-medium uppercase">
                          Local value
                        </p>
                        <pre className="max-h-40 overflow-auto text-[11px]">
                          {JSON.stringify(c.localSnapshot, null, 2)}
                        </pre>
                      </div>
                      <div className="bg-muted/40 rounded-md border p-2.5">
                        <p className="text-muted-foreground mb-1 text-[11px] font-medium uppercase">
                          Server value
                        </p>
                        <pre className="max-h-40 overflow-auto text-[11px]">
                          {JSON.stringify(c.serverSnapshot, null, 2)}
                        </pre>
                      </div>
                    </div>
                    {canAct ? (
                      <div className="flex flex-wrap gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={resolveMutation.isPending}
                          onClick={() =>
                            resolveMutation.mutate({
                              conflictId: c.id,
                              resolution:
                                c.entityType === "attendance_event" ? "APPROVED" : "RESOLVED_SERVER",
                            })
                          }
                        >
                          {c.entityType === "attendance_event" ? "Approve exception" : "Keep server"}
                        </Button>
                        <Button
                          size="sm"
                          variant="destructive"
                          disabled={resolveMutation.isPending}
                          onClick={() =>
                            resolveMutation.mutate({
                              conflictId: c.id,
                              resolution: "REJECTED",
                            })
                          }
                        >
                          <XCircle className="size-3.5" aria-hidden="true" />
                          Reject
                        </Button>
                      </div>
                    ) : null}
                  </CardContent>
                </Card>
              );
            })
          )}
        </TabsContent>

        <TabsContent value="attendance" className="space-y-3">
          <Alert>
            <AlertTriangle className="size-4" />
            <AlertTitle>{t("sync.provisionalNotice")}</AlertTitle>
            <AlertDescription>
              Offline attendance events are never treated as guaranteed authorization for physical
              entry until validated by the server.
            </AlertDescription>
          </Alert>
          {localAttendance.length === 0 ? (
            <Card>
              <CardContent className="text-muted-foreground py-8 text-center text-sm">
                No locally recorded attendance events on this device.
              </CardContent>
            </Card>
          ) : (
            localAttendance.map((a) => (
              <Card key={a.clientEventId}>
                <CardContent className="flex flex-wrap items-center justify-between gap-2 p-4 text-sm">
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2 font-medium">
                      <span>{a.memberLabel ?? a.memberId ?? "QR Scan"}</span>
                      <StatusBadge status={a.verificationState} />
                      {a.isDynamicQr ? <Badge variant="secondary">Dynamic QR</Badge> : null}
                    </div>
                    <p className="text-muted-foreground text-xs">
                      Captured: {new Date(a.deviceCapturedAt).toLocaleString()}
                      {a.serverTimestamp
                        ? ` · Verified: ${new Date(a.serverTimestamp).toLocaleString()}`
                        : ""}
                    </p>
                    {a.serverMessage ? (
                      <p className="text-xs text-amber-700 dark:text-amber-300">{a.serverMessage}</p>
                    ) : null}
                  </div>
                </CardContent>
              </Card>
            ))
          )}
        </TabsContent>

        <TabsContent value="payments" className="space-y-3">
          <Alert>
            <AlertTriangle className="size-4" />
            <AlertTitle>Server-authoritative financial policy</AlertTitle>
            <AlertDescription>{t("sync.paymentNotice")}</AlertDescription>
          </Alert>
          {(serverIntentsQuery.data ?? []).map((pi) => (
            <Card key={pi.id}>
              <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2 font-medium">
                    <span>
                      {(pi.amountCents / 100).toFixed(2)} {pi.currency} ·{" "}
                      {pi.paymentMethod.replace(/_/g, " ")}
                    </span>
                    <StatusBadge status={pi.status} />
                  </div>
                  <p className="text-muted-foreground text-xs">
                    Captured: {new Date(pi.clientCapturedAt).toLocaleString()}
                    {pi.transferReference ? ` · Ref: ${pi.transferReference}` : ""}
                  </p>
                </div>
                {canReviewPayments && pi.status === "awaiting_verification" ? (
                  <Button
                    size="sm"
                    variant="destructive"
                    disabled={reviewIntentMutation.isPending}
                    onClick={() =>
                      reviewIntentMutation.mutate({
                        intentId: pi.id,
                        decision: "reject",
                        reason: "Rejected during Sync Center review",
                      })
                    }
                  >
                    Reject
                  </Button>
                ) : null}
              </CardContent>
            </Card>
          ))}
          {localIntents.filter((i) => i.status === "LOCAL_PENDING" || i.status === "SYNC_FAILED").map((li) => (
            <Card key={li.clientIntentId}>
              <CardContent className="flex flex-wrap items-center justify-between gap-2 p-4 text-sm">
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2 font-medium">
                    <span>
                      {(li.amountCents / 100).toFixed(2)} {li.currency} ·{" "}
                      {li.paymentMethod.replace(/_/g, " ")}
                    </span>
                    <StatusBadge status={li.status} />
                  </div>
                  <p className="text-muted-foreground text-xs">
                    Saved locally: {new Date(li.clientCapturedAt).toLocaleString()}
                  </p>
                </div>
              </CardContent>
            </Card>
          ))}
          {(serverIntentsQuery.data?.length ?? 0) === 0 && localIntents.length === 0 ? (
            <Card>
              <CardContent className="text-muted-foreground py-8 text-center text-sm">
                No provisional offline payment intents recorded.
              </CardContent>
            </Card>
          ) : null}
        </TabsContent>

        <TabsContent value="history" className="space-y-2">
          {syncedOps.length === 0 ? (
            <Card>
              <CardContent className="text-muted-foreground py-8 text-center text-sm">
                No synchronized operations recorded yet on this device.
              </CardContent>
            </Card>
          ) : (
            syncedOps.slice(0, 50).map((op) => (
              <Card key={op.id}>
                <CardContent className="flex flex-wrap items-center justify-between gap-2 p-3 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium capitalize">
                      {op.entityType.replace(/_/g, " ")} · {op.operationType}
                    </span>
                    <StatusBadge status={op.status} />
                  </div>
                  <span className="text-muted-foreground">
                    Synced: {op.serverTimestamp ? new Date(op.serverTimestamp).toLocaleString() : "—"}
                  </span>
                </CardContent>
              </Card>
            ))
          )}
        </TabsContent>

        <TabsContent value="devices" className="space-y-2">
          {(serverDevicesQuery.data ?? []).map((dev) => (
            <Card key={dev.id}>
              <CardContent className="flex flex-wrap items-center justify-between gap-2 p-4 text-sm">
                <div className="flex items-center gap-3">
                  <Laptop className="text-muted-foreground size-5 shrink-0" />
                  <div>
                    <div className="flex flex-wrap items-center gap-2 font-medium">
                      <span>{dev.deviceLabel}</span>
                      {dev.isRevoked ? <Badge variant="destructive">Revoked</Badge> : null}
                    </div>
                    <p className="text-muted-foreground text-xs">
                      {dev.platform} · Last seen: {new Date(dev.lastSeenAt).toLocaleString()}
                    </p>
                  </div>
                </div>
                {canManageDevices && !dev.isRevoked ? (
                  <Button
                    size="sm"
                    variant="destructive"
                    disabled={revokeDeviceMutation.isPending}
                    onClick={() => revokeDeviceMutation.mutate(dev.id)}
                  >
                    Revoke
                  </Button>
                ) : null}
              </CardContent>
            </Card>
          ))}
          {(serverDevicesQuery.data?.length ?? 0) === 0 ? (
            <Card>
              <CardContent className="text-muted-foreground py-8 text-center text-sm">
                {syncState.connectivity === "online"
                  ? "No registered sync devices yet."
                  : "Device management is available when online."}
              </CardContent>
            </Card>
          ) : null}
        </TabsContent>
      </Tabs>
    </div>
  );
}
