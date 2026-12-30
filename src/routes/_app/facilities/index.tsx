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
import { facilityKeys } from "@/lib/query-keys";
import { listFacilitiesFn } from "@/server/functions/facilities";

export const Route = createFileRoute("/_app/facilities/")({
  head: () => ({ meta: [{ title: `Facilities · ${APP_NAME}` }] }),
  component: FacilitiesPage,
});

function FacilitiesPage() {
  useDocumentTitle("facilities.title");
  const { locale, t } = useI18n();
  const query = useQuery({
    queryKey: facilityKeys.list(),
    queryFn: () => listFacilitiesFn({ data: {} }),
  });

  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  return (
    <ProtectedRoute permission="facilities.view" screenCode="SCR-FAC-01">
      <div className="space-y-6">
        <PageHeader
          title={t("facilities.title")}
          description={t("facilities.subtitle")}
          actions={
            <PermissionGuard permission="facilities.create">
              <Button asChild size="sm">
                <Link to="/facilities/new">
                  <Plus className="size-4" aria-hidden="true" />
                  {t("facilities.new.action")}
                </Link>
              </Button>
            </PermissionGuard>
          }
        />
        <DataTable
          data={query.data ?? []}
          isLoading={query.isPending}
          emptyMessage={t("facilities.empty")}
          columns={[
            {
              accessorKey: "code",
              header: t("facilities.col.code"),
              cell: ({ row }) => (
                <span dir="ltr" className="inline-block font-mono text-xs">
                  {row.original.code}
                </span>
              ),
            },
            {
              accessorKey: "name",
              header: t("facilities.col.facility"),
              cell: ({ row }) => (
                <Link
                  to="/facilities/$facilityId"
                  params={{ facilityId: row.original.id }}
                  className="font-medium underline-offset-4 hover:underline"
                >
                  {row.original.name}
                </Link>
              ),
            },
            { accessorKey: "branchName", header: t("facilities.col.branch") },
            { accessorKey: "facilityTypeName", header: t("facilities.col.type") },
            {
              accessorKey: "capacity",
              header: t("facilities.col.capacity"),
              cell: ({ row }) => (
                <span dir="ltr" className="inline-block tabular-nums">
                  {formatLocaleNumber(row.original.capacity, locale)}
                </span>
              ),
            },
            {
              accessorKey: "status",
              header: t("facilities.col.status"),
              cell: ({ row }) => (
                <Badge variant={row.original.status === "active" ? "default" : "secondary"}>
                  {formatStatusLabel(row.original.status, locale, "facilities.status")}
                </Badge>
              ),
            },
          ]}
        />
      </div>
    </ProtectedRoute>
  );
}
