import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import {
  AlertTriangle,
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
import { membersListQueryOptions } from "@/features/members/queries";
import { useAttendanceRealtime } from "@/hooks/use-attendance-realtime";
import { useAuthorization } from "@/hooks/use-permission";
import { getErrorMessage } from "@/lib/errors";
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
      toast.success("Member checked out");
      await invalidateAll();
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const manualCheckInMutation = useMutation({
    mutationFn: manualCheckInFn,
    onSuccess: async (res) => {
      if (res.success) {
        toast.success("Member checked in manually");
        setManualOpen(false);
        setManualNotes("");
        setManualSearch("");
        await invalidateAll();
      } else {
        toast.error(res.access.messageEn ?? "Access denied");
      }
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const cancelMutation = useMutation({
    mutationFn: cancelAttendanceFn,
    onSuccess: async () => {
      toast.success("Attendance record soft-cancelled");
      setCancelTarget(null);
      setCancelReason("");
      await invalidateAll();
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const correctMutation = useMutation({
    mutationFn: correctAttendanceFn,
    onSuccess: async () => {
      toast.success("Attendance correction recorded");
      setCorrectTarget(null);
      setCorrectReason("");
      await invalidateAll();
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const exportMutation = useMutation({
    mutationFn: exportAttendanceFn,
    onSuccess: (res) => {
      downloadBase64(res.filename, res.mimeType, res.contentBase64);
      toast.success(`Exported ${res.rowCount} records`);
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const columns: ColumnDef<AttendanceRow>[] = [
    {
      accessorKey: "memberName",
      header: "Member",
      cell: ({ row }) => (
        <div>
          <Link
            to="/members/$memberId"
            params={{ memberId: row.original.memberId }}
            className="font-medium hover:underline"
          >
            {row.original.memberName}
          </Link>
          <p className="font-mono text-xs text-muted-foreground">{row.original.memberNumber}</p>
        </div>
      ),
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
      accessorKey: "status",
      header: "Status",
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
            className="capitalize"
          >
            {row.original.status.replace("_", " ")}
          </Badge>
          {row.original.isStale ? (
            <Badge variant="outline" className="border-amber-500 text-amber-600 gap-1">
              <AlertTriangle className="size-3" />
              Stale
            </Badge>
          ) : null}
        </div>
      ),
    },
    {
      accessorKey: "checkInAt",
      header: "Check In",
      cell: ({ row }) => new Date(row.original.checkInAt).toLocaleString(),
    },
    {
      accessorKey: "checkOutAt",
      header: "Check Out",
      cell: ({ row }) =>
        row.original.checkOutAt ? (
          <div>
            <div>{new Date(row.original.checkOutAt).toLocaleString()}</div>
            {row.original.durationMinutes !== null ? (
              <span className="text-xs text-muted-foreground">{row.original.durationMinutes} min</span>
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
                Out
              </Button>
            ) : null}
            {canEdit && r.status !== "cancelled" ? (
              <Button
                size="icon-sm"
                variant="ghost"
                title="Correct timestamps"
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
                title="Soft-cancel record"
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
          title="Attendance Management"
          description="Live attendance dashboard, branch-timezone analytics, check-in/out records, corrections, and exports."
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" size="sm" asChild>
                <Link to="/access">
                  <QrCode className="size-4" aria-hidden="true" />
                  Scanner
                </Link>
              </Button>
              <Button variant="outline" size="sm" asChild>
                <Link to="/attendance/corrections">
                  <FileEdit className="size-4" aria-hidden="true" />
                  Corrections
                </Link>
              </Button>
              {canManualIn ? (
                <Button size="sm" onClick={() => setManualOpen(true)}>
                  <Plus className="size-4" aria-hidden="true" />
                  Manual Check-In
                </Button>
              ) : null}
            </div>
          }
        />

        {/* Shared Branch Filter */}
        <div className="flex flex-wrap items-center gap-3">
          <Select value={branchId} onValueChange={setBranchId}>
            <SelectTrigger className="w-52"><SelectValue placeholder="All branches" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Permitted Branches</SelectItem>
              {auth.accessibleBranches.map((b) => (
                <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Input type="date" className="w-40" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
          <Input type="date" className="w-40" value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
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
              Export CSV
            </Button>
          ) : null}
        </div>

        <Tabs defaultValue="dashboard" className="space-y-4">
          <TabsList>
            <TabsTrigger value="dashboard">Dashboard</TabsTrigger>
            <TabsTrigger value="records">Records</TabsTrigger>
            <TabsTrigger value="analytics" disabled={!canReports}>Reports & Analytics</TabsTrigger>
          </TabsList>

          <TabsContent value="dashboard" className="space-y-4">
            {report ? (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
                <Card>
                  <CardHeader className="pb-2"><CardTitle className="text-xs text-muted-foreground">Today&apos;s Check-Ins</CardTitle></CardHeader>
                  <CardContent className="text-2xl font-bold">{report.totalCheckIns}</CardContent>
                </Card>
                <Card>
                  <CardHeader className="pb-2"><CardTitle className="text-xs text-muted-foreground">Today&apos;s Check-Outs</CardTitle></CardHeader>
                  <CardContent className="text-2xl font-bold">{report.totalCheckOuts}</CardContent>
                </Card>
                <Card>
                  <CardHeader className="pb-2"><CardTitle className="text-xs text-muted-foreground">Currently Inside</CardTitle></CardHeader>
                  <CardContent className="text-2xl font-bold text-emerald-600">{report.openNow}</CardContent>
                </Card>
                <Card>
                  <CardHeader className="pb-2"><CardTitle className="text-xs text-muted-foreground">QR / Manual / Override</CardTitle></CardHeader>
                  <CardContent className="text-lg font-semibold">
                    {report.qrCheckIns} / {report.manualCheckIns} / {report.overrideCheckIns}
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="pb-2"><CardTitle className="text-xs text-muted-foreground">Denied Attempts</CardTitle></CardHeader>
                  <CardContent className="text-2xl font-bold text-destructive">{report.deniedAttempts}</CardContent>
                </Card>
              </div>
            ) : null}

            {analytics ? (
              <div className="grid gap-4 lg:grid-cols-2">
                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">Attendance by Branch</CardTitle>
                    <CardDescription>{analytics.range.dateFrom} → {analytics.range.dateTo}</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-2">
                    {analytics.byBranch.map((b) => (
                      <div key={b.branchId} className="flex items-center justify-between rounded-md border p-2.5 text-sm">
                        <span className="font-medium">{b.branchName}</span>
                        <div className="flex items-center gap-2">
                          <Badge variant="outline">{b.checkIns} visits</Badge>
                          <Badge variant="default">{b.openNow} inside</Badge>
                        </div>
                      </div>
                    ))}
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">Peak Hours (Branch Local Time)</CardTitle>
                    <CardDescription>Distribution of check-ins across 24 hours</CardDescription>
                  </CardHeader>
                  <CardContent>
                    <div className="grid grid-cols-12 gap-1.5 pt-2">
                      {analytics.peakHours.map((h) => (
                        <div key={h.hour} className="flex flex-col items-center gap-1" title={`${h.label}: ${h.checkIns}`}>
                          <div className="flex h-20 w-full items-end rounded bg-muted/50">
                            <div
                              className="w-full rounded bg-primary transition-all"
                              style={{ height: `${Math.round((h.checkIns / maxPeak) * 100)}%` }}
                            />
                          </div>
                          <span className="text-[10px] text-muted-foreground">{h.hour}</span>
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
                placeholder="Search member name or code…"
                className="w-64"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Statuses</SelectItem>
                  <SelectItem value="open">Open</SelectItem>
                  <SelectItem value="completed">Completed</SelectItem>
                  <SelectItem value="auto_closed">Auto Closed</SelectItem>
                  <SelectItem value="cancelled">Cancelled</SelectItem>
                </SelectContent>
              </Select>
              <div className="flex items-center gap-2">
                <Switch id="att-open" checked={onlyOpen} onCheckedChange={setOnlyOpen} />
                <Label htmlFor="att-open" className="text-xs">Open only</Label>
              </div>
              <div className="flex items-center gap-2">
                <Switch id="att-stale" checked={staleOnly} onCheckedChange={setStaleOnly} />
                <Label htmlFor="att-stale" className="text-xs">Stale sessions</Label>
              </div>
            </div>

            <DataTable
              columns={columns}
              data={listQuery.data?.items ?? []}
              isLoading={listQuery.isPending}
              emptyMessage="No attendance records found."
            />
          </TabsContent>

          <TabsContent value="analytics" className="space-y-4">
            {analytics ? (
              <>
                <div className="grid gap-4 sm:grid-cols-4">
                  <Card>
                    <CardHeader className="pb-1"><CardTitle className="text-xs text-muted-foreground">Total Visits</CardTitle></CardHeader>
                    <CardContent className="text-2xl font-bold">{analytics.totals.totalVisits}</CardContent>
                  </Card>
                  <Card>
                    <CardHeader className="pb-1"><CardTitle className="text-xs text-muted-foreground">Unique Members</CardTitle></CardHeader>
                    <CardContent className="text-2xl font-bold">{analytics.totals.uniqueMembers}</CardContent>
                  </Card>
                  <Card>
                    <CardHeader className="pb-1"><CardTitle className="text-xs text-muted-foreground">Avg Visits / Member</CardTitle></CardHeader>
                    <CardContent className="text-2xl font-bold">{analytics.totals.avgVisitsPerMember}</CardContent>
                  </Card>
                  <Card>
                    <CardHeader className="pb-1"><CardTitle className="text-xs text-muted-foreground">Avg Session Duration</CardTitle></CardHeader>
                    <CardContent className="text-2xl font-bold">
                      {analytics.totals.avgDurationMinutes !== null ? `${analytics.totals.avgDurationMinutes} min` : "—"}
                    </CardContent>
                  </Card>
                </div>

                <div className="grid gap-4 lg:grid-cols-2">
                  <Card>
                    <CardHeader><CardTitle className="text-base">Attendance by Plan</CardTitle></CardHeader>
                    <CardContent className="space-y-2">
                      {analytics.byPlan.length === 0 ? (
                        <p className="text-sm text-muted-foreground">No visits in range.</p>
                      ) : (
                        analytics.byPlan.map((p) => (
                          <div key={p.planName} className="flex justify-between rounded-md border p-2 text-sm">
                            <span>{p.planName}</span>
                            <Badge variant="secondary">{p.checkIns}</Badge>
                          </div>
                        ))
                      )}
                    </CardContent>
                  </Card>

                  <Card>
                    <CardHeader><CardTitle className="text-base">Rejected Attempts Breakdown</CardTitle></CardHeader>
                    <CardContent className="space-y-2">
                      {analytics.deniedBreakdown.length === 0 ? (
                        <p className="text-sm text-muted-foreground">Zero rejected attempts in range.</p>
                      ) : (
                        analytics.deniedBreakdown.map((d) => (
                          <div key={d.reason} className="flex justify-between rounded-md border p-2 text-sm">
                            <span className="font-mono text-xs">{d.reason}</span>
                            <Badge variant="destructive">{d.count}</Badge>
                          </div>
                        ))
                      )}
                    </CardContent>
                  </Card>
                </div>

                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">Inactive Active Members (No Visit in 14+ Days)</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-2">
                    {analytics.inactiveMembers.length === 0 ? (
                      <p className="text-sm text-muted-foreground">All active members visited recently.</p>
                    ) : (
                      analytics.inactiveMembers.map((m) => (
                        <div key={m.id} className="flex justify-between rounded-md border p-2 text-sm">
                          <Link to="/members/$memberId" params={{ memberId: m.id }} className="hover:underline font-medium">
                            {m.fullName} <span className="font-mono text-xs text-muted-foreground">({m.memberNumber})</span>
                          </Link>
                          <span className="text-xs text-muted-foreground">
                            {m.lastVisitAt ? `Last: ${new Date(m.lastVisitAt).toLocaleDateString()}` : "Never visited"}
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
              <DialogTitle>Manual Check-In</DialogTitle>
              <DialogDescription>
                Runs the full Access Eligibility Engine (only QR validation is skipped).
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-3">
              <div className="space-y-1">
                <Label>Branch</Label>
                <Select value={manualBranchId} onValueChange={setManualBranchId}>
                  <SelectTrigger><SelectValue placeholder="Select branch" /></SelectTrigger>
                  <SelectContent>
                    {auth.accessibleBranches.map((b) => (
                      <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <Input
                placeholder="Search member (min 2 chars)…"
                value={manualSearch}
                onChange={(e) => setManualSearch(e.target.value)}
              />
              <Input
                placeholder="Optional note…"
                value={manualNotes}
                onChange={(e) => setManualNotes(e.target.value)}
              />
              <div className="max-h-52 space-y-1.5 overflow-y-auto">
                {(manualMembersQuery.data?.items ?? []).map((m) => (
                  <div key={m.id} className="flex items-center justify-between rounded-md border p-2 text-sm">
                    <span>{m.fullName} <span className="font-mono text-xs text-muted-foreground">({m.memberNumber})</span></span>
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
                      Check In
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
              <DialogTitle>Soft-Cancel Attendance Record</DialogTitle>
              <DialogDescription>
                Records are never deleted. This marks the record as cancelled and logs an immutable audit event.
              </DialogDescription>
            </DialogHeader>
            <Textarea
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="Mandatory cancellation reason (min 5 characters)"
            />
            <DialogFooter>
              <Button variant="outline" onClick={() => setCancelTarget(null)}>Close</Button>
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
                Confirm Cancel
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Correction Dialog */}
        <Dialog open={Boolean(correctTarget)} onOpenChange={(o) => !o && setCorrectTarget(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Correct Attendance Timestamps</DialogTitle>
              <DialogDescription>
                Every correction writes an immutable record to attendance_corrections and audit_logs.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-3">
              <div className="space-y-1">
                <Label>Check-In (UTC)</Label>
                <Input type="datetime-local" value={correctIn} onChange={(e) => setCorrectIn(e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label>Check-Out (UTC, optional)</Label>
                <Input type="datetime-local" value={correctOut} onChange={(e) => setCorrectOut(e.target.value)} />
              </div>
              <Textarea
                value={correctReason}
                onChange={(e) => setCorrectReason(e.target.value)}
                placeholder="Mandatory correction reason (min 5 characters)"
              />
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setCorrectTarget(null)}>Close</Button>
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
                Save Correction
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </ProtectedRoute>
  );
}
