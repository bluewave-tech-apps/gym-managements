import * as React from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Download, Plus } from "lucide-react";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { PermissionGuard, ProtectedRoute } from "@/components/auth/permission-guard";
import { DataTable } from "@/components/shared/data-table";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  BookingAvailabilityBadge,
  SessionStatusBadge,
} from "@/features/scheduling/components/status-badges";
import { getErrorMessage } from "@/lib/errors";
import { useI18n } from "@/lib/i18n";
import { schedulingKeys } from "@/lib/query-keys";
import { listBranchesFn } from "@/server/functions/organization";
import { exportSessionsCsvFn, listClassSessionsFn } from "@/server/functions/class-sessions";

export const Route = createFileRoute("/_app/scheduling/list")({
  head: () => ({ meta: [{ title: `Schedule List · ${APP_NAME}` }] }),
  component: ScheduleListPage,
});

function ScheduleListPage() {
  const { t } = useI18n();
  const [branchId, setBranchId] = React.useState("all");
  const [status, setStatus] = React.useState("all");
  const [sessionType, setSessionType] = React.useState("all");
  const [dateFrom, setDateFrom] = React.useState("");
  const [dateTo, setDateTo] = React.useState("");
  const [search, setSearch] = React.useState("");

  const branchesQ = useQuery({ queryKey: ["branches", "list"], queryFn: () => listBranchesFn({ data: { page: 1, pageSize: 100 } }) });
  const q = useQuery({
    queryKey: schedulingKeys.sessions.list({ branchId, status, sessionType, dateFrom, dateTo, search }),
    queryFn: () =>
      listClassSessionsFn({
        data: {
          branchId: branchId === "all" ? null : branchId,
          status: status === "all" ? null : (status as "draft" | "scheduled" | "in_progress" | "completed" | "cancelled"),
          sessionType: sessionType === "all" ? null : (sessionType as "one_time" | "recurring" | "manual" | "replacement"),
          dateFrom: dateFrom || undefined,
          dateTo: dateTo || undefined,
          search: search || undefined,
          page: 1,
          pageSize: 100,
        },
      }),
  });

  const exportM = useMutation({
    mutationFn: exportSessionsCsvFn,
    onSuccess: (res) => {
      const blob = new Blob([res.csv], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "class-schedules.csv";
      a.click();
      URL.revokeObjectURL(url);
      toast.success(`Exported ${res.rowCount} session(s)`);
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;

  return (
    <ProtectedRoute permission="class_scheduling.view" screenCode="SCR-SCH-05">
      <div className="space-y-6">
        <PageHeader
          title={t("scheduling.list.title")}
          description={t("scheduling.list.subtitle")}
          actions={
            <div className="flex gap-2">
              <PermissionGuard permission="class_scheduling.export">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={exportM.isPending}
                  onClick={() =>
                    exportM.mutate({
                      data: {
                        branchId: branchId === "all" ? null : branchId,
                        status: status === "all" ? null : (status as "draft" | "scheduled" | "in_progress" | "completed" | "cancelled"),
                        dateFrom: dateFrom || undefined,
                        dateTo: dateTo || undefined,
                      },
                    })
                  }
                >
                  <Download className="size-4" aria-hidden="true" />
                  Export CSV
                </Button>
              </PermissionGuard>
              <PermissionGuard anyOf={["class_scheduling.create_series", "class_scheduling.create"]}>
                <Button asChild size="sm">
                  <Link to="/scheduling/new">
                    <Plus className="size-4" aria-hidden="true" />
                    New Schedule
                  </Link>
                </Button>
              </PermissionGuard>
            </div>
          }
        />

        <div className="grid grid-cols-2 gap-3 md:grid-cols-6">
          <Input placeholder="Search class…" value={search} onChange={(e) => setSearch(e.target.value)} />
          <Select value={branchId} onValueChange={setBranchId}>
            <SelectTrigger><SelectValue placeholder="Branch" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All branches</SelectItem>
              {(branchesQ.data?.items ?? []).map((b) => <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger><SelectValue placeholder="Status" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All statuses</SelectItem>
              <SelectItem value="draft">Draft</SelectItem>
              <SelectItem value="scheduled">Scheduled</SelectItem>
              <SelectItem value="in_progress">In Progress</SelectItem>
              <SelectItem value="completed">Completed</SelectItem>
              <SelectItem value="cancelled">Cancelled</SelectItem>
            </SelectContent>
          </Select>
          <Select value={sessionType} onValueChange={setSessionType}>
            <SelectTrigger><SelectValue placeholder="Type" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All types</SelectItem>
              <SelectItem value="one_time">One-Time</SelectItem>
              <SelectItem value="recurring">Recurring</SelectItem>
              <SelectItem value="manual">Manual</SelectItem>
              <SelectItem value="replacement">Replacement</SelectItem>
            </SelectContent>
          </Select>
          <Input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} aria-label="From date" />
          <Input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} aria-label="To date" />
        </div>

        <DataTable
          data={q.data?.items ?? []}
          isLoading={q.isPending}
          emptyMessage="No sessions match the filters."
          columns={[
            { accessorKey: "occurrenceDate", header: "Date" },
            {
              accessorKey: "className",
              header: "Class",
              cell: ({ row }) => (
                <Link to="/scheduling/$sessionId" params={{ sessionId: row.original.id }} className="font-medium hover:underline">
                  {row.original.className}
                </Link>
              ),
            },
            { accessorKey: "branchName", header: "Branch" },
            { accessorKey: "facilityName", header: "Facility", cell: ({ row }) => row.original.facilityName ?? "—" },
            {
              id: "trainers",
              header: "Trainers",
              cell: ({ row }) => row.original.trainers.map((t) => t.name).join(", ") || "—",
            },
            { id: "cap", header: "Booked / Cap", cell: ({ row }) => `${row.original.bookedCount} / ${row.original.capacity}` },
            {
              accessorKey: "sessionType",
              header: "Type",
              cell: ({ row }) => <Badge variant="outline" className="capitalize">{row.original.sessionType.replace("_", " ")}</Badge>,
            },
            { accessorKey: "status", header: "Lifecycle", cell: ({ row }) => <SessionStatusBadge status={row.original.status} /> },
            { accessorKey: "bookingAvailability", header: "Booking", cell: ({ row }) => <BookingAvailabilityBadge availability={row.original.bookingAvailability} /> },
          ]}
        />
      </div>
    </ProtectedRoute>
  );
}
