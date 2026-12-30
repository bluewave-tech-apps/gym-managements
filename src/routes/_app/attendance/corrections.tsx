import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { ArrowLeft } from "lucide-react";
import { APP_NAME } from "@/config/app";
import { ProtectedRoute } from "@/components/auth/permission-guard";
import { DataTable } from "@/components/shared/data-table";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import { formatLocaleDateTime } from "@/lib/i18n-utils";
import { membershipKeys } from "@/lib/query-keys";
import { listAttendanceCorrectionsFn } from "@/server/functions/attendance";

export const Route = createFileRoute("/_app/attendance/corrections")({
  head: () => ({ meta: [{ title: `Attendance Corrections · ${APP_NAME}` }] }),
  component: AttendanceCorrectionsPage,
});

interface CorrectionRow {
  id: string;
  branchName: string;
  memberName: string;
  memberNumber: string;
  previousCheckInAt: string;
  previousCheckOutAt: string | null;
  newCheckInAt: string;
  newCheckOutAt: string | null;
  reason: string;
  correctedByName: string;
  createdAt: string;
}

function AttendanceCorrectionsPage() {
  useDocumentTitle("attendance.corrections.title");
  const { locale, t } = useI18n();
  const q = useQuery({
    queryKey: membershipKeys.attendance.corrections(),
    queryFn: () => listAttendanceCorrectionsFn({ data: { page: 1, pageSize: 50 } }),
  });

  const columns = React.useMemo<ColumnDef<CorrectionRow>[]>(
    () => [
      {
        accessorKey: "createdAt",
        header: t("attendance.corrections.col.correctedAt"),
        cell: ({ row }) => (
          <span dir="ltr" className="inline-block tabular-nums">
            {formatLocaleDateTime(row.original.createdAt, locale)}
          </span>
        ),
      },
      {
        accessorKey: "memberName",
        header: t("attendance.corrections.col.member"),
        cell: ({ row }) => (
          <span>
            {row.original.memberName}{" "}
            <span dir="ltr" className="inline-block font-mono text-xs text-muted-foreground">
              ({row.original.memberNumber})
            </span>
          </span>
        ),
      },
      { accessorKey: "branchName", header: t("attendance.corrections.col.branch") },
      {
        id: "before",
        header: t("attendance.corrections.col.previous"),
        cell: ({ row }) => (
          <div className="text-xs text-muted-foreground">
            <div>
              {t("attendance.corrections.inLabel", {
                time: formatLocaleDateTime(row.original.previousCheckInAt, locale),
              })}
            </div>
            <div>
              {t("attendance.corrections.outLabel", {
                time: row.original.previousCheckOutAt
                  ? formatLocaleDateTime(row.original.previousCheckOutAt, locale)
                  : t("attendance.corrections.open"),
              })}
            </div>
          </div>
        ),
      },
      {
        id: "after",
        header: t("attendance.corrections.col.updated"),
        cell: ({ row }) => (
          <div className="text-xs font-medium">
            <div>
              {t("attendance.corrections.inLabel", {
                time: formatLocaleDateTime(row.original.newCheckInAt, locale),
              })}
            </div>
            <div>
              {t("attendance.corrections.outLabel", {
                time: row.original.newCheckOutAt
                  ? formatLocaleDateTime(row.original.newCheckOutAt, locale)
                  : t("attendance.corrections.open"),
              })}
            </div>
          </div>
        ),
      },
      { accessorKey: "reason", header: t("attendance.corrections.col.reason") },
      { accessorKey: "correctedByName", header: t("attendance.corrections.col.by") },
    ],
    [locale, t],
  );

  return (
    <ProtectedRoute permission="attendance.correct" screenCode="SCR-ATT-02">
      <div className="space-y-6">
        <PageHeader
          title={t("attendance.corrections.title")}
          description={t("attendance.corrections.subtitle")}
          actions={
            <Button variant="outline" size="sm" asChild>
              <Link to="/attendance">
                <ArrowLeft className="size-4 rtl:rotate-180" aria-hidden="true" />
                {t("attendance.corrections.back")}
              </Link>
            </Button>
          }
        />
        <DataTable
          columns={columns}
          data={q.data?.items ?? []}
          isLoading={q.isPending}
          emptyMessage={t("attendance.corrections.empty")}
        />
      </div>
    </ProtectedRoute>
  );
}
