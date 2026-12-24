import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Plus } from "lucide-react";
import { APP_NAME } from "@/config/app";
import { PermissionGuard, ProtectedRoute } from "@/components/auth/permission-guard";
import { DataTable } from "@/components/shared/data-table";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { assignmentKeys } from "@/lib/query-keys";
import { listProgramAssignmentsFn } from "@/server/functions/training-assignments";

export const Route = createFileRoute("/_app/program-assignments/")({
  head: () => ({ meta: [{ title: `Program Assignments · ${APP_NAME}` }] }),
  component: ProgramAssignmentsListPage,
});

function ProgramAssignmentsListPage() {
  const [status, setStatus] = useState<
    "all" | "scheduled" | "active" | "paused" | "completed" | "cancelled"
  >("all");

  const q = useQuery({
    queryKey: assignmentKeys.list({ status }),
    queryFn: () => listProgramAssignmentsFn({ data: { status } }),
  });

  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;

  return (
    <ProtectedRoute permission="training_programs.assignments.view" screenCode="SCR-ASN-01">
      <div className="space-y-6">
        <PageHeader
          title="Program Assignments"
          description="Independent member training program snapshots, active plans, and assigned trainers."
          actions={
            <PermissionGuard permission="training_programs.assignments.create">
              <Button asChild size="sm">
                <Link to="/program-assignments/new">
                  <Plus className="size-4" /> Assign Program
                </Link>
              </Button>
            </PermissionGuard>
          }
        />

        <div className="flex justify-end">
          <Select value={status} onValueChange={(v) => setStatus(v as typeof status)}>
            <SelectTrigger className="w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All statuses</SelectItem>
              <SelectItem value="active">Active</SelectItem>
              <SelectItem value="scheduled">Scheduled</SelectItem>
              <SelectItem value="paused">Paused</SelectItem>
              <SelectItem value="completed">Completed</SelectItem>
              <SelectItem value="cancelled">Cancelled</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <DataTable
          data={q.data?.items ?? []}
          isLoading={q.isPending}
          emptyMessage="No member training programs assigned yet."
          columns={[
            {
              accessorKey: "assignmentNumber",
              header: "Assignment #",
              cell: ({ row }) => (
                <Link
                  to="/program-assignments/$assignmentId"
                  params={{ assignmentId: row.original.id }}
                  className="font-medium hover:underline"
                >
                  {row.original.assignmentNumber}
                </Link>
              ),
            },
            { accessorKey: "memberName", header: "Member" },
            {
              accessorKey: "programName",
              header: "Program",
              cell: ({ row }) => (
                <div>
                  <div>{row.original.programName}</div>
                  <div className="text-muted-foreground text-xs">
                    Source V{row.original.sourceVersionNumber}
                    {row.original.isCustomized ? " · Customized" : ""}
                  </div>
                </div>
              ),
            },
            { accessorKey: "branchName", header: "Branch" },
            { accessorKey: "primaryTrainerName", header: "Primary Trainer" },
            {
              id: "dates",
              header: "Dates",
              cell: ({ row }) => (
                <span className="text-xs">
                  {row.original.startDate} → {row.original.plannedEndDate}
                </span>
              ),
            },
            {
              accessorKey: "status",
              header: "Status",
              cell: ({ row }) => (
                <Badge
                  variant={row.original.status === "active" ? "default" : "outline"}
                  className="capitalize"
                >
                  {row.original.status}
                </Badge>
              ),
            },
          ]}
        />
      </div>
    </ProtectedRoute>
  );
}
