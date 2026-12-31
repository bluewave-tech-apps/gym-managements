import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { APP_NAME } from "@/config/app";
import { ProtectedRoute } from "@/components/auth/permission-guard";
import { DataTable } from "@/components/shared/data-table";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import { formatLocaleDateTime } from "@/lib/i18n-utils";
import { listAuditLogsFn, type AuditLogRow } from "@/server/functions/audit";

export const Route = createFileRoute("/_app/audit/permissions")({
  head: () => ({ meta: [{ title: `Permission Change History · ${APP_NAME}` }] }),
  component: () => (
    <ProtectedRoute permission="audit.view">
      <PermissionAuditPage />
    </ProtectedRoute>
  ),
});

function PermissionAuditPage() {
  useDocumentTitle("audit.permissions.title");
  const { locale, t } = useI18n();
  const query = useQuery({
    queryKey: ["audit", "permissions"],
    queryFn: () =>
      listAuditLogsFn({
        data: { page: 1, pageSize: 50, permissionOnly: true },
      }),
  });

  const columns = React.useMemo<ColumnDef<AuditLogRow>[]>(
    () => [
      {
        accessorKey: "createdAt",
        header: t("audit.permissions.colTimestamp"),
        cell: ({ row }) => formatLocaleDateTime(row.original.createdAt, locale),
      },
      { accessorKey: "actorName", header: t("audit.permissions.colActor") },
      {
        accessorKey: "action",
        header: t("audit.permissions.colAction"),
        cell: ({ row }) => (
          <span className="font-mono text-xs" dir="ltr">
            {row.original.action}
          </span>
        ),
      },
      { accessorKey: "entityType", header: t("audit.permissions.colTarget") },
    ],
    [locale, t],
  );

  if (query.isError) {
    return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("audit.permissions.title")}
        description={t("audit.permissions.subtitle")}
      />
      <DataTable
        columns={columns}
        data={query.data?.items ?? []}
        isLoading={query.isPending}
        emptyMessage={t("audit.permissions.empty")}
      />
    </div>
  );
}
