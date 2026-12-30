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
import { useI18n } from "@/lib/i18n";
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

const columns: ColumnDef<SubscriptionSummaryRow>[] = [
  {
    accessorKey: "subscriptionNumber",
    header: "Subscription #",
    cell: ({ row }) => (
      <Link
        to="/subscriptions/$subscriptionId"
        params={{ subscriptionId: row.original.id }}
        className="font-mono text-xs font-medium text-primary hover:underline"
      >
        {row.original.subscriptionNumber}
      </Link>
    ),
  },
  { accessorKey: "memberName", header: "Member" },
  {
    accessorKey: "subscriptionType",
    header: "Type",
    cell: ({ row }) => (
      <Badge variant="secondary" className="capitalize">
        {row.original.subscriptionType}
      </Badge>
    ),
  },
  { accessorKey: "planName", header: "Plan" },
  { accessorKey: "branchName", header: "Branch" },
  {
    id: "dates",
    header: "Period",
    cell: ({ row }) => `${row.original.startDate} → ${row.original.endDate}`,
  },
  {
    accessorKey: "paymentStatus",
    header: "Payment",
    cell: ({ row }) => (
      <Badge variant={row.original.paymentStatus === "completed" ? "default" : "outline"} className="capitalize">
        {row.original.paymentStatus}
      </Badge>
    ),
  },
  {
    accessorKey: "status",
    header: "Status",
    cell: ({ row }) => (
      <Badge variant={STATUS_VARIANT[row.original.status] ?? "secondary"} className="capitalize">
        {row.original.status.replace(/_/g, " ")}
      </Badge>
    ),
  },
];

function SubscriptionsPage() {
  const { t } = useI18n();
  const [status, setStatus] = React.useState<string>("all");
  const query = useQuery(
    subscriptionsListQueryOptions({
      status: status === "all" ? undefined : (status as "active"),
      page: 1,
      pageSize: 50,
    }),
  );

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
              <SelectItem value="draft">Draft</SelectItem>
              <SelectItem value="pending_approval">Pending Approval</SelectItem>
              <SelectItem value="pending_payment">Pending Payment</SelectItem>
              <SelectItem value="scheduled">Scheduled</SelectItem>
              <SelectItem value="active">Active</SelectItem>
              <SelectItem value="frozen">Frozen</SelectItem>
              <SelectItem value="expired">Expired</SelectItem>
              <SelectItem value="suspended">Suspended</SelectItem>
              <SelectItem value="cancelled">Cancelled</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <DataTable
          columns={columns}
          data={query.data?.items ?? []}
          isLoading={query.isPending}
          emptyMessage="No subscriptions found."
        />
      </div>
    </ProtectedRoute>
  );
}
