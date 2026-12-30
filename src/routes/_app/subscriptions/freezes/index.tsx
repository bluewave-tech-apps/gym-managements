import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { ArrowLeft } from "lucide-react";
import { APP_NAME } from "@/config/app";
import { ProtectedRoute } from "@/components/auth/permission-guard";
import { DataTable } from "@/components/shared/data-table";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { freezeRequestsQueryOptions } from "@/features/subscriptions/queries";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import { formatStatusLabel } from "@/lib/i18n/index";
import { formatLocaleDate, formatLocaleNumber } from "@/lib/i18n-utils";

export const Route = createFileRoute("/_app/subscriptions/freezes/")({
  head: () => ({ meta: [{ title: `Freeze Requests · ${APP_NAME}` }] }),
  component: FreezeRequestsPage,
});

interface FreezeRow {
  id: string;
  subscriptionId: string;
  subscriptionNumber: string;
  memberName: string;
  branchName: string;
  startDate: string;
  endDate: string;
  plannedDays: number;
  status: string;
}

function FreezeRequestsPage() {
  const { t, locale, dir } = useI18n();
  useDocumentTitle("subscriptions.freezes.title");
  const [status, setStatus] = React.useState("all");
  const query = useQuery(
    freezeRequestsQueryOptions({
      status: status === "all" ? undefined : (status as "pending"),
      page: 1,
      pageSize: 50,
    }),
  );

  const columns = React.useMemo<ColumnDef<FreezeRow>[]>(() => {
    const arrow = dir === "rtl" ? "←" : "→";
    return [
      {
        accessorKey: "subscriptionNumber",
        header: t("subscriptions.col.subscription"),
        cell: ({ row }) => (
          <Link
            to="/subscriptions/freezes/$freezeId"
            params={{ freezeId: row.original.id }}
            dir="ltr"
            className="inline-block font-mono text-xs font-medium text-primary hover:underline"
          >
            {row.original.subscriptionNumber}
          </Link>
        ),
      },
      { accessorKey: "memberName", header: t("subscriptions.col.member") },
      { accessorKey: "branchName", header: t("subscriptions.col.branch") },
      {
        id: "window",
        header: t("subscriptions.col.dates"),
        cell: ({ row }) => (
          <span className="whitespace-nowrap">
            {formatLocaleDate(row.original.startDate, locale)} {arrow}{" "}
            {formatLocaleDate(row.original.endDate, locale)}
          </span>
        ),
      },
      {
        accessorKey: "plannedDays",
        header: t("subscriptions.col.days"),
        cell: ({ row }) => formatLocaleNumber(row.original.plannedDays, locale),
      },
      {
        accessorKey: "status",
        header: t("subscriptions.col.status"),
        cell: ({ row }) => (
          <Badge variant="outline">
            {formatStatusLabel(row.original.status, locale, "subscriptions.status")}
          </Badge>
        ),
      },
    ];
  }, [t, locale, dir]);

  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  return (
    <ProtectedRoute permission="freezes.view" screenCode="SCR-FRZ-01">
      <div className="space-y-6">
        <PageHeader
          title={t("subscriptions.freezes.title")}
          description={t("subscriptions.freezes.subtitle")}
          actions={
            <Button asChild variant="outline" size="sm">
              <Link to="/subscriptions"><ArrowLeft className="size-4 rtl:rotate-180" aria-hidden="true" />{t("subscriptions.title")}</Link>
            </Button>
          }
        />
        <div className="flex items-center gap-3">
          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger className="w-48"><SelectValue placeholder={t("subscriptions.status.all")} /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("subscriptions.status.all")}</SelectItem>
              <SelectItem value="pending">{t("subscriptions.status.pending")}</SelectItem>
              <SelectItem value="approved">{t("subscriptions.status.approved")}</SelectItem>
              <SelectItem value="active">{t("subscriptions.status.active")}</SelectItem>
              <SelectItem value="completed">{t("subscriptions.status.completed")}</SelectItem>
              <SelectItem value="rejected">{t("subscriptions.status.rejected")}</SelectItem>
              <SelectItem value="cancelled">{t("subscriptions.status.cancelled")}</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <DataTable columns={columns} data={query.data?.items ?? []} isLoading={query.isPending} emptyMessage={t("subscriptions.freezes.empty")} />
      </div>
    </ProtectedRoute>
  );
}
