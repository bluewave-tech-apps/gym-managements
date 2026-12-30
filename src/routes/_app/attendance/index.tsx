import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import {
  AlertTriangle,
  ArrowRight,
  Ban,
  Download,
  FileEdit,
  LogOut,
  Plus,
  QrCode,
  UserCheck,
} from "lucide-react";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { ProtectedRoute } from "@/components/auth/permission-guard";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { getLocalizedDenialMessage } from "@/features/attendance/denial-reasons";
import { membersListQueryOptions } from "@/features/members/queries";
import { useAttendanceRealtime } from "@/hooks/use-attendance-realtime";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useAuthorization } from "@/hooks/use-permission";
import { useI18n } from "@/lib/i18n";
import {
  formatLocaleDate,
  formatLocaleDateTime,
  formatLocaleNumber,
  formatStatusLabel,
  getLocalizedErrorMessage,
} from "@/lib/i18n-utils";
import { membershipKeys } from "@/lib/query-keys";
import {
  cancelAttendanceFn,
  checkOutFn,
  correctAttendanceFn,
  exportAttendanceFn,
  getAttendanceAnalyticsFn,
  getDailyAttendanceReportFn,
  listAttendanceFn,
  manualCheckInFn,
} from "@/server/functions/attendance";

export const Route = createFileRoute("/_app/attendance/")({
  head: () => ({ meta: [{ title: `Attendance · ${APP_NAME}` }] }),
  component: AttendancePage,
});

interface AttendanceRow {
  id: string;
  branchId: string;
  branchName: string;
  memberId: string;
  memberNumber: string;
  memberName: string;
  status: string;
  attendanceDate: string;
  entryMethod: string;
  checkOutMethod: string | null;
  checkInAt: string;
  checkOutAt: string | null;
  durationMinutes: number | null;
  deviceName: string | null;
  isStale: boolean;
}

