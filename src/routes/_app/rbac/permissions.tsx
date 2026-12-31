import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { APP_NAME } from "@/config/app";
import { ProtectedRoute } from "@/components/auth/permission-guard";
import { DataTable } from "@/components/shared/data-table";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import { listPermissionsFn } from "@/server/functions/rbac";

export const Route = createFileRoute("/_app/rbac/permissions")({
  head: () => ({ meta: [{ title: `Permission Catalog · ${APP_NAME}` }] }),
  component: () => (
    <ProtectedRoute permission="permissions.view">
      <PermissionsPage />
    </ProtectedRoute>
  ),
});

interface PermRow {
  id: string;
  code: string;
  moduleName: string;
  action: string;
  description: string | null;
  isSensitive: boolean;
}

function PermissionsPage() {
  useDocumentTitle("rbac.permissions.title");
  const { t } = useI18n();
  const query = useQuery({
    queryKey: ["rbac", "permissions"],
    queryFn: () => listPermissionsFn(),
  });

  const columns = React.useMemo<ColumnDef<PermRow>[]>(
    () => [
      { accessorKey: "moduleName", header: t("rbac.permissions.colModule") },
      {
        accessorKey: "code",
        header: t("rbac.permissions.colCode"),
        cell: ({ row }) => (
          <span className="font-mono text-xs" dir="ltr">
            {row.original.code}
          </span>
        ),
      },
      {
        accessorKey: "description",
        header: t("rbac.permissions.colDescription"),
        cell: ({ row }) => row.original.description ?? "—",
      },
      {
        accessorKey: "isSensitive",
        header: t("rbac.permissions.colSensitivity"),
        cell: ({ row }) => (
          <Badge variant={row.original.isSensitive ? "destructive" : "outline"}>
            {row.original.isSensitive
              ? t("rbac.permissions.sensitive")
              : t("rbac.permissions.standard")}
          </Badge>
        ),
      },
    ],
    [t],
  );

  if (query.isError) {
    return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("rbac.permissions.title")}
        description={t("rbac.permissions.subtitle")}
      />
      <DataTable
        columns={columns}
        data={query.data ?? []}
        isLoading={query.isPending}
        emptyMessage={t("rbac.permissions.empty")}
      />
    </div>
  );
}
