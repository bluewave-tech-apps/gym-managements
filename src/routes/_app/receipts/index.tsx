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
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import { formatLocaleDateTime } from "@/lib/i18n-utils";
import type { ReceiptSummaryRow } from "@/server/functions/receipts";

export const Route = createFileRoute("/_app/receipts/")({
  head: () => ({ meta: [{ title: `Payment Receipts · ${APP_NAME}` }] }),
  component: ReceiptsPage,
});

function ReceiptsPage() {
  const { t, locale } = useI18n();
  useDocumentTitle("finance.receipts.title", "Payment Receipts");

  const [search, setSearch] = React.useState("");
  const query = useQuery(
    receiptsListQueryOptions({ search: search.trim() || undefined, page: 1, pageSize: 50 }),
  );

  const columns = React.useMemo<ColumnDef<ReceiptSummaryRow>[]>(
    () => [
      {
        accessorKey: "receiptNumber",
        header: t("finance.receipts.col.receiptNumber", "Receipt #"),
        cell: ({ row }) => (
          <Link
            to="/receipts/$receiptId"
            params={{ receiptId: row.original.id }}
            dir="ltr"
            className="font-mono text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline inline-block"
          >
            {row.original.receiptNumber}
          </Link>
        ),
      },
      {
        accessorKey: "issuedAt",
        header: t("finance.receipts.col.issued", "Issued"),
        cell: ({ row }) => formatLocaleDateTime(row.original.issuedAt, locale),
      },
      {
        id: "member",
        header: t("finance.receipts.col.member", "Member"),
        cell: ({ row }) => (
          <div>
            <div className="font-medium text-sm">{row.original.memberName}</div>
            <div dir="ltr" className="font-mono text-xs text-muted-foreground w-fit">
              {row.original.memberNumber}
            </div>
          </div>
        ),
      },
      { accessorKey: "branchName", header: t("finance.receipts.col.branch", "Branch") },
      { accessorKey: "paymentMethodName", header: t("finance.receipts.col.method", "Method") },
      {
        id: "amount",
        header: t("finance.receipts.col.amountReceived", "Amount Received"),
        cell: ({ row }) => (
          <MoneyDisplay
            amount={row.original.amount}
            currencyCode={row.original.currencyCode}
            className="text-xs font-semibold"
          />
        ),
      },
      {
        accessorKey: "receivedByName",
        header: t("finance.receipts.col.receivedBy", "Received By"),
      },
      {
        id: "invoice",
        header: t("finance.receipts.col.invoice", "Invoice"),
        cell: ({ row }) => (
          <Link
            to="/invoices/$invoiceId"
            params={{ invoiceId: row.original.invoiceId }}
            className="text-xs text-primary hover:underline"
          >
            {t("finance.receipts.viewInvoice", "View Invoice")}
          </Link>
        ),
      },
    ],
    [t, locale],
  );

  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  return (
    <ProtectedRoute permission="receipts.view" screenCode="SCR-RCP-01">
      <div className="space-y-6">
        <PageHeader
          title={t("finance.receipts.title", "Payment Receipts")}
          description={t(
            "finance.receipts.description",
            "Proof-of-payment receipts issued separately from official invoices upon confirmed payment.",
          )}
        />
        <Input
          placeholder={t("finance.receipts.searchPlaceholder", "Search receipt #, ref, member…")}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-72"
        />
        <DataTable
          columns={columns}
          data={query.data?.items ?? []}
          isLoading={query.isPending}
          emptyMessage={t("finance.receipts.empty", "No receipts issued yet.")}
        />
      </div>
    </ProtectedRoute>
  );
}
