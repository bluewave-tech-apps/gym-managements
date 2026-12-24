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
import { assessmentKeys } from "@/lib/query-keys";
import { listAssessmentsFn } from "@/server/functions/training-assessments";

export const Route = createFileRoute("/_app/assessments/")({
  head: () => ({ meta: [{ title: `Member Assessments · ${APP_NAME}` }] }),
  component: AssessmentsListPage,
});

function AssessmentsListPage() {
  const [status, setStatus] = useState<"all" | "draft" | "submitted" | "approved" | "rejected">(
    "all",
  );
  const q = useQuery({
    queryKey: assessmentKeys.list({ status }),
    queryFn: () => listAssessmentsFn({ data: { status } }),
  });

  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;

  return (
    <ProtectedRoute permission="training_programs.assessments.view" screenCode="SCR-ASM-01">
      <div className="space-y-6">
        <PageHeader
          title="Member Assessments"
          description="Mandatory pre-assignment fitness assessments and approval workflow."
          actions={
            <PermissionGuard permission="training_programs.assessments.create">
              <Button asChild size="sm">
                <Link to="/assessments/new">
                  <Plus className="size-4" /> New Assessment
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
              <SelectItem value="draft">Draft</SelectItem>
              <SelectItem value="submitted">Submitted</SelectItem>
              <SelectItem value="approved">Approved</SelectItem>
              <SelectItem value="rejected">Rejected</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <DataTable
          data={q.data?.items ?? []}
          isLoading={q.isPending}
          emptyMessage="No member assessments recorded yet."
          columns={[
            {
              accessorKey: "assessmentNumber",
              header: "Assessment #",
              cell: ({ row }) => (
                <Link
                  to="/assessments/$assessmentId"
                  params={{ assessmentId: row.original.id }}
                  className="font-medium hover:underline"
                >
                  {row.original.assessmentNumber}
                </Link>
              ),
            },
            { accessorKey: "memberName", header: "Member" },
            { accessorKey: "branchName", header: "Branch" },
            {
              accessorKey: "fitnessLevel",
              header: "Level",
              cell: ({ row }) => <span className="capitalize">{row.original.fitnessLevel.replace("_", " ")}</span>,
            },
            {
              accessorKey: "primaryGoal",
              header: "Primary Goal",
              cell: ({ row }) => row.original.primaryGoal ?? "—",
            },
            { accessorKey: "assessmentDate", header: "Date" },
            {
              accessorKey: "status",
              header: "Status",
              cell: ({ row }) => (
                <div className="flex items-center gap-1.5">
                  <Badge
                    variant={row.original.status === "approved" ? "default" : "outline"}
                    className="capitalize"
                  >
                    {row.original.status}
                  </Badge>
                  {row.original.isExpired ? (
                    <Badge variant="destructive" className="text-[10px]">
                      Expired
                    </Badge>
                  ) : null}
                </div>
              ),
            },
          ]}
        />
      </div>
    </ProtectedRoute>
  );
}
