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
import { useDocumentTitle } from "@/hooks/use-document-title";
import { usePermission } from "@/hooks/use-permission";
import { useI18n } from "@/lib/i18n";
import {
  formatLocaleDateTime,
  formatLocaleNumber,
  getLocalizedErrorMessage,
} from "@/lib/i18n-utils";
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

function formatBytes(bytes: number, locale: "en" | "ar"): string {
  if (!bytes || bytes <= 0) return `${formatLocaleNumber(0, locale)} KB`;
  if (bytes < 1024 * 1024) {
    return `${formatLocaleNumber(bytes / 1024, locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} KB`;
  }
  return `${formatLocaleNumber(bytes / (1024 * 1024), locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} MB`;
}

function StatusBadge({ status }: { status: string }) {
  const { t } = useI18n();
  const s = status.toUpperCase();
  const label = t(`sync.enum.status.${s}`, status.replace(/_/g, " "));
  if (s === "SYNCED" || s === "VERIFIED" || s === "SERVER_VALIDATED" || s === "APPROVED") {
    return (
      <Badge
        variant="outline"
        className="border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
      >
        {label}
      </Badge>
    );
  }
  if (s === "CONFLICT" || s === "REQUIRES_REVIEW" || s === "AWAITING_VERIFICATION") {
    return (
      <Badge
        variant="outline"
        className="border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
      >
        {label}
      </Badge>
    );
  }
  if (s === "FAILED" || s === "REJECTED" || s === "DENIED" || s === "SYNC_FAILED") {
    return (
      <Badge
        variant="outline"
        className="border-destructive/40 bg-destructive/10 text-destructive"
      >
        {label}
      </Badge>
    );
  }
  if (s === "PROCESSING") {
    return (
      <Badge
        variant="outline"
        className="border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300"
      >
        {label}
      </Badge>
    );
  }
  return <Badge variant="secondary">{label}</Badge>;
}

