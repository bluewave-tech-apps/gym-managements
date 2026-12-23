import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { ArrowLeft } from "lucide-react";
import { APP_NAME } from "@/config/app";
import { ProtectedRoute } from "@/components/auth/permission-guard";
import { DataTable } from "@/components/shared/data-table";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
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

const columns: ColumnDef<CorrectionRow>[] = [
  {
    accessorKey: "createdAt",
    header: "Corrected At",
    cell: ({ row }) => new Date(row.original.createdAt).toLocaleString(),
  },
  {
    accessorKey: "memberName",
    header: "Member",
    cell: ({ row }) => `${row.original.memberName} (${row.original.memberNumber})`,
  },
  { accessorKey: "branchName", header: "Branch" },
  {
    id: "before",
    header: "Previous",
    cell: ({ row }) => (
      <div className="text-xs text-muted-foreground">
        <div>In: {new Date(row.original.previousCheckInAt).toLocaleString()}</div>
        <div>Out: {row.original.previousCheckOutAt ? new Date(row.original.previousCheckOutAt).toLocaleString() : "Open"}</div>
      </div>
    ),
  },
  {
    id: "after",
    header: "Updated",
    cell: ({ row }) => (
      <div className="text-xs font-medium">
        <div>In: {new Date(row.original.newCheckInAt).toLocaleString()}</div>
        <div>Out: {row.original.newCheckOutAt ? new Date(row.original.newCheckOutAt).toLocaleString() : "Open"}</div>
      </div>
    ),
  },
  { accessorKey: "reason", header: "Reason" },
  { accessorKey: "correctedByName", header: "By" },
];

function AttendanceCorrectionsPage() {
  const q = useQuery({
    queryKey: membershipKeys.attendance.corrections(),
    queryFn: () => listAttendanceCorrectionsFn({ data: { page: 1, pageSize: 50 } }),
  });

  return (
    <ProtectedRoute permission="attendance.correct" screenCode="SCR-ATT-02">
      <div className="space-y-6">
        <PageHeader
          title="Attendance Corrections"
          description="Immutable audit trail of all timestamp corrections applied to attendance records."
          actions={
            <Button variant="outline" size="sm" asChild>
              <Link to="/attendance">
                <ArrowLeft className="size-4 rtl:rotate-180" aria-hidden="true" />
                Back to Attendance
              </Link>
            </Button>
          }
        />
        <DataTable
          columns={columns}
          data={q.data?.items ?? []}
          isLoading={q.isPending}
          emptyMessage="No attendance corrections have been recorded yet."
        />
      </div>
    </ProtectedRoute>
  );
}
