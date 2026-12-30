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
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import {
  formatLocaleDate,
  formatLocaleNumber,
  formatStatusLabel,
  getLocalizedErrorMessage,
} from "@/lib/i18n/index";
import { schedulingKeys } from "@/lib/query-keys";
import { listBranchesFn } from "@/server/functions/organization";
import { exportSessionsCsvFn, listClassSessionsFn } from "@/server/functions/class-sessions";

export const Route = createFileRoute("/_app/scheduling/list")({
  head: () => ({ meta: [{ title: `Schedule List · ${APP_NAME}` }] }),
  component: ScheduleListPage,
});

function ScheduleListPage() {
  const { t, locale } = useI18n();
  useDocumentTitle("scheduling.list.title");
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
      toast.success(t("scheduling.list.exported", { count: formatLocaleNumber(res.rowCount, locale) }));
    },
    onError: (e) => toast.error(getLocalizedErrorMessage(e, locale)),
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
                  {t("scheduling.action.exportCsv")}
                </Button>
              </PermissionGuard>
              <PermissionGuard anyOf={["class_scheduling.create_series", "class_scheduling.create"]}>
                <Button asChild size="sm">
                  <Link to="/scheduling/new">
                    <Plus className="size-4" aria-hidden="true" />
                    {t("scheduling.action.newSchedule")}
                  </Link>
                </Button>
              </PermissionGuard>
            </div>
          }
        />

        <div className="grid grid-cols-2 gap-3 md:grid-cols-6">
          <Input placeholder={t("scheduling.filter.searchClass")} value={search} onChange={(e) => setSearch(e.target.value)} />
          <Select value={branchId} onValueChange={setBranchId}>
            <SelectTrigger><SelectValue placeholder={t("common.branch")} /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("common.allBranches")}</SelectItem>
              {(branchesQ.data?.items ?? []).map((b) => <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger><SelectValue placeholder={t("common.status")} /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("scheduling.status.all")}</SelectItem>
              <SelectItem value="draft">{t("scheduling.status.draft")}</SelectItem>
              <SelectItem value="scheduled">{t("scheduling.status.scheduled")}</SelectItem>
              <SelectItem value="in_progress">{t("scheduling.status.in_progress")}</SelectItem>
              <SelectItem value="completed">{t("scheduling.status.completed")}</SelectItem>
              <SelectItem value="cancelled">{t("scheduling.status.cancelled")}</SelectItem>
            </SelectContent>
          </Select>
          <Select value={sessionType} onValueChange={setSessionType}>
            <SelectTrigger><SelectValue placeholder={t("scheduling.filter.type")} /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("scheduling.sessionType.all")}</SelectItem>
              <SelectItem value="one_time">{t("scheduling.sessionType.one_time")}</SelectItem>
              <SelectItem value="recurring">{t("scheduling.sessionType.recurring")}</SelectItem>
              <SelectItem value="manual">{t("scheduling.sessionType.manual")}</SelectItem>
              <SelectItem value="replacement">{t("scheduling.sessionType.replacement")}</SelectItem>
            </SelectContent>
          </Select>
          <Input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} aria-label={t("scheduling.filter.fromDate")} />
          <Input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} aria-label={t("scheduling.filter.toDate")} />
        </div>

        <DataTable
          data={q.data?.items ?? []}
          isLoading={q.isPending}
          emptyMessage={t("scheduling.list.empty")}
          columns={[
            {
              accessorKey: "occurrenceDate",
              header: t("scheduling.col.date"),
              cell: ({ row }) => formatLocaleDate(row.original.occurrenceDate, locale),
            },
            {
              accessorKey: "className",
              header: t("scheduling.col.class"),
              cell: ({ row }) => (
                <Link to="/scheduling/$sessionId" params={{ sessionId: row.original.id }} className="font-medium hover:underline">
                  {row.original.className}
                </Link>
              ),
            },
            { accessorKey: "branchName", header: t("scheduling.col.branch") },
            { accessorKey: "facilityName", header: t("scheduling.col.facility"), cell: ({ row }) => row.original.facilityName ?? "—" },
            {
              id: "trainers",
              header: t("scheduling.col.trainers"),
              cell: ({ row }) => row.original.trainers.map((tr) => tr.name).join(", ") || "—",
            },
            {
              id: "cap",
              header: t("scheduling.col.bookedCap"),
              cell: ({ row }) => (
                <span dir="ltr">
                  {formatLocaleNumber(row.original.bookedCount, locale)} / {formatLocaleNumber(row.original.capacity, locale)}
                </span>
              ),
            },
            {
              accessorKey: "sessionType",
              header: t("scheduling.col.type"),
              cell: ({ row }) => (
                <Badge variant="outline">
                  {formatStatusLabel(row.original.sessionType, locale, "scheduling.sessionType")}
                </Badge>
              ),
            },
            { accessorKey: "status", header: t("scheduling.col.lifecycle"), cell: ({ row }) => <SessionStatusBadge status={row.original.status} /> },
            { accessorKey: "bookingAvailability", header: t("scheduling.col.booking"), cell: ({ row }) => <BookingAvailabilityBadge availability={row.original.bookingAvailability} /> },
          ]}
        />
      </div>
    </ProtectedRoute>
  );
}
