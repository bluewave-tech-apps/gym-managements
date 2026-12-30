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
import { programKeys } from "@/lib/query-keys";
import { listTrainingProgramsFn } from "@/server/functions/training-programs";

export const Route = createFileRoute("/_app/training-programs/")({
  head: () => ({ meta: [{ title: `Training Programs · ${APP_NAME}` }] }),
  component: ProgramsPage,
});

function ProgramsPage() {
  const { t, locale } = useI18n();
  useDocumentTitle("training.list.title");

  const q = useQuery({ queryKey: programKeys.list(), queryFn: () => listTrainingProgramsFn({ data: {} }) });
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;

  return (
    <ProtectedRoute permission="training_programs.view" screenCode="SCR-PRG-01">
      <div className="space-y-6">
        <PageHeader
          title={t("training.list.title")}
          description={t("training.list.description")}
          actions={
            <PermissionGuard permission="training_programs.create">
              <Button asChild size="sm">
                <Link to="/training-programs/new">
                  <Plus className="size-4" aria-hidden="true" />
                  {t("training.list.newProgram")}
                </Link>
              </Button>
            </PermissionGuard>
          }
        />
        <DataTable
          data={q.data ?? []}
          isLoading={q.isPending}
          emptyMessage={t("training.list.empty")}
          columns={[
            {
              accessorKey: "code",
              header: t("training.list.col.code"),
              cell: ({ row }) => (
                <span dir="ltr" className="font-mono text-xs">
                  {row.original.code}
                </span>
              ),
            },
            {
              accessorKey: "name",
              header: t("training.list.col.program"),
              cell: ({ row }) => (
                <Link to="/training-programs/$programId" params={{ programId: row.original.id }} className="font-medium hover:underline">
                  {row.original.name}
                </Link>
              ),
            },
            { accessorKey: "categoryName", header: t("training.list.col.category") },
            { accessorKey: "levelName", header: t("training.list.col.level"), cell: ({ row }) => row.original.levelName ?? "—" },
            {
              accessorKey: "classCount",
              header: t("training.list.col.classes"),
              cell: ({ row }) => formatLocaleNumber(row.original.classCount, locale),
            },
            {
              accessorKey: "status",
              header: t("training.list.col.status"),
              cell: ({ row }) => (
                <Badge variant="outline">
                  {formatStatusLabel(row.original.status, locale, "training.status")}
                </Badge>
              ),
            },
          ]}
        />
      </div>
    </ProtectedRoute>
  );
}
