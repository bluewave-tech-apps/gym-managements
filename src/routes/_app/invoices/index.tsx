import * as React from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { Download } from "lucide-react";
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
import { invoicesListQueryOptions } from "@/features/finance/queries";
import { getErrorMessage } from "@/lib/errors";
import { exportInvoicesCsvFn, type InvoiceSummaryRow } from "@/server/functions/invoices";

export const Route = createFileRoute("/_app/invoices/")({
  head: () => ({ meta: [{ title: `Invoices · ${APP_NAME}` }] }),
  component: InvoicesPage,
});

const columns: ColumnDef<InvoiceSummaryRow>[] = [
  {
    accessorKey: "invoiceNumber",
    header: "Invoice #",
    cell: ({ row }) => (
      <Link to="/invoices/$invoiceId" params={{ invoiceId: row.original.id }} className="font-mono text-xs font-medium text-primary hover:underline">
        {row.original.invoiceNumber}
      </Link>
    ),
  },
  { accessorKey: "issueDate", header: "Issue Date", cell: ({ row }) => new Date(row.original.issueDate).toLocaleDateString() },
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
  {
    accessorKey: "paymentNumber",
    header: "Payment #",
    cell: ({ row }) => (
      <Link to="/payments/$paymentId" params={{ paymentId: row.original.paymentId }} className="font-mono text-xs hover:underline">
        {row.original.paymentNumber}
      </Link>
    ),
  },
  { id: "tax", header: "Tax", cell: ({ row }) => <MoneyDisplay amount={row.original.taxAmount} currencyCode={row.original.currencyCode} className="text-xs" /> },
  { id: "total", header: "Total", cell: ({ row }) => <MoneyDisplay amount={row.original.totalAmount} currencyCode={row.original.currencyCode} className="text-xs font-semibold" /> },
  { accessorKey: "status", header: "Status", cell: ({ row }) => <FinanceStatusBadge status={row.original.status} /> },
  { accessorKey: "integrationStatus", header: "E-Invoice", cell: ({ row }) => <FinanceStatusBadge status={row.original.integrationStatus} /> },
];

function InvoicesPage() {
  const [status, setStatus] = React.useState("all");
  const [search, setSearch] = React.useState("");
  const [page, setPage] = React.useState(1);

  const query = useQuery(
    invoicesListQueryOptions({
      status: status === "all" ? undefined : (status as "issued"),
      search: search.trim() || undefined,
      page,
      pageSize: 25,
    }),
  );

  const exportMutation = useMutation({
    mutationFn: () => exportInvoicesCsvFn({ data: { status: status === "all" ? undefined : (status as "issued") } }),
    onSuccess: (res) => { downloadCsvFile(res.fileName, res.csv); toast.success("Invoices exported"); },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  return (
    <ProtectedRoute permission="invoices.view" screenCode="SCR-INV-01">
      <div className="space-y-6">
        <PageHeader
          title="Invoices"
          description="Immutable official invoices issued strictly after successful payment confirmation."
          actions={
            <PermissionGuard permission="invoices.export">
              <Button size="sm" variant="outline" disabled={exportMutation.isPending} onClick={() => exportMutation.mutate()}>
                <Download className="size-4" aria-hidden="true" />
                Export CSV
              </Button>
            </PermissionGuard>
          }
        />

        <div className="flex flex-wrap gap-3">
          <Input placeholder="Search invoice #, payment #, member…" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} className="w-72" />
          <Select value={status} onValueChange={(v) => { setStatus(v); setPage(1); }}>
            <SelectTrigger className="w-48"><SelectValue placeholder="All statuses" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All statuses</SelectItem>
              <SelectItem value="issued">Issued</SelectItem>
              <SelectItem value="partially_refunded">Partially Refunded</SelectItem>
              <SelectItem value="refunded">Refunded</SelectItem>
              <SelectItem value="voided">Voided</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <DataTable columns={columns} data={query.data?.items ?? []} isLoading={query.isPending} emptyMessage="No invoices issued yet." />
      </div>
    </ProtectedRoute>
  );
}
