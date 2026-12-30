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
import { formatLocaleDateTime, formatStatusLabel } from "@/lib/i18n-utils";
import {
  listSecurityEventsFn,
  type SecurityEventRow,
} from "@/server/functions/audit";

export const Route = createFileRoute("/_app/security/events")({
  head: () => ({ meta: [{ title: `Security Events · ${APP_NAME}` }] }),
  component: SecurityEventsPage,
});

function SecurityEventsPage() {
  useDocumentTitle("security.events.title");
  const { locale, t } = useI18n();
  const query = useQuery({
    queryKey: ["security", "events"],
    queryFn: () =>
      listSecurityEventsFn({
        data: { page: 1, pageSize: 50, suspiciousOnly: false },
      }),
  });

  const columns = React.useMemo<ColumnDef<SecurityEventRow>[]>(
    () => [
      {
        accessorKey: "createdAt",
        header: t("security.events.colTimestamp"),
        cell: ({ row }) => formatLocaleDateTime(row.original.createdAt, locale),
      },
      {
        accessorKey: "eventType",
        header: t("security.events.colEvent"),
        cell: ({ row }) => (
          <span className="font-mono text-xs" dir="ltr">
            {row.original.eventType}
          </span>
        ),
      },
      {
        accessorKey: "severity",
        header: t("security.events.colSeverity"),
        cell: ({ row }) => (
          <Badge
            variant={
              row.original.severity === "critical" ||
              row.original.severity === "high"
                ? "destructive"
                : "secondary"
            }
          >
            {formatStatusLabel(
              row.original.severity,
              locale,
              "security.severity",
            )}
          </Badge>
        ),
      },
      { accessorKey: "actorName", header: t("security.events.colActor") },
      {
        accessorKey: "targetName",
        header: t("security.events.colTarget"),
        cell: ({ row }) => row.original.targetName ?? "—",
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
        title={t("security.events.title")}
        description={t("security.events.subtitle")}
      />
      <DataTable
        columns={columns}
        data={query.data?.items ?? []}
        isLoading={query.isPending}
        emptyMessage={t("security.events.empty")}
      />
    </div>
  );
}
