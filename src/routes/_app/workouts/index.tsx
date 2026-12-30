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
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import { formatLocaleDate, formatStatusLabel } from "@/lib/i18n-utils";
import { listWorkoutsFn } from "@/server/functions/training-workouts";

export const Route = createFileRoute("/_app/workouts/")({
  head: () => ({ meta: [{ title: `Workouts · ${APP_NAME}` }] }),
  component: WorkoutsListPage,
});

function WorkoutsListPage() {
  const { t, locale } = useI18n();
  useDocumentTitle("workouts.pageTitle");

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
          title={t("workouts.title")}
          description={t("workouts.subtitle")}
          actions={
            <PermissionGuard permission="training_programs.workouts.review">
              <Button asChild size="sm" variant="outline">
                <Link to="/workouts/reviews">
                  <ClipboardCheck className="size-4" /> {t("workouts.action.reviewQueue")}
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
              <SelectItem value="all">{t("workouts.status.all")}</SelectItem>
              <SelectItem value="in_progress">{t("workouts.status.in_progress")}</SelectItem>
              <SelectItem value="completed">{t("workouts.status.completed")}</SelectItem>
              <SelectItem value="skipped">{t("workouts.status.skipped")}</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <DataTable
          data={q.data?.items ?? []}
          isLoading={q.isPending}
          emptyMessage={t("workouts.empty")}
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
              accessorKey: "status",
              header: t("workouts.table.status"),
              cell: ({ row }) => (
                <Badge variant={row.original.status === "completed" ? "default" : "outline"}>
                  {formatStatusLabel(row.original.status, locale, "workouts.status")}
                </Badge>
              ),
            },
            {
              accessorKey: "reviewStatus",
              header: t("workouts.table.trainerReview"),
              cell: ({ row }) => (
                <Badge
                  variant={
                    row.original.reviewStatus === "needs_attention" ? "destructive" : "secondary"
                  }
                >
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
