import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ClipboardCheck } from "lucide-react";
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
import { listWorkoutsFn } from "@/server/functions/training-workouts";

export const Route = createFileRoute("/_app/workouts/")({
  head: () => ({ meta: [{ title: `Workouts · ${APP_NAME}` }] }),
  component: WorkoutsListPage,
});

function WorkoutsListPage() {
  const [status, setStatus] = useState<
    "all" | "scheduled" | "in_progress" | "completed" | "skipped" | "cancelled"
  >("all");
  const q = useQuery({
    queryKey: ["workouts", "list", status],
    queryFn: () => listWorkoutsFn({ data: { status } }),
  });

  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;

  return (
    <ProtectedRoute permission="training_programs.workouts.view" screenCode="SCR-WRK-01">
      <div className="space-y-6">
        <PageHeader
          title="Workouts"
          description="Member workout execution logs and trainer review status."
          actions={
            <PermissionGuard permission="training_programs.workouts.review">
              <Button asChild size="sm" variant="outline">
                <Link to="/workouts/reviews">
                  <ClipboardCheck className="size-4" /> Review Queue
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
              <SelectItem value="in_progress">In Progress</SelectItem>
              <SelectItem value="completed">Completed</SelectItem>
              <SelectItem value="skipped">Skipped</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <DataTable
          data={q.data?.items ?? []}
          isLoading={q.isPending}
          emptyMessage="No logged workout sessions yet."
          columns={[
            {
              accessorKey: "sessionName",
              header: "Session",
              cell: ({ row }) => (
                <Link
                  to="/workouts/$workoutId"
                  params={{ workoutId: row.original.id }}
                  className="font-medium hover:underline"
                >
                  {row.original.sessionName}
                </Link>
              ),
            },
            { accessorKey: "memberName", header: "Member" },
            { accessorKey: "programName", header: "Program" },
            { accessorKey: "scheduledDate", header: "Date" },
            {
              accessorKey: "status",
              header: "Status",
              cell: ({ row }) => (
                <Badge
                  variant={row.original.status === "completed" ? "default" : "outline"}
                  className="capitalize"
                >
                  {row.original.status.replace("_", " ")}
                </Badge>
              ),
            },
            {
              accessorKey: "reviewStatus",
              header: "Trainer Review",
              cell: ({ row }) => (
                <Badge
                  variant={
                    row.original.reviewStatus === "needs_attention" ? "destructive" : "secondary"
                  }
                  className="capitalize"
                >
                  {row.original.reviewStatus.replace("_", " ")}
                </Badge>
              ),
            },
          ]}
        />
      </div>
    </ProtectedRoute>
  );
}
