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
import { useI18n } from "@/lib/i18n";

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

const columns: ColumnDef<CancellationRow>[] = [
  {
    accessorKey: "subscriptionNumber",
    header: "Subscription",
    cell: ({ row }) => (
      <Link
        to="/subscriptions/cancellations/$requestId"
        params={{ requestId: row.original.id }}
        className="font-mono text-xs font-medium text-primary hover:underline"
      >
        {row.original.subscriptionNumber}
      </Link>
    ),
  },
  { accessorKey: "memberName", header: "Member" },
  { accessorKey: "branchName", header: "Branch" },
  { accessorKey: "cancellationType", header: "Type", cell: ({ row }) => <Badge variant="secondary" className="capitalize">{row.original.cancellationType.replace(/_/g, " ")}</Badge> },
  {
    id: "refund",
    header: "Refund",
    cell: ({ row }) =>
      row.original.refundRequired
        ? `${row.original.refundAmount ?? "0.00"} ${row.original.currencyCode}`
        : "None",
  },
  { accessorKey: "status", header: "Status", cell: ({ row }) => <Badge variant="outline" className="capitalize">{row.original.status.replace(/_/g, " ")}</Badge> },
];

function CancellationRequestsPage() {
  const { t } = useI18n();
  const [status, setStatus] = React.useState("all");
  const query = useQuery(
    cancellationRequestsQueryOptions({
      status: status === "all" ? undefined : (status as "requested"),
      page: 1,
      pageSize: 50,
    }),
  );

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
              <SelectItem value="requested">Requested</SelectItem>
              <SelectItem value="under_review">Under Review</SelectItem>
              <SelectItem value="refund_pending">Refund Pending</SelectItem>
              <SelectItem value="cancellation_pending">Cancellation Pending</SelectItem>
              <SelectItem value="completed">Completed</SelectItem>
              <SelectItem value="rejected">Rejected</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <DataTable columns={columns} data={query.data?.items ?? []} isLoading={query.isPending} emptyMessage={t("subscriptions.cancellations.empty")} />
      </div>
    </ProtectedRoute>
  );
}
