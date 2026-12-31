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
import { formatLocaleDateTime, formatStatusLabel } from "@/lib/i18n-utils";
import { listSecurityEventsFn, type SecurityEventRow } from "@/server/functions/audit";

export const Route = createFileRoute("/_app/security/events")({
  head: () => ({ meta: [{ title: `Security Events · ${APP_NAME}` }] }),
  component: () => (
    <ProtectedRoute permission="security.view">
      <SecurityEventsPage />
    </ProtectedRoute>
  ),
});

function SecurityEventsPage() {
  useDocumentTitle("security.events.title");
  const { locale, t } = useI18n();
  const [severity, setSeverity] = React.useState("all");
  const [page, setPage] = React.useState(1);

  const query = useQuery({
    queryKey: ["security", "events", page, severity],
    queryFn: () =>
      listSecurityEventsFn({
        data: {
          page,
          pageSize: 25,
          suspiciousOnly: false,
          ...(severity !== "all" ? { severity } : {}),
        },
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
              row.original.severity === "critical" || row.original.severity === "high"
                ? "destructive"
                : "secondary"
            }
          >
            {formatStatusLabel(row.original.severity, locale, "security.severity")}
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

  const pagination = query.data?.pagination;

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("security.events.title")}
        description={t("security.events.subtitle")}
      />
      <div className="flex flex-wrap gap-3">
        <Select
          value={severity}
          onValueChange={(v) => {
            setSeverity(v);
            setPage(1);
          }}
        >
          <SelectTrigger className="w-48">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{locale === "ar" ? "جميع المستويات" : "All severities"}</SelectItem>
            <SelectItem value="info">{formatStatusLabel("info", locale, "security.severity")}</SelectItem>
            <SelectItem value="low">{formatStatusLabel("low", locale, "security.severity")}</SelectItem>
            <SelectItem value="medium">{formatStatusLabel("medium", locale, "security.severity")}</SelectItem>
            <SelectItem value="high">{formatStatusLabel("high", locale, "security.severity")}</SelectItem>
            <SelectItem value="critical">{formatStatusLabel("critical", locale, "security.severity")}</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <DataTable
        columns={columns}
        data={query.data?.items ?? []}
        isLoading={query.isPending}
        emptyMessage={t("security.events.empty")}
      />
      {pagination && pagination.totalPages > 1 ? (
        <div className="flex items-center justify-between text-sm text-muted-foreground">
          <span>
            {locale === "ar"
              ? `صفحة ${pagination.page} من ${pagination.totalPages}`
              : `Page ${pagination.page} of ${pagination.totalPages}`}
          </span>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={!pagination.hasPreviousPage}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              {locale === "ar" ? "السابق" : "Previous"}
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={!pagination.hasNextPage}
              onClick={() => setPage((p) => p + 1)}
            >
              {locale === "ar" ? "التالي" : "Next"}
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
