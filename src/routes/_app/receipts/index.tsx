import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { APP_NAME } from "@/config/app";
import { ProtectedRoute } from "@/components/auth/permission-guard";
import { DataTable } from "@/components/shared/data-table";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Input } from "@/components/ui/input";
import { MoneyDisplay } from "@/features/finance/components/money-display";
import { receiptsListQueryOptions } from "@/features/finance/queries";
import type { ReceiptSummaryRow } from "@/server/functions/receipts";

export const Route = createFileRoute("/_app/receipts/")({
  head: () => ({ meta: [{ title: `Payment Receipts · ${APP_NAME}` }] }),
  component: ReceiptsPage,
});

const columns: ColumnDef<ReceiptSummaryRow>[] = [
  {
    accessorKey: "receiptNumber",
    header: "Receipt #",
    cell: ({ row }) => (
      <Link to="/receipts/$receiptId" params={{ receiptId: row.original.id }} className="font-mono text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline">
        {row.original.receiptNumber}
      </Link>
    ),
  },
  { accessorKey: "issuedAt", header: "Issued", cell: ({ row }) => new Date(row.original.issuedAt).toLocaleString() },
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
  { accessorKey: "paymentMethodName", header: "Method" },
  { id: "amount", header: "Amount Received", cell: ({ row }) => <MoneyDisplay amount={row.original.amount} currencyCode={row.original.currencyCode} className="text-xs font-semibold" /> },
  { accessorKey: "receivedByName", header: "Received By" },
  {
    id: "invoice",
    header: "Invoice",
    cell: ({ row }) => (
      <Link to="/invoices/$invoiceId" params={{ invoiceId: row.original.invoiceId }} className="text-xs text-primary hover:underline">
        View Invoice
      </Link>
    ),
  },
];

function ReceiptsPage() {
  const [search, setSearch] = React.useState("");
  const query = useQuery(receiptsListQueryOptions({ search: search.trim() || undefined, page: 1, pageSize: 50 }));

  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  return (
    <ProtectedRoute permission="receipts.view" screenCode="SCR-RCP-01">
      <div className="space-y-6">
        <PageHeader
          title="Payment Receipts"
          description="Proof-of-payment receipts issued separately from official invoices upon confirmed payment."
        />
        <Input placeholder="Search receipt #, ref, member…" value={search} onChange={(e) => setSearch(e.target.value)} className="w-72" />
        <DataTable columns={columns} data={query.data?.items ?? []} isLoading={query.isPending} emptyMessage="No receipts issued yet." />
      </div>
    </ProtectedRoute>
  );
}
