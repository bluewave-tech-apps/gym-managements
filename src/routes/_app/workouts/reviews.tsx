import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { APP_NAME } from "@/config/app";
import { ProtectedRoute } from "@/components/auth/permission-guard";
import { DataTable } from "@/components/shared/data-table";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import { formatLocaleDate, formatStatusLabel } from "@/lib/i18n-utils";
import { listWorkoutsFn } from "@/server/functions/training-workouts";

export const Route = createFileRoute("/_app/workouts/reviews")({
  head: () => ({ meta: [{ title: `Trainer Reviews · ${APP_NAME}` }] }),
  component: TrainerReviewsQueuePage,
});

function TrainerReviewsQueuePage() {
  const { t, locale } = useI18n();
  useDocumentTitle("workouts.reviews.pageTitle");

  const q = useQuery({
    queryKey: ["workouts", "reviews_queue"],
    queryFn: () => listWorkoutsFn({ data: { status: "completed", reviewStatus: "pending" } }),
  });

  return (
    <ProtectedRoute permission="training_programs.workouts.review" screenCode="SCR-WRK-03">
      <div className="space-y-6">
        <PageHeader
          title={t("workouts.reviews.title")}
          description={t("workouts.reviews.subtitle")}
          actions={
            <Button asChild variant="outline" size="sm">
              <Link to="/workouts">
                <ArrowLeft className="size-4 rtl:rotate-180" /> {t("workouts.action.allWorkouts")}
              </Link>
            </Button>
          }
        />
        <DataTable
          data={q.data?.items ?? []}
          isLoading={q.isPending}
          emptyMessage={t("workouts.reviews.empty")}
          columns={[
            {
              accessorKey: "sessionName",
              header: t("workouts.table.session"),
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
            { accessorKey: "memberName", header: t("workouts.table.member") },
            { accessorKey: "programName", header: t("workouts.table.program") },
            {
              accessorKey: "scheduledDate",
              header: t("workouts.table.date"),
              cell: ({ row }) => (
                <span dir="ltr">{formatLocaleDate(row.original.scheduledDate, locale)}</span>
              ),
            },
            {
              accessorKey: "reviewStatus",
              header: t("workouts.table.reviewStatus"),
              cell: ({ row }) => (
                <Badge variant="secondary">
                  {formatStatusLabel(row.original.reviewStatus, locale, "workouts.reviewStatus")}
                </Badge>
              ),
            },
          ]}
        />
      </div>
    </ProtectedRoute>
  );
}
