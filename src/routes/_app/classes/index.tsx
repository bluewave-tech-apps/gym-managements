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
import { classKeys } from "@/lib/query-keys";
import { listClassesFn } from "@/server/functions/classes";

export const Route = createFileRoute("/_app/classes/")({
  head: () => ({ meta: [{ title: `Classes · ${APP_NAME}` }] }),
  component: ClassesPage,
});

function ClassesPage() {
  useDocumentTitle("classes.title");
  const { locale, t } = useI18n();
  const q = useQuery({ queryKey: classKeys.list(), queryFn: () => listClassesFn({ data: {} }) });
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;

  return (
    <ProtectedRoute permission="classes.view" screenCode="SCR-CLS-01">
      <div className="space-y-6">
        <PageHeader
          title={t("classes.title")}
          description={t("classes.subtitle")}
          actions={
            <PermissionGuard permission="classes.create">
              <Button asChild size="sm">
                <Link to="/classes/new">
                  <Plus className="size-4" aria-hidden="true" />
                  {t("classes.new.action")}
                </Link>
              </Button>
            </PermissionGuard>
          }
        />
        <DataTable
          data={q.data ?? []}
          isLoading={q.isPending}
          emptyMessage={t("classes.empty")}
          columns={[
            {
              accessorKey: "code",
              header: t("classes.col.code"),
              cell: ({ row }) => (
                <span dir="ltr" className="inline-block font-mono text-xs">
                  {row.original.code}
                </span>
              ),
            },
            {
              accessorKey: "name",
              header: t("classes.col.class"),
              cell: ({ row }) => (
                <Link to="/classes/$classId" params={{ classId: row.original.id }} className="font-medium hover:underline">
                  {row.original.name}
                </Link>
              ),
            },
            { accessorKey: "programName", header: t("classes.col.program") },
            { accessorKey: "categoryName", header: t("classes.col.category") },
            {
              accessorKey: "durationMinutes",
              header: t("classes.col.duration"),
              cell: ({ row }) => (
                <span dir="ltr" className="inline-block tabular-nums">
                  {formatLocaleNumber(row.original.durationMinutes, locale)}
                </span>
              ),
            },
            {
              accessorKey: "maxCapacity",
              header: t("classes.col.maxCap"),
              cell: ({ row }) => (
                <span dir="ltr" className="inline-block tabular-nums">
                  {formatLocaleNumber(row.original.maxCapacity, locale)}
                </span>
              ),
            },
            {
              accessorKey: "requiresFacility",
              header: t("classes.col.roomReq"),
              cell: ({ row }) => (row.original.requiresFacility ? t("common.yes") : t("common.no")),
            },
            {
              accessorKey: "status",
              header: t("classes.col.status"),
              cell: ({ row }) => (
                <Badge variant="outline">
                  {formatStatusLabel(row.original.status, locale, "classes.status")}
                </Badge>
              ),
            },
          ]}
        />
      </div>
    </ProtectedRoute>
  );
}
