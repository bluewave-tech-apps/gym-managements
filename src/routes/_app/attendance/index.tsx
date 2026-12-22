import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { LogOut } from "lucide-react";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { PermissionGuard, ProtectedRoute } from "@/components/auth/permission-guard";
import { DataTable } from "@/components/shared/data-table";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { useAuthorization } from "@/hooks/use-permission";
import { getErrorMessage } from "@/lib/errors";
import { membershipKeys } from "@/lib/query-keys";
import {
  checkOutFn,
  getDailyAttendanceReportFn,
  listAttendanceFn,
} from "@/server/functions/attendance";

export const Route = createFileRoute("/_app/attendance/")({
  head: () => ({ meta: [{ title: `Attendance · ${APP_NAME}` }] }),
  component: AttendancePage,
});

interface AttendanceRow {
  id: string;
  branchName: string;
  memberId: string;
  memberNumber: string;
  memberName: string;
  entryMethod: string;
  checkInAt: string;
  checkOutAt: string | null;
}

function AttendancePage() {
  const auth = useAuthorization();
  const queryClient = useQueryClient();
  const [onlyOpen, setOnlyOpen] = React.useState(false);

  const reportQuery = useQuery({
    queryKey: membershipKeys.attendance.dailyReport({}),
    queryFn: () => getDailyAttendanceReportFn({ data: {} }),
    enabled: auth.hasPermission("attendance.reports"),
  });

  const listQuery = useQuery({
    queryKey: membershipKeys.attendance.list({ onlyOpen }),
    queryFn: () => listAttendanceFn({ data: { onlyOpen, page: 1, pageSize: 50 } }),
  });

  const checkOutMutation = useMutation({
    mutationFn: checkOutFn,
    onSuccess: async () => {
      toast.success("Member checked out");
      await queryClient.invalidateQueries({ queryKey: membershipKeys.attendance.all() });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const columns: ColumnDef<AttendanceRow>[] = [
    { accessorKey: "memberName", header: "Member" },
    { accessorKey: "memberNumber", header: "Code" },
    { accessorKey: "branchName", header: "Branch" },
    {
      accessorKey: "entryMethod",
      header: "Method",
      cell: ({ row }) => <Badge variant="outline" className="capitalize">{row.original.entryMethod.replace("_", " ")}</Badge>,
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
          new Date(row.original.checkOutAt).toLocaleString()
        ) : (
          <Badge variant="default">Open Session</Badge>
        ),
    },
    {
      id: "actions",
      header: "",
      cell: ({ row }) =>
        !row.original.checkOutAt ? (
          <PermissionGuard permission="attendance.check_out">
            <Button
              size="sm"
              variant="outline"
              disabled={checkOutMutation.isPending}
              onClick={() => checkOutMutation.mutate({ data: { attendanceId: row.original.id } })}
            >
              <LogOut className="size-3.5" aria-hidden="true" />
              Check Out
            </Button>
          </PermissionGuard>
        ) : null,
    },
  ];

  const report = reportQuery.data;

  return (
    <ProtectedRoute permission="attendance.view" screenCode="SCR-ATT-01">
      <div className="space-y-6">
        <PageHeader
          title="Attendance"
          description="Permanent check-in / check-out history, live open sessions, and daily attendance summary."
          actions={
            <div className="flex items-center gap-2">
              <Switch id="att-open" checked={onlyOpen} onCheckedChange={setOnlyOpen} />
              <Label htmlFor="att-open">Open sessions only</Label>
            </div>
          }
        />

        {report ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-sm text-muted-foreground">Today&apos;s Check-Ins</CardTitle></CardHeader>
              <CardContent className="text-2xl font-bold">{report.totalCheckIns}</CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-sm text-muted-foreground">Currently Inside</CardTitle></CardHeader>
              <CardContent className="text-2xl font-bold">{report.openNow}</CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-sm text-muted-foreground">QR / Manual / Override</CardTitle></CardHeader>
              <CardContent className="text-lg font-semibold">
                {report.qrCheckIns} / {report.manualCheckIns} / {report.overrideCheckIns}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-sm text-muted-foreground">Denied Attempts</CardTitle></CardHeader>
              <CardContent className="text-2xl font-bold text-destructive">{report.deniedAttempts}</CardContent>
            </Card>
          </div>
        ) : null}

        <DataTable
          columns={columns}
          data={listQuery.data?.items ?? []}
          isLoading={listQuery.isPending}
          emptyMessage="No attendance records found."
        />
      </div>
    </ProtectedRoute>
  );
}
