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
import { cancellationRequestsQueryOptions } from "@/features/subscriptions/queries";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import { formatStatusLabel } from "@/lib/i18n/index";
import { formatLocaleCurrency } from "@/lib/i18n-utils";

export const Route = createFileRoute("/_app/subscriptions/cancellations/")({
  head: () => ({ meta: [{ title: `Cancellation Requests · ${APP_NAME}` }] }),
  component: CancellationRequestsPage,
});

interface CancellationRow {
  id: string;
  subscriptionNumber: string;
  memberName: string;
  branchName: string;
  cancellationType: string;
  status: string;
  refundRequired: boolean;
  refundAmount: string | null;
  currencyCode: string;
}

function CancellationRequestsPage() {
  const { t, locale } = useI18n();
  useDocumentTitle("subscriptions.cancellations.title");
  const [status, setStatus] = React.useState("all");
  const query = useQuery(
    cancellationRequestsQueryOptions({
      status: status === "all" ? undefined : (status as "requested"),
      page: 1,
      pageSize: 50,
    }),
  );

  const columns = React.useMemo<ColumnDef<CancellationRow>[]>(() => [
    {
      accessorKey: "subscriptionNumber",
      header: t("subscriptions.col.subscription"),
      cell: ({ row }) => (
        <Link
          to="/subscriptions/cancellations/$requestId"
          params={{ requestId: row.original.id }}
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
      accessorKey: "cancellationType",
      header: t("subscriptions.col.type"),
      cell: ({ row }) => (
        <Badge variant="secondary">
          {formatStatusLabel(row.original.cancellationType, locale, "subscriptions.type")}
        </Badge>
      ),
    },
    {
      id: "refund",
      header: t("subscriptions.col.refund"),
      cell: ({ row }) =>
        row.original.refundRequired
          ? formatLocaleCurrency(row.original.refundAmount ?? "0.00", row.original.currencyCode, locale)
          : t("common.none"),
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
  ], [t, locale]);

  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  return (
    <ProtectedRoute permission="subscription_cancellations.view" screenCode="SCR-CAN-01">
      <div className="space-y-6">
        <PageHeader
          title={t("subscriptions.cancellations.title")}
          description={t("subscriptions.cancellations.subtitle")}
          actions={
            <Button asChild variant="outline" size="sm">
              <Link to="/subscriptions"><ArrowLeft className="size-4 rtl:rotate-180" aria-hidden="true" />{t("subscriptions.title")}</Link>
            </Button>
          }
        />
        <div className="flex items-center gap-3">
          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger className="w-56"><SelectValue placeholder={t("subscriptions.status.all")} /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("subscriptions.status.all")}</SelectItem>
              <SelectItem value="requested">{t("subscriptions.status.requested")}</SelectItem>
              <SelectItem value="under_review">{t("subscriptions.status.under_review")}</SelectItem>
              <SelectItem value="refund_pending">{t("subscriptions.status.refund_pending")}</SelectItem>
              <SelectItem value="cancellation_pending">{t("subscriptions.status.cancellation_pending")}</SelectItem>
              <SelectItem value="completed">{t("subscriptions.status.completed")}</SelectItem>
              <SelectItem value="rejected">{t("subscriptions.status.rejected")}</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <DataTable columns={columns} data={query.data?.items ?? []} isLoading={query.isPending} emptyMessage={t("subscriptions.cancellations.empty")} />
      </div>
    </ProtectedRoute>
  );
}
