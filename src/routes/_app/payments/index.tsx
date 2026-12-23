import * as React from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { Download, Plus } from "lucide-react";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { PermissionGuard, ProtectedRoute } from "@/components/auth/permission-guard";
import { DataTable } from "@/components/shared/data-table";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { downloadCsvFile } from "@/features/finance/components/csv-download";
import { MoneyDisplay } from "@/features/finance/components/money-display";
import { FinanceStatusBadge } from "@/features/finance/components/status-badges";
import { paymentMethodsQueryOptions, paymentsListQueryOptions } from "@/features/payments/queries";
import { getErrorMessage } from "@/lib/errors";
import { exportPaymentsCsvFn, type PaymentSummaryRow } from "@/server/functions/payments";

export const Route = createFileRoute("/_app/payments/")({
  head: () => ({ meta: [{ title: `Payments · ${APP_NAME}` }] }),
  component: PaymentsPage,
});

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
  {
    accessorKey: "paymentDate",
    header: "Date",
    cell: ({ row }) => new Date(row.original.paymentDate).toLocaleString(),
  },
  {
    id: "member",
    header: "Member",
    cell: ({ row }) => (
      <div>
        <div className="font-medium text-sm">{row.original.memberName}</div>
        <div className="font-mono text-xs text-muted-foreground">{row.original.memberNumber}</div>
      </div>
    ),
  },
  { accessorKey: "branchName", header: "Branch" },
  { accessorKey: "subscriptionNumber", header: "Subscription" },
  { accessorKey: "methodName", header: "Method" },
  {
    id: "amount",
    header: "Amount",
    cell: ({ row }) => <MoneyDisplay amount={row.original.amount} currencyCode={row.original.currencyCode} className="text-xs" />,
  },
  {
    accessorKey: "status",
    header: "Status",
    cell: ({ row }) => <FinanceStatusBadge status={row.original.status} />,
  },
  { accessorKey: "receivedByName", header: "Recorded By" },
  {
    id: "verifiedBy",
    header: "Confirmed By",
    cell: ({ row }) => row.original.verifiedByName ?? "—",
  },
  {
    id: "docs",
    header: "Documents",
    cell: ({ row }) => (
      <div className="flex gap-2 text-xs">
        {row.original.invoiceId ? (
          <Link to="/invoices/$invoiceId" params={{ invoiceId: row.original.invoiceId }} className="text-primary hover:underline">
            Invoice
          </Link>
        ) : null}
        {row.original.receiptId ? (
          <Link to="/receipts/$receiptId" params={{ receiptId: row.original.receiptId }} className="text-emerald-700 dark:text-emerald-400 hover:underline">
            Receipt
          </Link>
        ) : null}
        {!row.original.invoiceId && !row.original.receiptId ? <span className="text-muted-foreground">—</span> : null}
      </div>
    ),
  },
];

function PaymentsPage() {
  const [status, setStatus] = React.useState<string>("all");
  const [methodId, setMethodId] = React.useState<string>("all");
  const [search, setSearch] = React.useState("");
  const [dateFrom, setDateFrom] = React.useState("");
  const [dateTo, setDateTo] = React.useState("");
  const [page, setPage] = React.useState(1);

  const methodsQuery = useQuery(paymentMethodsQueryOptions);
  const query = useQuery(
    paymentsListQueryOptions({
      status: status === "all" ? undefined : (status as "pending"),
      paymentMethodId: methodId === "all" ? undefined : methodId,
      search: search.trim() || undefined,
      dateFrom: dateFrom || undefined,
      dateTo: dateTo || undefined,
      page,
      pageSize: 25,
    }),
  );

  const exportMutation = useMutation({
    mutationFn: () =>
      exportPaymentsCsvFn({
        data: {
          status: status === "all" ? undefined : (status as "pending"),
          paymentMethodId: methodId === "all" ? undefined : methodId,
          dateFrom: dateFrom || undefined,
          dateTo: dateTo || undefined,
        },
      }),
    onSuccess: (res) => {
      downloadCsvFile(res.fileName, res.csv);
      toast.success("Payments exported");
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  return (
    <ProtectedRoute permission="payments.view" screenCode="SCR-PAY-01">
      <div className="space-y-6">
        <PageHeader
          title="Payments"
          description="Immutable full-amount payment ledger with cash shift enforcement, bank transfer verification, and document links."
          actions={
            <div className="flex flex-wrap gap-2">
              <PermissionGuard permission="payments.export">
                <Button variant="outline" size="sm" disabled={exportMutation.isPending} onClick={() => exportMutation.mutate()}>
                  <Download className="size-4" aria-hidden="true" />
                  Export CSV
                </Button>
              </PermissionGuard>
              <PermissionGuard permission="payments.create">
                <Button asChild size="sm">
                  <Link to="/payments/new">
                    <Plus className="size-4" aria-hidden="true" />
                    Record Payment
                  </Link>
                </Button>
              </PermissionGuard>
            </div>
          }
        />

        <div className="flex flex-wrap items-center gap-3">
          <Input
            placeholder="Search payment #, ref, member, subscription…"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            className="w-72"
          />
          <Select value={status} onValueChange={(v) => { setStatus(v); setPage(1); }}>
            <SelectTrigger className="w-48"><SelectValue placeholder="Status" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All statuses</SelectItem>
              <SelectItem value="awaiting_verification">Awaiting Verification</SelectItem>
              <SelectItem value="pending">Pending</SelectItem>
              <SelectItem value="completed">Completed</SelectItem>
              <SelectItem value="rejected">Rejected</SelectItem>
              <SelectItem value="refunded">Refunded</SelectItem>
              <SelectItem value="cancelled">Cancelled</SelectItem>
            </SelectContent>
          </Select>
          <Select value={methodId} onValueChange={(v) => { setMethodId(v); setPage(1); }}>
            <SelectTrigger className="w-44"><SelectValue placeholder="Method" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All methods</SelectItem>
              {(methodsQuery.data ?? []).map((m) => (
                <SelectItem key={m.id} value={m.id}>{m.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Input type="date" value={dateFrom} onChange={(e) => { setDateFrom(e.target.value); setPage(1); }} className="w-40" aria-label="Date from" />
          <Input type="date" value={dateTo} onChange={(e) => { setDateTo(e.target.value); setPage(1); }} className="w-40" aria-label="Date to" />
        </div>

        <DataTable
          columns={columns}
          data={query.data?.items ?? []}
          isLoading={query.isPending}
          emptyMessage="No payments match your filters."
        />

        {query.data && query.data.pagination.totalPages > 1 ? (
          <div className="flex items-center justify-between text-sm text-muted-foreground">
            <span>
              Page {query.data.pagination.page} of {query.data.pagination.totalPages} ({query.data.pagination.totalItems} total)
            </span>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" disabled={!query.data.pagination.hasPreviousPage} onClick={() => setPage((p) => p - 1)}>
                Previous
              </Button>
              <Button variant="outline" size="sm" disabled={!query.data.pagination.hasNextPage} onClick={() => setPage((p) => p + 1)}>
                Next
              </Button>
            </div>
          </div>
        ) : null}
      </div>
    </ProtectedRoute>
  );
}
