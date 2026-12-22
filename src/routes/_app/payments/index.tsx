import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { APP_NAME } from "@/config/app";
import { ProtectedRoute } from "@/components/auth/permission-guard";
import { DataTable } from "@/components/shared/data-table";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { paymentsListQueryOptions } from "@/features/payments/queries";
import type { PaymentSummaryRow } from "@/server/functions/payments";

export const Route = createFileRoute("/_app/payments/")({
  head: () => ({ meta: [{ title: `Payments · ${APP_NAME}` }] }),
  component: PaymentsPage,
});

const STATUS_VARIANT: Record<string, "default" | "secondary" | "destructive" | "outline"> = {
  completed: "default",
  pending: "outline",
  failed: "destructive",
  refunded: "secondary",
  cancelled: "secondary",
};

const columns: ColumnDef<PaymentSummaryRow>[] = [
  {
    accessorKey: "paymentNumber",
    header: "Payment #",
    cell: ({ row }) => (
      <Link
        to="/payments/$paymentId"
        params={{ paymentId: row.original.id }}
        className="font-mono text-xs font-medium text-primary hover:underline"
      >
        {row.original.paymentNumber}
      </Link>
    ),
  },
  { accessorKey: "memberName", header: "Member" },
  { accessorKey: "subscriptionNumber", header: "Subscription" },
  { accessorKey: "branchName", header: "Branch" },
  { accessorKey: "methodName", header: "Method" },
  {
    id: "amount",
    header: "Amount",
    cell: ({ row }) => (
      <span className="font-mono text-xs">
        {row.original.amount} {row.original.currencyCode}
      </span>
    ),
  },
  {
    accessorKey: "status",
    header: "Status",
    cell: ({ row }) => (
      <Badge variant={STATUS_VARIANT[row.original.status] ?? "secondary"} className="capitalize">
        {row.original.status}
      </Badge>
    ),
  },
  {
    accessorKey: "paymentDate",
    header: "Date",
    cell: ({ row }) => new Date(row.original.paymentDate).toLocaleDateString(),
  },
];

function PaymentsPage() {
  const [status, setStatus] = React.useState<string>("all");
  const query = useQuery(
    paymentsListQueryOptions({
      status: status === "all" ? undefined : (status as "pending"),
      page: 1,
      pageSize: 50,
    }),
  );

  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  return (
    <ProtectedRoute permission="payments.view" screenCode="SCR-PAY-01">
      <div className="space-y-6">
        <PageHeader
          title="Payments"
          description="Immutable full-amount payment ledger, bank transfer / InstaPay verification queue, and refunds."
        />

        <div className="flex items-center gap-3">
          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger className="w-48">
              <SelectValue placeholder="All statuses" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All statuses</SelectItem>
              <SelectItem value="pending">Pending Verification</SelectItem>
              <SelectItem value="completed">Completed</SelectItem>
              <SelectItem value="failed">Failed</SelectItem>
              <SelectItem value="refunded">Refunded</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <DataTable
          columns={columns}
          data={query.data?.items ?? []}
          isLoading={query.isPending}
          emptyMessage="No payments found."
        />
      </div>
    </ProtectedRoute>
  );
}
