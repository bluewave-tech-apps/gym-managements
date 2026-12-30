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
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import { formatLocaleNumber, formatStatusLabel } from "@/lib/i18n-utils";
import { trainerKeys } from "@/lib/query-keys";
import { listTrainersDetailedFn } from "@/server/functions/trainers-admin";

export const Route = createFileRoute("/_app/trainers/")({
  head: () => ({ meta: [{ title: `Trainers · ${APP_NAME}` }] }),
  component: TrainersPage,
});

function TrainersPage() {
  const { t, locale } = useI18n();
  useDocumentTitle("trainers.pageTitle");

  const query = useQuery({
    queryKey: trainerKeys.list(),
    queryFn: () => listTrainersDetailedFn({ data: {} }),
  });

  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  return (
    <ProtectedRoute permission="trainers.view" screenCode="SCR-TRN-01">
      <div className="space-y-6">
        <PageHeader
          title={t("trainers.title")}
          description={t("trainers.subtitle")}
          actions={
            <PermissionGuard permission="trainers.create">
              <Button asChild size="sm">
                <Link to="/trainers/new">
                  <Plus className="size-4" aria-hidden="true" />
                  {t("trainers.action.new")}
                </Link>
              </Button>
            </PermissionGuard>
          }
        />
        <DataTable
          data={query.data ?? []}
          isLoading={query.isPending}
          emptyMessage={t("trainers.empty")}
          columns={[
            {
              accessorKey: "name",
              header: t("trainers.table.trainer"),
              cell: ({ row }) => (
                <Link
                  to="/trainers/$trainerId"
                  params={{ trainerId: row.original.id }}
                  className="font-medium underline-offset-4 hover:underline"
                >
                  {row.original.name}
                </Link>
              ),
            },
            {
              accessorKey: "specialization",
              header: t("trainers.table.specialization"),
              cell: ({ row }) => row.original.specialization ?? "—",
            },
            {
              id: "branches",
              header: t("trainers.table.branches"),
              cell: ({ row }) =>
                row.original.branches.length > 0
                  ? row.original.branches.map((b) => b.branchName).join(", ")
                  : "—",
            },
            {
              id: "quals",
              header: t("trainers.table.qualifications"),
              cell: ({ row }) => (
                <span dir="ltr">
                  {formatLocaleNumber(row.original.qualifications.length, locale)}
                </span>
              ),
            },
            {
              accessorKey: "status",
              header: t("trainers.table.status"),
              cell: ({ row }) => (
                <Badge variant={row.original.status === "active" ? "default" : "secondary"}>
                  {formatStatusLabel(row.original.status, locale, "trainers.status")}
                </Badge>
              ),
            },
          ]}
        />
      </div>
    </ProtectedRoute>
  );
}
