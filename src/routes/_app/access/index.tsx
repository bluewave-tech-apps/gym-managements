import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  History,
  LogIn,
  LogOut,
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
import type { AccessDecisionResult } from "@/features/access/types";
import { getLocalizedDenialMessage } from "@/features/attendance/denial-reasons";
import { membersListQueryOptions } from "@/features/members/queries";
import { useAttendanceRealtime } from "@/hooks/use-attendance-realtime";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useAuthorization } from "@/hooks/use-permission";
import { useI18n } from "@/lib/i18n";
import {
  formatLocaleDate,
  formatLocaleDateTime,
  formatLocaleTime,
  getLocalizedErrorMessage,
} from "@/lib/i18n-utils";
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
import { checkInFn, checkOutFn } from "@/server/functions/attendance";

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
  action: "check_in" | "check_out" | "validate_only" | null;
  accessResult: string;
  decision: string | null;
  denialReasonCode: string | null;
  denialReasonMessage: string | null;
  denialReasonMessageAr: string | null;
  deviceName: string | null;
  evaluatedAt: string;
}

const USB_SCAN_COOLDOWN_MS = 5000;

function AccessScannerPage() {
  useDocumentTitle("access.title");
  const auth = useAuthorization();
  const { locale, t } = useI18n();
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
  const [cameraDecision, setCameraDecision] = React.useState<AccessDecisionResult | null>(null);
  const lastManualScanRef = React.useRef<{ value: string; at: number }>({ value: "", at: 0 });
  const pendingManualTokenRef = React.useRef<string | null>(null);

  const effectiveBranchId = branchId || auth.accessibleBranches[0]?.id || "";
  useAttendanceRealtime(auth.organizationId, effectiveBranchId, Boolean(effectiveBranchId));

  const canCheckIn =
    auth.hasPermission("attendance.check_in") || auth.hasPermission("attendance.checkin");
  const canCheckOut =
    auth.hasPermission("attendance.check_out") ||
    auth.hasPermission("attendance.checkout") ||
    auth.hasPermission("attendance.manual_checkout");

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

  const resolveDenialText = React.useCallback(
    (
      code: string | null | undefined,
      messageEn: string | null | undefined,
      messageAr: string | null | undefined,
      fallback: string,
    ) => {
      if (locale === "ar") {
        return messageAr ?? getLocalizedDenialMessage(code, "ar", messageEn) ?? fallback;
      }
      return messageEn ?? getLocalizedDenialMessage(code, "en", messageEn) ?? fallback;
    },
    [locale],
  );

  const validateMutation = useMutation({
    mutationFn: validateMembershipAccessFn,
    onMutate: () => setNetworkError(null),
    onSuccess: async (res) => {
      setQrInput("");
      setCameraDecision(res);
      await refreshLogs();
      if (res.result === "allowed") {
        if (res.actionPerformed === "check_out") {
          toast.success(t("access.scanner.toastCheckedOut"));
        } else {
          toast.success(
            res.attendanceRecordId
              ? t("access.scanner.toastAllowedCheckedIn")
              : t("access.scanner.toastAllowed"),
          );
        }
      } else if (
        res.decision === "ALREADY_CHECKED_IN" ||
        res.denialReasonCode === "DUPLICATE_CHECKIN"
      ) {
        toast.warning(
          resolveDenialText(
            res.denialReasonCode,
            res.denialReasonMessage,
            res.denialReasonMessageAr,
            t("access.scanner.toastAlreadyCheckedIn"),
          ),
        );
      } else {
        toast.error(
          resolveDenialText(
            res.denialReasonCode,
            res.denialReasonMessage,
            res.denialReasonMessageAr,
            t("access.scanner.toastDenied"),
          ),
        );
      }
    },
    onError: (err) => {
      const msg = getLocalizedErrorMessage(err, locale);
      setNetworkError(msg);
      toast.error(msg);
    },
    onSettled: () => {
      if (pendingManualTokenRef.current) {
        lastManualScanRef.current = {
          value: pendingManualTokenRef.current,
          at: Date.now(),
        };
        pendingManualTokenRef.current = null;
      }
    },
  });

  const checkInMutation = useMutation({
    mutationFn: checkInFn,
    onSuccess: async (_res, variables) => {
      toast.success(t("access.scanner.toastMemberCheckedIn"));
      const checkedAttemptId =
        variables?.data && typeof variables.data === "object" && "attemptId" in variables.data
          ? String((variables.data as { attemptId?: unknown }).attemptId ?? "")
          : "";
      if (checkedAttemptId) {
        setCameraDecision((prev) =>
          prev && prev.attemptId === checkedAttemptId
            ? { ...prev, actionPerformed: "check_in" }
            : prev,
        );
      }
      await refreshLogs();
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  const checkOutMutation = useMutation({
    mutationFn: checkOutFn,
    onSuccess: async (_res, variables) => {
      toast.success(t("access.scanner.toastCheckedOut"));
      const checkedOutAttendanceId =
        variables?.data && typeof variables.data === "object" && "attendanceId" in variables.data
          ? String((variables.data as { attendanceId?: unknown }).attendanceId ?? "")
          : "";
      if (checkedOutAttendanceId) {
        setCameraDecision((prev) =>
          prev && prev.openSessionId === checkedOutAttendanceId
            ? {
                ...prev,
                result: "allowed",
                decision: "ALLOWED",
                actionPerformed: "check_out",
                denialReasonCode: null,
                denialReasonMessage: null,
                denialReasonMessageAr: null,
                duplicateOpenSession: false,
                openSessionId: null,
              }
            : prev,
        );
      }
      await refreshLogs();
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  const overrideMutation = useMutation({
    mutationFn: overrideAccessAndCheckInFn,
    onSuccess: async () => {
      toast.warning(t("access.scanner.toastOverrideLogged"));
      setOverrideOpen(false);
      setOverrideReason("");
      await refreshLogs();
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  const submitQr = React.useCallback(
    (token: string, source: "camera" | "manual" = "manual") => {
      const clean = token.trim();
      if (!effectiveBranchId || !clean || validateMutation.isPending) return;
      if (
        source === "manual" &&
        lastManualScanRef.current.value === clean &&
        Date.now() - lastManualScanRef.current.at < USB_SCAN_COOLDOWN_MS
      ) {
        setQrInput("");
        toast.warning(t("access.scanner.toastDuplicateIgnored"));
        return;
      }
      if (source === "manual") {
        pendingManualTokenRef.current = clean;
      } else {
        pendingManualTokenRef.current = null;
      }
      const isOffline =
        (typeof navigator !== "undefined" && !navigator.onLine) ||
        syncState.connectivity !== "online";
      if (isOffline && syncState.activeUserId && auth.organizationId) {
        void queueOfflineAttendanceEvent({
          userId: syncState.activeUserId,
          orgId: auth.organizationId,
          branchId: effectiveBranchId,
          qrToken: clean,
          entryMethod: "qr",
          scanMode,
        }).then(() => {
          if (source === "manual") {
            lastManualScanRef.current = { value: clean, at: Date.now() };
            pendingManualTokenRef.current = null;
          }
          setQrInput("");
          toast.warning(t("access.scanner.toastOfflineProvisional"));
        });
        return;
      }
      validateMutation.mutate({
        data: {
          branchId: effectiveBranchId,
          accessPointId: accessPointId !== "none" ? accessPointId : null,
          deviceId: deviceId !== "none" ? deviceId : null,
          entryMethod: "qr",
          qrToken: clean,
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
      t,
    ],
  );

  const attemptColumns: ColumnDef<AttemptRow>[] = [
    {
      accessorKey: "evaluatedAt",
      header: t("access.scanner.time"),
      cell: ({ row }) => formatLocaleTime(row.original.evaluatedAt, locale),
    },
    {
      accessorKey: "memberName",
      header: t("common.member"),
      cell: ({ row }) =>
        row.original.memberName ? (
          <span>
            {row.original.memberName}{" "}
            <span dir="ltr" className="font-mono text-xs text-muted-foreground">
              ({row.original.memberNumber})
            </span>
          </span>
        ) : (
          t("access.scanner.unknownQr")
        ),
    },
    { accessorKey: "branchName", header: t("common.branch") },
    {
      accessorKey: "entryMethod",
      header: t("access.logs.method"),
      cell: ({ row }) => (
        <Badge variant="outline">
          {t(
            `access.enum.entryMethod.${row.original.entryMethod}`,
            row.original.entryMethod.replace(/_/g, " "),
          )}
        </Badge>
      ),
    },
    {
      accessorKey: "action",
      header: t("access.logs.action"),
      cell: ({ row }) => {
        const action = row.original.action;
        if (!action) return "—";
        if (action === "check_in") {
          return (
            <Badge
              variant="outline"
              className="gap-1 border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
            >
              <LogIn className="size-3" aria-hidden="true" />
              {t("access.enum.action.check_in")}
            </Badge>
          );
        }
        if (action === "check_out") {
          return (
            <Badge
              variant="outline"
              className="gap-1 border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300"
            >
              <LogOut className="size-3" aria-hidden="true" />
              {t("access.enum.action.check_out")}
            </Badge>
          );
        }
        return (
          <Badge variant="outline" className="text-muted-foreground">
            {t("access.enum.action.validate_only")}
          </Badge>
        );
      },
    },
    {
      accessorKey: "deviceName",
      header: t("access.logs.device"),
      cell: ({ row }) => row.original.deviceName ?? "—",
    },
    {
      accessorKey: "accessResult",
      header: t("access.logs.decision"),
      cell: ({ row }) => {
        const d = row.original.decision;
        const key = (d ?? row.original.accessResult).toLowerCase();
        const variant =
          row.original.accessResult === "allowed"
            ? "default"
            : d === "ALREADY_CHECKED_IN" || d === "MANUAL_REVIEW_REQUIRED"
              ? "secondary"
              : "destructive";
        return (
          <Badge variant={variant}>
            {t(`access.enum.decision.${key}`, key.replace(/_/g, " "))}
          </Badge>
        );
      },
    },
    {
      accessorKey: "denialReasonMessage",
      header: t("common.reason"),
      cell: ({ row }) => {
        if (!row.original.denialReasonCode && !row.original.denialReasonMessage && !row.original.denialReasonMessageAr) {
          return "—";
        }
        return resolveDenialText(
          row.original.denialReasonCode,
          row.original.denialReasonMessage,
          row.original.denialReasonMessageAr,
          "—",
        );
      },
    },
  ];

  const decision = validateMutation.data;
  const decisionReasonText = decision
    ? locale === "ar"
      ? (decision.denialReasonMessageAr ??
        getLocalizedDenialMessage(decision.denialReasonCode, "ar", decision.denialReasonMessage))
      : (decision.denialReasonMessage ??
        getLocalizedDenialMessage(decision.denialReasonCode, "en", decision.denialReasonMessage))
    : null;

  return (
    <ProtectedRoute permission="membership_access.validate" screenCode="SCR-ACC-01">
      <div className="space-y-6">
        <PageHeader
          title={t("access.title")}
          description={t("access.subtitle")}
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" size="sm" asChild>
                <Link to="/access/devices">
                  <Cpu className="size-4" aria-hidden="true" />
                  {t("access.devices.title")}
                </Link>
              </Button>
              <Button variant="outline" size="sm" asChild>
                <Link to="/access/logs">
                  <History className="size-4" aria-hidden="true" />
                  {t("access.logs.title")}
                </Link>
              </Button>
              <Button variant="outline" size="sm" asChild>
                <Link to="/access/policies">
                  <Settings2 className="size-4" aria-hidden="true" />
                  {t("access.policies.title")}
                </Link>
              </Button>
            </div>
          }
        />

        {/* Branch / Access Point / Device / Mode Bar */}
        <Card>
          <CardContent className="grid gap-3 pt-5 sm:grid-cols-2 lg:grid-cols-5">
            <div className="space-y-1">
              <Label className="text-xs">{t("common.branch")}</Label>
              <Select
                value={effectiveBranchId}
                onValueChange={(v) => {
                  setBranchId(v);
                  setAccessPointId("none");
                  setDeviceId("none");
                }}
              >
                <SelectTrigger>
                  <SelectValue placeholder={t("access.scanner.selectBranch")} />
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
              <Label className="text-xs">{t("access.scanner.accessPoint")}</Label>
              <Select value={accessPointId} onValueChange={setAccessPointId}>
                <SelectTrigger>
                  <SelectValue placeholder={t("access.scanner.optionalGate")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">{t("access.scanner.anyFrontDesk")}</SelectItem>
                  {(pointsQuery.data ?? []).map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.name} ({t(`access.enum.directionShort.${p.direction}`, p.direction)})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("access.scanner.device")}</Label>
              <Select value={deviceId} onValueChange={setDeviceId}>
                <SelectTrigger>
                  <SelectValue placeholder={t("access.scanner.optionalDevice")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">{t("access.scanner.browserSession")}</SelectItem>
                  {(devicesQuery.data ?? []).map((d) => (
                    <SelectItem key={d.id} value={d.id}>
                      {d.name}{" "}
                      <span dir="ltr" className="font-mono">
                        ({d.deviceCode})
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("access.scanner.scanMode")}</Label>
              <Select
                value={scanMode}
                onValueChange={(v) => setScanMode(v as "auto" | "check_in" | "check_out")}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="auto">{t("access.scanner.modeAuto")}</SelectItem>
                  <SelectItem value="check_in">{t("access.scanner.modeCheckIn")}</SelectItem>
                  <SelectItem value="check_out">{t("access.scanner.modeCheckOut")}</SelectItem>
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
              <Label htmlFor="acc-auto-ci" className="text-xs">
                {t("access.scanner.autoCheckIn")}
              </Label>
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
                {t("access.scanner.qrCardTitle")}
              </CardTitle>
              <CardDescription>{t("access.scanner.qrCardDescription")}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <CameraQrScanner
                disabled={!effectiveBranchId}
                isValidating={validateMutation.isPending}
                lastDecision={cameraDecision}
                onClearDecision={() => setCameraDecision(null)}
                onCheckInNow={(attemptId) =>
                  checkInMutation.mutate({ data: { attemptId } })
                }
                canCheckIn={canCheckIn}
                isCheckingIn={checkInMutation.isPending}
                onCheckOutNow={(attendanceId) =>
                  checkOutMutation.mutate({ data: { attendanceId, method: "manual" } })
                }
                canCheckOut={canCheckOut}
                isCheckingOut={checkOutMutation.isPending}
                resolveDenialText={(res) =>
                  locale === "ar"
                    ? (res.denialReasonMessageAr ??
                      getLocalizedDenialMessage(
                        res.denialReasonCode,
                        "ar",
                        res.denialReasonMessage,
                      ))
                    : (res.denialReasonMessage ??
                      getLocalizedDenialMessage(
                        res.denialReasonCode,
                        "en",
                        res.denialReasonMessage,
                      ))
                }
                onScan={(token) => submitQr(token, "camera")}
              />
              <form
                className="flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  submitQr(qrInput, "manual");
                }}
              >
                <Input
                  autoFocus
                  dir="ltr"
                  placeholder={t("access.scanner.qrPlaceholder")}
                  value={qrInput}
                  onChange={(e) => setQrInput(e.target.value)}
                />
                <Button
                  type="submit"
                  disabled={validateMutation.isPending || !effectiveBranchId || !qrInput.trim()}
                >
                  {validateMutation.isPending
                    ? t("access.scanner.checking")
                    : t("access.scanner.validate")}
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Search className="size-4" aria-hidden="true" />
                {t("access.scanner.manualCardTitle")}
              </CardTitle>
              <CardDescription>{t("access.scanner.manualCardDescription")}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <Input
                placeholder={t("access.scanner.manualPlaceholder")}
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
                        <span dir="ltr" className="font-mono text-xs text-muted-foreground">
                          ({m.memberNumber})
                        </span>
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
                          {t("access.scanner.validate")}
                        </Button>
                        <PermissionGuard permission="membership_access.override">
                          <Button
                            size="sm"
                            variant="outline"
                            aria-label={t("access.scanner.overrideAria")}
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
                : decision.decision === "ALREADY_CHECKED_IN" ||
                    decision.denialReasonCode === "DUPLICATE_CHECKIN"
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
                    ) : decision.decision === "ALREADY_CHECKED_IN" ||
                      decision.denialReasonCode === "DUPLICATE_CHECKIN" ? (
                      <AlertTriangle className="size-6 text-amber-600" aria-hidden="true" />
                    ) : (
                      <XCircle className="size-6 text-destructive" aria-hidden="true" />
                    )}
                    <h3 className="text-lg font-bold">
                      {decision.result === "allowed"
                        ? decision.actionPerformed === "check_out"
                          ? t("access.scanner.resultCheckedOut")
                          : t("access.scanner.resultAllowed")
                        : decision.decision === "ALREADY_CHECKED_IN" ||
                            decision.denialReasonCode === "DUPLICATE_CHECKIN"
                          ? t("access.scanner.resultAlreadyCheckedIn")
                          : t("access.scanner.resultDenied")}
                    </h3>
                    {decision.denialReasonCode ? (
                      <Badge dir="ltr" variant="outline" className="font-mono text-xs">
                        {decision.denialReasonCode}
                      </Badge>
                    ) : null}
                  </div>

                  {decisionReasonText ? (
                    <p className="text-sm font-medium">{decisionReasonText}</p>
                  ) : null}

                  {decision.member ? (
                    <p className="text-sm">
                      <strong>{decision.member.fullName}</strong>{" "}
                      <span dir="ltr" className="font-mono text-xs">
                        ({decision.member.memberNumber})
                      </span>{" "}
                      · {t("access.scanner.statusLabel")}:{" "}
                      <span>
                        {t(
                          `access.enum.memberStatus.${decision.member.status}`,
                          decision.member.status,
                        )}
                      </span>
                      {decision.member.homeBranchName
                        ? ` · ${t("access.scanner.homeBranch")}: ${decision.member.homeBranchName}`
                        : ""}
                    </p>
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      {t("access.scanner.noMemberMatched")}
                    </p>
                  )}

                  {decision.subscription ? (
                    <p className="text-xs text-muted-foreground">
                      {t("access.scanner.planLabel")}:{" "}
                      <strong>{decision.subscription.planName}</strong> ·{" "}
                      {t("access.scanner.statusLabel")}:{" "}
                      <span>
                        {t(
                          `access.enum.subscriptionStatus.${decision.subscription.status}`,
                          decision.subscription.status,
                        )}
                      </span>{" "}
                      · {t("access.scanner.validLabel")}:{" "}
                      <span dir="ltr" className="inline-block">
                        {formatLocaleDate(decision.subscription.startDate, locale)} →{" "}
                        {formatLocaleDate(decision.subscription.endDate, locale)}
                      </span>
                    </p>
                  ) : null}

                  <p className="text-xs text-muted-foreground">
                    {t("common.branch")}: {decision.branch.name} ·{" "}
                    {t("access.scanner.serverTime")}:{" "}
                    {formatLocaleDateTime(decision.evaluatedAt, locale)}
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
                    {t("access.scanner.checkInNow")}
                  </Button>
                </PermissionGuard>
              ) : null}

              {decision.duplicateOpenSession && decision.openSessionId && canCheckOut ? (
                <Button
                  variant="secondary"
                  disabled={checkOutMutation.isPending}
                  onClick={() =>
                    checkOutMutation.mutate({
                      data: { attendanceId: decision.openSessionId!, method: "manual" },
                    })
                  }
                >
                  <LogOut className="size-4" aria-hidden="true" />
                  {t("access.scanner.checkOutNow")}
                </Button>
              ) : null}
            </CardContent>
          </Card>
        ) : null}

        <div className="space-y-3">
          <h2 className="text-base font-semibold">{t("access.scanner.recentAttempts")}</h2>
          <DataTable
            columns={attemptColumns}
            data={attemptsQuery.data?.items ?? []}
            isLoading={attemptsQuery.isPending}
            emptyMessage={t("access.scanner.emptyAttempts")}
          />
        </div>

        <Dialog open={overrideOpen} onOpenChange={setOverrideOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t("access.scanner.overrideTitle")}</DialogTitle>
              <DialogDescription>{t("access.scanner.overrideDescription")}</DialogDescription>
            </DialogHeader>
            <div className="space-y-2">
              <Label htmlFor="ov-reason">{t("access.scanner.overrideReasonLabel")}</Label>
              <Textarea
                id="ov-reason"
                value={overrideReason}
                onChange={(e) => setOverrideReason(e.target.value)}
                placeholder={t("access.scanner.overrideReasonPlaceholder")}
              />
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setOverrideOpen(false)}>
                {t("common.cancel")}
              </Button>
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
                {t("access.scanner.overrideConfirm")}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </ProtectedRoute>
  );
}