function downloadBase64(filename: string, mimeType: string, contentBase64: string) {
  const bytes = Uint8Array.from(atob(contentBase64), (c) => c.charCodeAt(0));
  const blob = new Blob([bytes], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function AttendancePage() {
  useDocumentTitle("attendance.title");
  const { locale, t } = useI18n();
  const auth = useAuthorization();
  const queryClient = useQueryClient();

  const [branchId, setBranchId] = React.useState<string>("all");
  const [search, setSearch] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState<string>("all");
  const [onlyOpen, setOnlyOpen] = React.useState(false);
  const [staleOnly, setStaleOnly] = React.useState(false);
  const [dateFrom, setDateFrom] = React.useState("");
  const [dateTo, setDateTo] = React.useState("");

  // Dialogs
  const [manualOpen, setManualOpen] = React.useState(false);
  const [manualBranchId, setManualBranchId] = React.useState(auth.accessibleBranches[0]?.id ?? "");
  const [manualSearch, setManualSearch] = React.useState("");
  const [manualNotes, setManualNotes] = React.useState("");

  const [cancelTarget, setCancelTarget] = React.useState<AttendanceRow | null>(null);
  const [cancelReason, setCancelReason] = React.useState("");

  const [correctTarget, setCorrectTarget] = React.useState<AttendanceRow | null>(null);
  const [correctIn, setCorrectIn] = React.useState("");
  const [correctOut, setCorrectOut] = React.useState("");
  const [correctReason, setCorrectReason] = React.useState("");

  const activeBranchFilter = branchId === "all" ? null : branchId;
  useAttendanceRealtime(auth.organizationId, activeBranchFilter ?? auth.accessibleBranches[0]?.id, true);

  const canReports =
    auth.hasPermission("attendance.reports") || auth.hasPermission("attendance.view_reports");
  const canCheckOut =
    auth.hasPermission("attendance.check_out") || auth.hasPermission("attendance.checkout");
  const canEdit =
    auth.hasPermission("attendance.edit") || auth.hasPermission("attendance.correct");
  const canCancel = auth.hasPermission("attendance.cancel");
  const canExport = auth.hasPermission("attendance.export");
  const canManualIn =
    auth.hasPermission("attendance.manual_checkin") || auth.hasPermission("attendance.check_in");

  const reportQuery = useQuery({
    queryKey: membershipKeys.attendance.dailyReport({ branchId: activeBranchFilter }),
    queryFn: () => getDailyAttendanceReportFn({ data: { branchId: activeBranchFilter } }),
    enabled: canReports,
  });

  const analyticsQuery = useQuery({
    queryKey: membershipKeys.attendance.analytics({ branchId: activeBranchFilter, dateFrom, dateTo }),
    queryFn: () =>
      getAttendanceAnalyticsFn({
        data: {
          branchId: activeBranchFilter,
          dateFrom: dateFrom || undefined,
          dateTo: dateTo || undefined,
        },
      }),
    enabled: canReports,
  });

  const listQuery = useQuery({
    queryKey: membershipKeys.attendance.list({
      branchId: activeBranchFilter,
      search,
      statusFilter,
      onlyOpen,
      staleOnly,
      dateFrom,
      dateTo,
    }),
    queryFn: () =>
      listAttendanceFn({
        data: {
          branchId: activeBranchFilter,
          search: search.trim() || undefined,
          status:
            statusFilter !== "all"
              ? (statusFilter as "open" | "completed" | "cancelled" | "auto_closed")
              : undefined,
          onlyOpen,
          staleOnly,
          dateFrom: dateFrom || undefined,
          dateTo: dateTo || undefined,
          page: 1,
          pageSize: 50,
        },
      }),
  });

  const manualMembersQuery = useQuery({
    ...membersListQueryOptions({ query: manualSearch.trim() || undefined, page: 1, pageSize: 8 }),
    enabled: manualOpen && manualSearch.trim().length >= 2,
  });

  const invalidateAll = async () => {
    await queryClient.invalidateQueries({ queryKey: membershipKeys.attendance.all() });
  };

  const checkOutMutation = useMutation({
    mutationFn: checkOutFn,
    onSuccess: async () => {
      toast.success(t("attendance.toast.checkedOut"));
      await invalidateAll();
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  const manualCheckInMutation = useMutation({
    mutationFn: manualCheckInFn,
    onSuccess: async (res) => {
      if (res.success) {
        toast.success(t("attendance.toast.manualCheckedIn"));
        setManualOpen(false);
        setManualNotes("");
        setManualSearch("");
        await invalidateAll();
      } else {
        const denialMsg =
          locale === "ar"
            ? (res.access.messageAr ??
              getLocalizedDenialMessage(res.access.reason, "ar", res.access.messageEn) ??
              t("attendance.toast.accessDenied"))
            : (res.access.messageEn ??
              getLocalizedDenialMessage(res.access.reason, "en") ??
              t("attendance.toast.accessDenied"));
        toast.error(denialMsg);
      }
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  const cancelMutation = useMutation({
    mutationFn: cancelAttendanceFn,
    onSuccess: async () => {
      toast.success(t("attendance.toast.cancelled"));
      setCancelTarget(null);
      setCancelReason("");
      await invalidateAll();
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  const correctMutation = useMutation({
    mutationFn: correctAttendanceFn,
    onSuccess: async () => {
      toast.success(t("attendance.toast.corrected"));
      setCorrectTarget(null);
      setCorrectReason("");
      await invalidateAll();
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  const exportMutation = useMutation({
    mutationFn: exportAttendanceFn,
    onSuccess: (res) => {
      downloadBase64(res.filename, res.mimeType, res.contentBase64);
      toast.success(t("attendance.toast.exported", { count: formatLocaleNumber(res.rowCount, locale) }));
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  const columns: ColumnDef<AttendanceRow>[] = [
    {
      accessorKey: "memberName",
      header: t("attendance.col.member"),
      cell: ({ row }) => (
        <div>
          <Link
            to="/members/$memberId"
            params={{ memberId: row.original.memberId }}
            className="font-medium hover:underline"
          >
            {row.original.memberName}
          </Link>
          <p dir="ltr" className="inline-block font-mono text-xs text-muted-foreground">
            {row.original.memberNumber}
          </p>
        </div>
      ),
    },
    { accessorKey: "branchName", header: t("attendance.col.branch") },
    {
      accessorKey: "entryMethod",
      header: t("attendance.col.method"),
      cell: ({ row }) => (
        <Badge variant="outline">
          {formatStatusLabel(row.original.entryMethod, locale, "attendance.entryMethod")}
        </Badge>
      ),
    },
    {
      accessorKey: "status",
      header: t("attendance.col.status"),
      cell: ({ row }) => (
        <div className="flex items-center gap-1.5">
          <Badge
            variant={
              row.original.status === "cancelled"
                ? "destructive"
                : row.original.status === "open"
                  ? "default"
                  : "secondary"
            }
          >
            {formatStatusLabel(row.original.status, locale, "attendance.status")}
          </Badge>
          {row.original.isStale ? (
            <Badge variant="outline" className="border-amber-500 text-amber-600 gap-1">
              <AlertTriangle className="size-3" aria-hidden="true" />
              {t("attendance.badge.stale")}
            </Badge>
          ) : null}
        </div>
      ),
    },
    {
      accessorKey: "checkInAt",
      header: t("attendance.col.checkIn"),
      cell: ({ row }) => (
        <span dir="ltr" className="inline-block tabular-nums">
          {formatLocaleDateTime(row.original.checkInAt, locale)}
        </span>
      ),
    },
    {
      accessorKey: "checkOutAt",
      header: t("attendance.col.checkOut"),
      cell: ({ row }) =>
        row.original.checkOutAt ? (
          <div>
            <div dir="ltr" className="inline-block tabular-nums">
              {formatLocaleDateTime(row.original.checkOutAt, locale)}
            </div>
            {row.original.durationMinutes !== null ? (
              <div className="text-xs text-muted-foreground">
                {t("attendance.unit.min", { count: formatLocaleNumber(row.original.durationMinutes, locale) })}
              </div>
            ) : null}
          </div>
        ) : (
          <span className="text-xs text-muted-foreground">—</span>
        ),
    },
    {
      id: "actions",
      header: "",
      cell: ({ row }) => {
        const r = row.original;
        return (
          <div className="flex justify-end gap-1">
            {canCheckOut && r.status === "open" && !r.checkOutAt ? (
              <Button
                size="sm"
                variant="outline"
                disabled={checkOutMutation.isPending}
                onClick={() => checkOutMutation.mutate({ data: { attendanceId: r.id, method: "manual" } })}
              >
                <LogOut className="size-3.5" aria-hidden="true" />
                {t("attendance.action.checkOutShort")}
              </Button>
            ) : null}
            {canEdit && r.status !== "cancelled" ? (
              <Button
                size="icon-sm"
                variant="ghost"
                title={t("attendance.action.correctTimestamps")}
                aria-label={t("attendance.action.correctTimestamps")}
                onClick={() => {
                  setCorrectTarget(r);
                  setCorrectIn(r.checkInAt.slice(0, 16));
                  setCorrectOut(r.checkOutAt ? r.checkOutAt.slice(0, 16) : "");
                  setCorrectReason("");
                }}
              >
                <FileEdit className="size-3.5" aria-hidden="true" />
              </Button>
            ) : null}
            {canCancel && r.status !== "cancelled" ? (
              <Button
                size="icon-sm"
                variant="ghost"
                title={t("attendance.action.softCancel")}
                aria-label={t("attendance.action.softCancel")}
                onClick={() => {
                  setCancelTarget(r);
                  setCancelReason("");
                }}
              >
                <Ban className="size-3.5 text-destructive" aria-hidden="true" />
              </Button>
            ) : null}
          </div>
        );
      },
    },
  ];

  const report = reportQuery.data;
  const analytics = analyticsQuery.data;
  const maxPeak = Math.max(1, ...(analytics?.peakHours.map((p) => p.checkIns) ?? [1]));

  return (
    <ProtectedRoute permission="attendance.view" screenCode="SCR-ATT-01">
      <div className="space-y-6">
        <PageHeader
          title={t("attendance.title")}
          description={t("attendance.subtitle")}
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" size="sm" asChild>
                <Link to="/access">
                  <QrCode className="size-4" aria-hidden="true" />
                  {t("attendance.action.scanner")}
                </Link>
              </Button>
              <Button variant="outline" size="sm" asChild>
                <Link to="/attendance/corrections">
                  <FileEdit className="size-4" aria-hidden="true" />
                  {t("attendance.action.corrections")}
                </Link>
              </Button>
              {canManualIn ? (
                <Button size="sm" onClick={() => setManualOpen(true)}>
                  <Plus className="size-4" aria-hidden="true" />
                  {t("attendance.action.manualCheckIn")}
                </Button>
              ) : null}
            </div>
          }
        />

        {/* Shared Branch Filter */}
        <div className="flex flex-wrap items-center gap-3">
          <Select value={branchId} onValueChange={setBranchId}>
            <SelectTrigger className="w-52"><SelectValue placeholder={t("common.allBranches")} /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("attendance.filter.allBranches")}</SelectItem>
              {auth.accessibleBranches.map((b) => (
                <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Input
            type="date"
            dir="ltr"
            aria-label={t("attendance.filter.dateFromAria")}
            className="w-40"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
          />
          <Input
            type="date"
            dir="ltr"
            aria-label={t("attendance.filter.dateToAria")}
            className="w-40"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
          />
          {canExport ? (
            <Button
              variant="outline"
              size="sm"
              disabled={exportMutation.isPending}
              onClick={() =>
                exportMutation.mutate({
                  data: {
                    branchId: activeBranchFilter,
                    dateFrom: dateFrom || undefined,
                    dateTo: dateTo || undefined,
                    status:
                      statusFilter !== "all"
                        ? (statusFilter as "open" | "completed" | "cancelled" | "auto_closed")
                        : undefined,
                    format: "csv",
                  },
                })
              }
            >
              <Download className="size-4" aria-hidden="true" />
              {t("attendance.action.exportCsv")}
            </Button>
          ) : null}
        </div>

        <Tabs defaultValue="dashboard" className="space-y-4">
          <TabsList>
            <TabsTrigger value="dashboard">{t("attendance.tabs.dashboard")}</TabsTrigger>
            <TabsTrigger value="records">{t("attendance.tabs.records")}</TabsTrigger>
            <TabsTrigger value="analytics" disabled={!canReports}>{t("attendance.tabs.analytics")}</TabsTrigger>
          </TabsList>

          <TabsContent value="dashboard" className="space-y-4">
            {report ? (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
                <Card>
                  <CardHeader className="pb-2"><CardTitle className="text-xs text-muted-foreground">{t("attendance.kpi.todayCheckIns")}</CardTitle></CardHeader>
                  <CardContent className="text-2xl font-bold tabular-nums">{formatLocaleNumber(report.totalCheckIns, locale)}</CardContent>
                </Card>
                <Card>
                  <CardHeader className="pb-2"><CardTitle className="text-xs text-muted-foreground">{t("attendance.kpi.todayCheckOuts")}</CardTitle></CardHeader>
                  <CardContent className="text-2xl font-bold tabular-nums">{formatLocaleNumber(report.totalCheckOuts, locale)}</CardContent>
                </Card>
                <Card>
                  <CardHeader className="pb-2"><CardTitle className="text-xs text-muted-foreground">{t("attendance.kpi.currentlyInside")}</CardTitle></CardHeader>
                  <CardContent className="text-2xl font-bold tabular-nums text-emerald-600">{formatLocaleNumber(report.openNow, locale)}</CardContent>
                </Card>
                <Card>
                  <CardHeader className="pb-2"><CardTitle className="text-xs text-muted-foreground">{t("attendance.kpi.methodSplit")}</CardTitle></CardHeader>
                  <CardContent className="text-lg font-semibold">
                    <span dir="ltr" className="inline-block tabular-nums">
                      {formatLocaleNumber(report.qrCheckIns, locale)} / {formatLocaleNumber(report.manualCheckIns, locale)} / {formatLocaleNumber(report.overrideCheckIns, locale)}
                    </span>
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="pb-2"><CardTitle className="text-xs text-muted-foreground">{t("attendance.kpi.deniedAttempts")}</CardTitle></CardHeader>
                  <CardContent className="text-2xl font-bold tabular-nums text-destructive">{formatLocaleNumber(report.deniedAttempts, locale)}</CardContent>
                </Card>
              </div>
            ) : null}

            {analytics ? (
              <div className="grid gap-4 lg:grid-cols-2">
                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">{t("attendance.card.byBranch")}</CardTitle>
                    <CardDescription className="flex items-center gap-1.5">
                      <span dir="ltr" className="tabular-nums">{formatLocaleDate(analytics.range.dateFrom, locale)}</span>
                      <ArrowRight className="size-3.5 rtl:rotate-180" aria-hidden="true" />
                      <span dir="ltr" className="tabular-nums">{formatLocaleDate(analytics.range.dateTo, locale)}</span>
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-2">
                    {analytics.byBranch.map((b) => (
                      <div key={b.branchId} className="flex items-center justify-between rounded-md border p-2.5 text-sm">
                        <span className="font-medium">{b.branchName}</span>
                        <div className="flex items-center gap-2">
                          <Badge variant="outline">
                            {t("attendance.unit.visits", { count: formatLocaleNumber(b.checkIns, locale) })}
                          </Badge>
                          <Badge variant="default">
                            {t("attendance.unit.inside", { count: formatLocaleNumber(b.openNow, locale) })}
                          </Badge>
                        </div>
                      </div>
                    ))}
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">{t("attendance.card.peakHours")}</CardTitle>
                    <CardDescription>{t("attendance.card.peakHoursDesc")}</CardDescription>
                  </CardHeader>
                  <CardContent>
                    <div dir="ltr" className="grid grid-cols-12 gap-1.5 pt-2">
                      {analytics.peakHours.map((h) => (
                        <div key={h.hour} className="flex flex-col items-center gap-1" title={`${h.label}: ${formatLocaleNumber(h.checkIns, locale)}`}>
                          <div className="flex h-20 w-full items-end rounded bg-muted/50">
                            <div
                              className="w-full rounded bg-primary transition-all"
                              style={{ height: `${Math.round((h.checkIns / maxPeak) * 100)}%` }}
                            />
                          </div>
                          <span className="text-[10px] text-muted-foreground tabular-nums">{h.hour}</span>
                        </div>
                      ))}
                    </div>
                  </CardContent>
                </Card>
              </div>
            ) : null}
          </TabsContent>

          <TabsContent value="records" className="space-y-4">
            <div className="flex flex-wrap items-center gap-3">
              <Input
                placeholder={t("attendance.filter.searchPlaceholder")}
                className="w-64"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t("attendance.filter.allStatuses")}</SelectItem>
                  <SelectItem value="open">{t("attendance.status.open")}</SelectItem>
                  <SelectItem value="completed">{t("attendance.status.completed")}</SelectItem>
                  <SelectItem value="auto_closed">{t("attendance.status.auto_closed")}</SelectItem>
                  <SelectItem value="cancelled">{t("attendance.status.cancelled")}</SelectItem>
                </SelectContent>
              </Select>
              <div className="flex items-center gap-2">
                <Switch id="att-open" checked={onlyOpen} onCheckedChange={setOnlyOpen} />
                <Label htmlFor="att-open" className="text-xs">{t("attendance.filter.openOnly")}</Label>
              </div>
              <div className="flex items-center gap-2">
                <Switch id="att-stale" checked={staleOnly} onCheckedChange={setStaleOnly} />
                <Label htmlFor="att-stale" className="text-xs">{t("attendance.filter.staleSessions")}</Label>
              </div>
            </div>

            <DataTable
              columns={columns}
              data={listQuery.data?.items ?? []}
              isLoading={listQuery.isPending}
              emptyMessage={t("attendance.empty")}
            />
          </TabsContent>

          <TabsContent value="analytics" className="space-y-4">
            {analytics ? (
              <>
                <div className="grid gap-4 sm:grid-cols-4">
                  <Card>
                    <CardHeader className="pb-1"><CardTitle className="text-xs text-muted-foreground">{t("attendance.kpi.totalVisits")}</CardTitle></CardHeader>
                    <CardContent className="text-2xl font-bold tabular-nums">{formatLocaleNumber(analytics.totals.totalVisits, locale)}</CardContent>
                  </Card>
                  <Card>
                    <CardHeader className="pb-1"><CardTitle className="text-xs text-muted-foreground">{t("attendance.kpi.uniqueMembers")}</CardTitle></CardHeader>
                    <CardContent className="text-2xl font-bold tabular-nums">{formatLocaleNumber(analytics.totals.uniqueMembers, locale)}</CardContent>
                  </Card>
                  <Card>
                    <CardHeader className="pb-1"><CardTitle className="text-xs text-muted-foreground">{t("attendance.kpi.avgVisitsPerMember")}</CardTitle></CardHeader>
                    <CardContent className="text-2xl font-bold tabular-nums">{formatLocaleNumber(analytics.totals.avgVisitsPerMember, locale)}</CardContent>
                  </Card>
                  <Card>
                    <CardHeader className="pb-1"><CardTitle className="text-xs text-muted-foreground">{t("attendance.kpi.avgSessionDuration")}</CardTitle></CardHeader>
                    <CardContent className="text-2xl font-bold tabular-nums">
                      {analytics.totals.avgDurationMinutes !== null
                        ? t("attendance.unit.min", { count: formatLocaleNumber(analytics.totals.avgDurationMinutes, locale) })
                        : "—"}
                    </CardContent>
                  </Card>
                </div>

                <div className="grid gap-4 lg:grid-cols-2">
                  <Card>
                    <CardHeader><CardTitle className="text-base">{t("attendance.card.byPlan")}</CardTitle></CardHeader>
                    <CardContent className="space-y-2">
                      {analytics.byPlan.length === 0 ? (
                        <p className="text-sm text-muted-foreground">{t("attendance.card.byPlanEmpty")}</p>
                      ) : (
                        analytics.byPlan.map((p) => (
                          <div key={p.planName} className="flex justify-between rounded-md border p-2 text-sm">
                            <span>{p.planName}</span>
                            <Badge variant="secondary" className="tabular-nums">{formatLocaleNumber(p.checkIns, locale)}</Badge>
                          </div>
                        ))
                      )}
                    </CardContent>
                  </Card>

                  <Card>
                    <CardHeader><CardTitle className="text-base">{t("attendance.card.deniedBreakdown")}</CardTitle></CardHeader>
                    <CardContent className="space-y-2">
                      {analytics.deniedBreakdown.length === 0 ? (
                        <p className="text-sm text-muted-foreground">{t("attendance.card.deniedBreakdownEmpty")}</p>
                      ) : (
                        analytics.deniedBreakdown.map((d) => {
                          const localized = getLocalizedDenialMessage(d.reason, locale, null);
                          return (
                            <div key={d.reason} className="flex items-center justify-between gap-2 rounded-md border p-2 text-sm">
                              <div className="min-w-0">
                                {localized ? (
                                  <div className="text-sm font-medium">{localized}</div>
                                ) : null}
                                <span dir="ltr" className="inline-block font-mono text-xs text-muted-foreground">
                                  {d.reason}
                                </span>
                              </div>
                              <Badge variant="destructive" className="shrink-0 tabular-nums">
                                {formatLocaleNumber(d.count, locale)}
                              </Badge>
                            </div>
                          );
                        })
                      )}
                    </CardContent>
                  </Card>
                </div>

                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">{t("attendance.card.inactiveMembers")}</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-2">
                    {analytics.inactiveMembers.length === 0 ? (
                      <p className="text-sm text-muted-foreground">{t("attendance.card.inactiveMembersEmpty")}</p>
                    ) : (
                      analytics.inactiveMembers.map((m) => (
                        <div key={m.id} className="flex justify-between gap-2 rounded-md border p-2 text-sm">
                          <Link to="/members/$memberId" params={{ memberId: m.id }} className="hover:underline font-medium">
                            {m.fullName}{" "}
                            <span dir="ltr" className="inline-block font-mono text-xs text-muted-foreground">
                              ({m.memberNumber})
                            </span>
                          </Link>
                          <span className="text-xs text-muted-foreground">
                            {m.lastVisitAt
                              ? t("attendance.card.lastVisit", { date: formatLocaleDate(m.lastVisitAt, locale) })
                              : t("attendance.card.neverVisited")}
                          </span>
                        </div>
                      ))
                    )}
                  </CardContent>
                </Card>
              </>
            ) : null}
          </TabsContent>
        </Tabs>

        {/* Manual Check-In Dialog */}
        <Dialog open={manualOpen} onOpenChange={setManualOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t("attendance.dialog.manual.title")}</DialogTitle>
              <DialogDescription>
                {t("attendance.dialog.manual.description")}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-3">
              <div className="space-y-1">
                <Label>{t("common.branch")}</Label>
                <Select value={manualBranchId} onValueChange={setManualBranchId}>
                  <SelectTrigger><SelectValue placeholder={t("facilities.form.selectBranch")} /></SelectTrigger>
                  <SelectContent>
                    {auth.accessibleBranches.map((b) => (
                      <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <Input
                placeholder={t("attendance.dialog.manual.searchPlaceholder")}
                value={manualSearch}
                onChange={(e) => setManualSearch(e.target.value)}
              />
              <Input
                placeholder={t("attendance.dialog.manual.notesPlaceholder")}
                value={manualNotes}
                onChange={(e) => setManualNotes(e.target.value)}
              />
              <div className="max-h-52 space-y-1.5 overflow-y-auto">
                {(manualMembersQuery.data?.items ?? []).map((m) => (
                  <div key={m.id} className="flex items-center justify-between rounded-md border p-2 text-sm">
                    <span>
                      {m.fullName}{" "}
                      <span dir="ltr" className="inline-block font-mono text-xs text-muted-foreground">
                        ({m.memberNumber})
                      </span>
                    </span>
                    <Button
                      size="sm"
                      disabled={manualCheckInMutation.isPending || !manualBranchId}
                      onClick={() =>
                        manualCheckInMutation.mutate({
                          data: {
                            branchId: manualBranchId,
                            memberId: m.id,
                            notes: manualNotes.trim() || null,
                            requestId: crypto.randomUUID(),
                            idempotencyKey: `mci-${crypto.randomUUID()}`,
                          },
                        })
                      }
                    >
                      <UserCheck className="size-3.5" aria-hidden="true" />
                      {t("attendance.action.checkIn")}
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          </DialogContent>
        </Dialog>

        {/* Soft-Cancel Dialog */}
        <Dialog open={Boolean(cancelTarget)} onOpenChange={(o) => !o && setCancelTarget(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t("attendance.dialog.cancel.title")}</DialogTitle>
              <DialogDescription>
                {t("attendance.dialog.cancel.description")}
              </DialogDescription>
            </DialogHeader>
            <Textarea
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder={t("attendance.dialog.cancel.reasonPlaceholder")}
            />
            <DialogFooter>
              <Button variant="outline" onClick={() => setCancelTarget(null)}>{t("common.close")}</Button>
              <Button
                variant="destructive"
                disabled={cancelMutation.isPending || cancelReason.trim().length < 5}
                onClick={() =>
                  cancelTarget &&
                  cancelMutation.mutate({
                    data: { attendanceId: cancelTarget.id, reason: cancelReason.trim() },
                  })
                }
              >
                {t("attendance.action.confirmCancel")}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Correction Dialog */}
        <Dialog open={Boolean(correctTarget)} onOpenChange={(o) => !o && setCorrectTarget(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t("attendance.dialog.correct.title")}</DialogTitle>
              <DialogDescription>
                {t("attendance.dialog.correct.description")}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-3">
              <div className="space-y-1">
                <Label>{t("attendance.dialog.correct.checkInLabel")}</Label>
                <Input dir="ltr" type="datetime-local" value={correctIn} onChange={(e) => setCorrectIn(e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label>{t("attendance.dialog.correct.checkOutLabel")}</Label>
                <Input dir="ltr" type="datetime-local" value={correctOut} onChange={(e) => setCorrectOut(e.target.value)} />
              </div>
              <Textarea
                value={correctReason}
                onChange={(e) => setCorrectReason(e.target.value)}
                placeholder={t("attendance.dialog.correct.reasonPlaceholder")}
              />
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setCorrectTarget(null)}>{t("common.close")}</Button>
              <Button
                disabled={correctMutation.isPending || correctReason.trim().length < 5 || !correctIn}
                onClick={() =>
                  correctTarget &&
                  correctMutation.mutate({
                    data: {
                      attendanceId: correctTarget.id,
                      newCheckInAt: new Date(`${correctIn}:00.000Z`).toISOString(),
                      newCheckOutAt: correctOut ? new Date(`${correctOut}:00.000Z`).toISOString() : null,
                      reason: correctReason.trim(),
                    },
                  })
                }
              >
                {t("attendance.action.saveCorrection")}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </ProtectedRoute>
  );
}