function SyncCenterPage() {
  useDocumentTitle("sync.title");
  const { locale, t } = useI18n();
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
      toast.success(t("sync.toast.conflictResolved"));
      void queryClient.invalidateQueries({ queryKey: ["sync"] });
      void loadLocalData();
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  const reviewIntentMutation = useMutation({
    mutationFn: (vars: { intentId: string; decision: "reject" | "cancel"; reason: string }) =>
      reviewOfflinePaymentIntentFn({ data: vars }),
    onSuccess: () => {
      toast.success(t("sync.toast.intentUpdated"));
      void queryClient.invalidateQueries({ queryKey: ["sync"] });
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  const revokeDeviceMutation = useMutation({
    mutationFn: (deviceId: string) => revokeSyncDeviceFn({ data: { deviceId } }),
    onSuccess: () => {
      toast.success(t("sync.toast.deviceRevoked"));
      void queryClient.invalidateQueries({ queryKey: ["sync", "devices"] });
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  const handleRetryOp = async (id: string) => {
    const updated = await outboxRepo.resetForManualRetry(id);
    if (!updated) {
      toast.error(t("sync.toast.cannotRetry"));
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

  const formatEntityType = (val: string) =>
    t(`sync.enum.entityType.${val.toLowerCase()}`, val.replace(/_/g, " "));
  const formatOpType = (val: string) =>
    t(`sync.enum.operationType.${val.toLowerCase()}`, val.replace(/_/g, " "));
  const formatPaymentMethod = (val: string) =>
    t(`sync.enum.paymentMethod.${val.toLowerCase()}`, val.replace(/_/g, " "));
  const formatConflictReason = (val: string) =>
    t(`sync.enum.conflictReason.${val.toLowerCase()}`, val.replace(/_/g, " "));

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
          <ShieldAlert className="size-4" aria-hidden="true" />
          <AlertTitle>{t("sync.status.sessionExpired")}</AlertTitle>
          <AlertDescription>{t("sync.sessionExpiredDesc")}</AlertDescription>
        </Alert>
      ) : null}

      {/* Summary KPI cards */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1.5 text-xs">
              {syncState.connectivity === "online" ? (
                <Wifi className="size-3.5 text-emerald-600" aria-hidden="true" />
              ) : (
                <WifiOff className="size-3.5 text-amber-600" aria-hidden="true" />
              )}
              {t("sync.kpi.connectivity")}
            </CardDescription>
            <CardTitle className="text-lg">
              {t(
                `sync.connectivity.${syncState.connectivity}`,
                syncState.connectivity.replace(/_/g, " "),
              )}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-muted-foreground text-xs">
            {t("sync.kpi.lastSync")}:{" "}
            {syncState.lastSyncAt
              ? formatLocaleDateTime(syncState.lastSyncAt, locale)
              : t("sync.kpi.notYetSynced")}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1.5 text-xs">
              <Clock className="size-3.5 text-amber-600" aria-hidden="true" />
              {t("sync.kpi.pendingQueue")}
            </CardDescription>
            <CardTitle className="text-lg">
              {formatLocaleNumber(syncState.pendingCount, locale)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-muted-foreground text-xs">
            {t("sync.kpi.queueBreakdown", {
              syncing: formatLocaleNumber(syncState.processingCount, locale),
              failed: formatLocaleNumber(syncState.failedCount, locale),
            })}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1.5 text-xs">
              <AlertTriangle className="size-3.5 text-orange-600" aria-hidden="true" />
              {t("sync.kpi.needsAttention")}
            </CardDescription>
            <CardTitle className="text-lg">
              {formatLocaleNumber(attentionCount, locale)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-muted-foreground text-xs">
            {t("sync.kpi.attentionBreakdown", {
              conflicts: formatLocaleNumber(syncState.conflictCount, locale),
              review: formatLocaleNumber(syncState.reviewCount, locale),
            })}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1.5 text-xs">
              <HardDrive className="size-3.5" aria-hidden="true" />
              {t("sync.kpi.localStorage")}
            </CardDescription>
            <CardTitle className="text-lg" dir="ltr">
              {formatBytes(syncState.storageUsageBytes, locale)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-muted-foreground text-xs">
            {syncState.storageQuotaBytes > 0
              ? t("sync.kpi.quotaOf", {
                  quota: formatBytes(syncState.storageQuotaBytes, locale),
                })
              : t("sync.kpi.indexedDbReady")}
          </CardContent>
        </Card>
      </div>

      <Tabs defaultValue="queue" className="space-y-4">
        <TabsList className="flex h-auto w-full flex-wrap justify-start gap-1">
          <TabsTrigger value="queue">
            {t("sync.tabs.queue", {
              count: formatLocaleNumber(pendingAndFailedOps.length, locale),
            })}
          </TabsTrigger>
          <TabsTrigger value="conflicts">
            {t("sync.tabs.conflicts", {
              count: formatLocaleNumber(conflicts.length, locale),
            })}
          </TabsTrigger>
          <TabsTrigger value="attendance">
            {t("sync.tabs.attendance", {
              count: formatLocaleNumber(localAttendance.length, locale),
            })}
          </TabsTrigger>
          <TabsTrigger value="payments">
            {t("sync.tabs.payments", {
              count: formatLocaleNumber(
                (serverIntentsQuery.data?.length ?? 0) + localIntents.length,
                locale,
              ),
            })}
          </TabsTrigger>
          <TabsTrigger value="history">
            {t("sync.tabs.history", {
              count: formatLocaleNumber(syncedOps.length, locale),
            })}
          </TabsTrigger>
          <TabsTrigger value="devices">{t("sync.tabs.devices")}</TabsTrigger>
        </TabsList>

        <TabsContent value="queue" className="space-y-3">
          {pendingAndFailedOps.length === 0 ? (
            <Card>
              <CardContent className="flex flex-col items-center gap-2 py-10 text-center">
                <CheckCircle2 className="size-8 text-emerald-500" aria-hidden="true" />
                <p className="font-medium">{t("sync.status.synced")}</p>
                <p className="text-muted-foreground text-sm">{t("sync.queue.empty")}</p>
              </CardContent>
            </Card>
          ) : (
            pendingAndFailedOps.map((op) => (
              <Card key={op.id}>
                <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">
                        {formatEntityType(op.entityType)} · {formatOpType(op.operationType)}
                      </span>
                      <StatusBadge status={op.status} />
                    </div>
                    <p className="text-muted-foreground truncate text-xs">
                      {t("sync.queue.capturedMeta", {
                        date: formatLocaleDateTime(op.clientCapturedAt, locale),
                        count: formatLocaleNumber(op.retryCount, locale),
                        max: formatLocaleNumber(op.maxRetries, locale),
                      })}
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
                {t("sync.conflicts.empty")}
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
                      <CardTitle className="text-sm">
                        {formatEntityType(c.entityType)} — {formatConflictReason(c.conflictReason)}
                      </CardTitle>
                      <StatusBadge status={c.resolutionStatus} />
                    </div>
                    <CardDescription className="text-xs">
                      {formatLocaleDateTime(c.createdAt, locale)}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <div className="grid gap-3 md:grid-cols-2">
                      <div className="bg-muted/40 rounded-md border p-2.5">
                        <p className="text-muted-foreground mb-1 text-[11px] font-medium uppercase">
                          {t("sync.conflicts.localValue")}
                        </p>
                        <pre dir="ltr" className="max-h-40 overflow-auto text-[11px]">
                          {JSON.stringify(c.localSnapshot, null, 2)}
                        </pre>
                      </div>
                      <div className="bg-muted/40 rounded-md border p-2.5">
                        <p className="text-muted-foreground mb-1 text-[11px] font-medium uppercase">
                          {t("sync.conflicts.serverValue")}
                        </p>
                        <pre dir="ltr" className="max-h-40 overflow-auto text-[11px]">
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
                          {c.entityType === "attendance_event"
                            ? t("sync.conflicts.approveException")
                            : t("sync.conflicts.keepServer")}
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
                          {t("common.reject")}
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
            <AlertTriangle className="size-4" aria-hidden="true" />
            <AlertTitle>{t("sync.provisionalNotice")}</AlertTitle>
            <AlertDescription>{t("sync.attendance.description")}</AlertDescription>
          </Alert>
          {localAttendance.length === 0 ? (
            <Card>
              <CardContent className="text-muted-foreground py-8 text-center text-sm">
                {t("sync.attendance.empty")}
              </CardContent>
            </Card>
          ) : (
            localAttendance.map((a) => (
              <Card key={a.clientEventId}>
                <CardContent className="flex flex-wrap items-center justify-between gap-2 p-4 text-sm">
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2 font-medium">
                      {a.memberLabel ? (
                        <span>{a.memberLabel}</span>
                      ) : a.memberId ? (
                        <span dir="ltr" className="font-mono text-xs">
                          {a.memberId}
                        </span>
                      ) : (
                        <span>{t("sync.attendance.qrScan")}</span>
                      )}
                      <StatusBadge status={a.verificationState} />
                      {a.isDynamicQr ? (
                        <Badge variant="secondary">{t("sync.attendance.dynamicQr")}</Badge>
                      ) : null}
                    </div>
                    <p className="text-muted-foreground text-xs">
                      {t("sync.attendance.captured", {
                        date: formatLocaleDateTime(a.deviceCapturedAt, locale),
                      })}
                      {a.serverTimestamp
                        ? ` · ${t("sync.attendance.verified", {
                            date: formatLocaleDateTime(a.serverTimestamp, locale),
                          })}`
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
            <AlertTriangle className="size-4" aria-hidden="true" />
            <AlertTitle>{t("sync.payments.policyTitle")}</AlertTitle>
            <AlertDescription>{t("sync.paymentNotice")}</AlertDescription>
          </Alert>
          {(serverIntentsQuery.data ?? []).map((pi) => (
            <Card key={pi.id}>
              <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2 font-medium">
                    <span>
                      <span dir="ltr" className="inline-block">
                        {formatLocaleNumber(pi.amountCents / 100, locale, {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}{" "}
                        {pi.currency}
                      </span>{" "}
                      · {formatPaymentMethod(pi.paymentMethod)}
                    </span>
                    <StatusBadge status={pi.status} />
                  </div>
                  <p className="text-muted-foreground text-xs">
                    {t("sync.payments.captured", {
                      date: formatLocaleDateTime(pi.clientCapturedAt, locale),
                    })}
                    {pi.transferReference ? (
                      <>
                        {" · "}
                        {t("sync.payments.ref", { ref: pi.transferReference })}
                      </>
                    ) : null}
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
                        reason: t("sync.payments.rejectReason"),
                      })
                    }
                  >
                    {t("common.reject")}
                  </Button>
                ) : null}
              </CardContent>
            </Card>
          ))}
          {localIntents
            .filter((i) => i.status === "LOCAL_PENDING" || i.status === "SYNC_FAILED")
            .map((li) => (
              <Card key={li.clientIntentId}>
                <CardContent className="flex flex-wrap items-center justify-between gap-2 p-4 text-sm">
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2 font-medium">
                      <span>
                        <span dir="ltr" className="inline-block">
                          {formatLocaleNumber(li.amountCents / 100, locale, {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}{" "}
                          {li.currency}
                        </span>{" "}
                        · {formatPaymentMethod(li.paymentMethod)}
                      </span>
                      <StatusBadge status={li.status} />
                    </div>
                    <p className="text-muted-foreground text-xs">
                      {t("sync.payments.savedLocally", {
                        date: formatLocaleDateTime(li.clientCapturedAt, locale),
                      })}
                    </p>
                  </div>
                </CardContent>
              </Card>
            ))}
          {(serverIntentsQuery.data?.length ?? 0) === 0 && localIntents.length === 0 ? (
            <Card>
              <CardContent className="text-muted-foreground py-8 text-center text-sm">
                {t("sync.payments.empty")}
              </CardContent>
            </Card>
          ) : null}
        </TabsContent>

        <TabsContent value="history" className="space-y-2">
          {syncedOps.length === 0 ? (
            <Card>
              <CardContent className="text-muted-foreground py-8 text-center text-sm">
                {t("sync.history.empty")}
              </CardContent>
            </Card>
          ) : (
            syncedOps.slice(0, 50).map((op) => (
              <Card key={op.id}>
                <CardContent className="flex flex-wrap items-center justify-between gap-2 p-3 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">
                      {formatEntityType(op.entityType)} · {formatOpType(op.operationType)}
                    </span>
                    <StatusBadge status={op.status} />
                  </div>
                  <span className="text-muted-foreground">
                    {t("sync.history.syncedAt", {
                      date: op.serverTimestamp
                        ? formatLocaleDateTime(op.serverTimestamp, locale)
                        : "—",
                    })}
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
                  <Laptop className="text-muted-foreground size-5 shrink-0" aria-hidden="true" />
                  <div>
                    <div className="flex flex-wrap items-center gap-2 font-medium">
                      <span>{dev.deviceLabel}</span>
                      {dev.isRevoked ? (
                        <Badge variant="destructive">{t("sync.devices.revoked")}</Badge>
                      ) : null}
                    </div>
                    <p className="text-muted-foreground text-xs">
                      {t("sync.devices.lastSeenMeta", {
                        platform: dev.platform,
                        date: formatLocaleDateTime(dev.lastSeenAt, locale),
                      })}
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
                    {t("common.revoke")}
                  </Button>
                ) : null}
              </CardContent>
            </Card>
          ))}
          {(serverDevicesQuery.data?.length ?? 0) === 0 ? (
            <Card>
              <CardContent className="text-muted-foreground py-8 text-center text-sm">
                {syncState.connectivity === "online"
                  ? t("sync.devices.emptyOnline")
                  : t("sync.devices.emptyOffline")}
              </CardContent>
            </Card>
          ) : null}
        </TabsContent>
      </Tabs>
    </div>
  );
}
