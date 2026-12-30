import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { Plus } from "lucide-react";
import { APP_NAME } from "@/config/app";
import { PermissionGuard, ProtectedRoute } from "@/components/auth/permission-guard";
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
import { subscriptionsListQueryOptions } from "@/features/subscriptions/queries";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import { formatStatusLabel } from "@/lib/i18n/index";
import { formatLocaleDate } from "@/lib/i18n-utils";
import type { SubscriptionSummaryRow } from "@/server/functions/subscriptions";

export const Route = createFileRoute("/_app/subscriptions/")({
  head: () => ({ meta: [{ title: `Subscriptions · ${APP_NAME}` }] }),
  component: SubscriptionsPage,
});

const STATUS_VARIANT: Record<string, "default" | "secondary" | "destructive" | "outline"> = {
  active: "default",
  scheduled: "secondary",
  frozen: "outline",
  pending_payment: "outline",
  expired: "secondary",
  suspended: "destructive",
  cancelled: "destructive",
};

function SubscriptionsPage() {
  const { t, locale, dir } = useI18n();
  useDocumentTitle("subscriptions.title");
  const [status, setStatus] = React.useState<string>("all");
  const query = useQuery(
    subscriptionsListQueryOptions({
      status: status === "all" ? undefined : (status as "active"),
      page: 1,
      pageSize: 50,
    }),
  );

  const columns = React.useMemo<ColumnDef<SubscriptionSummaryRow>[]>(() => {
    const arrow = dir === "rtl" ? "←" : "→";
    return [
      {
        accessorKey: "subscriptionNumber",
        header: t("subscriptions.col.subscriptionNumber"),
        cell: ({ row }) => (
          <Link
            to="/subscriptions/$subscriptionId"
            params={{ subscriptionId: row.original.id }}
            dir="ltr"
            className="inline-block font-mono text-xs font-medium text-primary hover:underline"
          >
            {row.original.subscriptionNumber}
          </Link>
        ),
      },
      { accessorKey: "memberName", header: t("subscriptions.col.member") },
      {
        accessorKey: "subscriptionType",
        header: t("subscriptions.col.type"),
        cell: ({ row }) => (
          <Badge variant="secondary">
            {formatStatusLabel(row.original.subscriptionType, locale, "subscriptions.type")}
          </Badge>
        ),
      },
      { accessorKey: "planName", header: t("subscriptions.col.plan") },
      { accessorKey: "branchName", header: t("subscriptions.col.branch") },
      {
        id: "dates",
        header: t("subscriptions.col.period"),
        cell: ({ row }) => (
          <span className="whitespace-nowrap">
            {formatLocaleDate(row.original.startDate, locale)} {arrow}{" "}
            {formatLocaleDate(row.original.endDate, locale)}
          </span>
        ),
      },
      {
        accessorKey: "paymentStatus",
        header: t("subscriptions.col.payment"),
        cell: ({ row }) => (
          <Badge variant={row.original.paymentStatus === "completed" ? "default" : "outline"}>
            {formatStatusLabel(row.original.paymentStatus, locale, "subscriptions.status")}
          </Badge>
        ),
      },
      {
        accessorKey: "status",
        header: t("subscriptions.col.status"),
        cell: ({ row }) => (
          <Badge variant={STATUS_VARIANT[row.original.status] ?? "secondary"}>
            {formatStatusLabel(row.original.status, locale, "subscriptions.status")}
          </Badge>
        ),
      },
    ];
  }, [t, locale, dir]);

  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  return (
    <ProtectedRoute permission="subscriptions.view" screenCode="SCR-SUB-01">
      <div className="space-y-6">
        <PageHeader
          title={t("subscriptions.title")}
          description={t("subscriptions.subtitle")}
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <Button asChild variant="outline" size="sm"><Link to="/subscriptions/dashboard">{t("nav.dashboard")}</Link></Button>
              <Button asChild variant="outline" size="sm"><Link to="/subscriptions/freezes">{t("subscriptions.freezes.title")}</Link></Button>
              <Button asChild variant="outline" size="sm"><Link to="/subscriptions/cancellations">{t("subscriptions.cancellations.title")}</Link></Button>
              <Button asChild variant="outline" size="sm"><Link to="/subscriptions/guest-passes">{t("subscriptions.guestPasses.title")}</Link></Button>
              <PermissionGuard permission="subscriptions.create">
                <Button asChild size="sm">
                  <Link to="/subscriptions/new">
                    <Plus className="size-4" aria-hidden="true" />
                    {t("subscriptions.new")}
                  </Link>
                </Button>
              </PermissionGuard>
            </div>
          }
        />

        <div className="flex items-center gap-3">
          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger className="w-48">
              <SelectValue placeholder={t("subscriptions.status.all")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("subscriptions.status.all")}</SelectItem>
              <SelectItem value="draft">{t("subscriptions.status.draft")}</SelectItem>
              <SelectItem value="pending_approval">{t("subscriptions.status.pending_approval")}</SelectItem>
              <SelectItem value="pending_payment">{t("subscriptions.status.pending_payment")}</SelectItem>
              <SelectItem value="scheduled">{t("subscriptions.status.scheduled")}</SelectItem>
              <SelectItem value="active">{t("subscriptions.status.active")}</SelectItem>
              <SelectItem value="frozen">{t("subscriptions.status.frozen")}</SelectItem>
              <SelectItem value="expired">{t("subscriptions.status.expired")}</SelectItem>
              <SelectItem value="suspended">{t("subscriptions.status.suspended")}</SelectItem>
              <SelectItem value="cancelled">{t("subscriptions.status.cancelled")}</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <DataTable
          columns={columns}
          data={query.data?.items ?? []}
          isLoading={query.isPending}
          emptyMessage={t("subscriptions.emptyList")}
        />
      </div>
    </ProtectedRoute>
  );
}
