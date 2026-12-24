import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { APP_NAME } from "@/config/app";
import { ProtectedRoute } from "@/components/auth/permission-guard";
import { DataTable } from "@/components/shared/data-table";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { listWorkoutsFn } from "@/server/functions/training-workouts";

export const Route = createFileRoute("/_app/workouts/reviews")({
  head: () => ({ meta: [{ title: `Trainer Reviews · ${APP_NAME}` }] }),
  component: TrainerReviewsQueuePage,
});

function TrainerReviewsQueuePage() {
  const q = useQuery({
    queryKey: ["workouts", "reviews_queue"],
    queryFn: () => listWorkoutsFn({ data: { status: "completed", reviewStatus: "pending" } }),
  });

  return (
    <ProtectedRoute permission="training_programs.workouts.review" screenCode="SCR-WRK-03">
      <div className="space-y-6">
        <PageHeader
          title="Trainer Review Queue"
          description="Completed workouts awaiting trainer feedback."
          actions={
            <Button asChild variant="outline" size="sm">
              <Link to="/workouts">
                <ArrowLeft className="size-4 rtl:rotate-180" /> All Workouts
              </Link>
            </Button>
          }
        />
        <DataTable
          data={q.data?.items ?? []}
          isLoading={q.isPending}
          emptyMessage="All completed workouts have been reviewed."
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
              accessorKey: "reviewStatus",
              header: "Review Status",
              cell: ({ row }) => (
                <Badge variant="secondary" className="capitalize">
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
