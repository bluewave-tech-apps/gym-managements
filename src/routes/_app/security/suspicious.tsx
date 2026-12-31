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
import { formatLocaleDateTime, formatStatusLabel } from "@/lib/i18n-utils";
import {
  listSecurityEventsFn,
  type SecurityEventRow,
} from "@/server/functions/audit";

export const Route = createFileRoute("/_app/security/suspicious")({
  head: () => ({ meta: [{ title: `Suspicious Activity · ${APP_NAME}` }] }),
  component: () => (
    <ProtectedRoute permission="security.view">
      <SuspiciousActivityPage />
    </ProtectedRoute>
  ),
});

function SuspiciousActivityPage() {
  useDocumentTitle("security.suspicious.title");
  const { locale, t } = useI18n();
  const query = useQuery({
    queryKey: ["security", "suspicious"],
    queryFn: () =>
      listSecurityEventsFn({
        data: { page: 1, pageSize: 50, suspiciousOnly: true },
      }),
  });

  const columns = React.useMemo<ColumnDef<SecurityEventRow>[]>(
    () => [
      {
        accessorKey: "createdAt",
        header: t("security.suspicious.colTimestamp"),
        cell: ({ row }) => formatLocaleDateTime(row.original.createdAt, locale),
      },
      {
        accessorKey: "eventType",
        header: t("security.suspicious.colEvent"),
        cell: ({ row }) => (
          <span className="font-mono text-xs" dir="ltr">
            {row.original.eventType}
          </span>
        ),
      },
      {
        accessorKey: "severity",
        header: t("security.suspicious.colSeverity"),
        cell: ({ row }) => (
          <Badge variant="destructive">
            {formatStatusLabel(
              row.original.severity,
              locale,
              "security.severity",
            )}
          </Badge>
        ),
      },
      { accessorKey: "actorName", header: t("security.suspicious.colActor") },
    ],
    [locale, t],
  );

  if (query.isError) {
    return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("security.suspicious.title")}
        description={t("security.suspicious.subtitle")}
      />
      <DataTable
        columns={columns}
        data={query.data?.items ?? []}
        isLoading={query.isPending}
        emptyMessage={t("security.suspicious.empty")}
      />
    </div>
  );
}
