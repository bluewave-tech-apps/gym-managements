import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { APP_NAME } from "@/config/app";
import { DataTable } from "@/components/shared/data-table";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import { formatLocaleDateTime, formatLocaleNumber } from "@/lib/i18n-utils";
import { listAuditLogsFn, type AuditLogRow } from "@/server/functions/audit";

export const Route = createFileRoute("/_app/audit/")({
  head: () => ({ meta: [{ title: `Audit Log Explorer · ${APP_NAME}` }] }),
  component: AuditLogsPage,
});

function AuditLogsPage() {
  useDocumentTitle("audit.logs.title");
  const { locale, t } = useI18n();
  const query = useQuery({
    queryKey: ["audit", "list"],
    queryFn: () =>
      listAuditLogsFn({
        data: { page: 1, pageSize: 50, permissionOnly: false },
      }),
  });

  const columns = React.useMemo<ColumnDef<AuditLogRow>[]>(
    () => [
      {
        accessorKey: "createdAt",
        header: t("audit.logs.colTimestamp"),
        cell: ({ row }) => formatLocaleDateTime(row.original.createdAt, locale),
      },
      { accessorKey: "actorName", header: t("audit.logs.colActor") },
      {
        accessorKey: "action",
        header: t("audit.logs.colAction"),
        cell: ({ row }) => (
          <span className="font-mono text-xs" dir="ltr">
            {row.original.action}
          </span>
        ),
      },
      { accessorKey: "entityType", header: t("audit.logs.colEntity") },
      {
        accessorKey: "changeCount",
        header: t("audit.logs.colDiffs"),
        cell: ({ row }) => formatLocaleNumber(row.original.changeCount, locale),
      },
      {
        accessorKey: "source",
        header: t("audit.logs.colSource"),
        cell: ({ row }) => <Badge variant="outline">{row.original.source}</Badge>,
      },
    ],
    [locale, t],
  );

  if (query.isError) {
    return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("audit.logs.title")}
        description={t("audit.logs.subtitle")}
      />
      <DataTable
        columns={columns}
        data={query.data?.items ?? []}
        isLoading={query.isPending}
        emptyMessage={t("audit.logs.empty")}
      />
    </div>
  );
}
