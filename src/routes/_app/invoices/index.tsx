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
import { downloadCsvFile, localizeCsvHeaders } from "@/features/finance/components/csv-download";
import { MoneyDisplay } from "@/features/finance/components/money-display";
import { FinanceStatusBadge } from "@/features/finance/components/status-badges";
import { invoicesListQueryOptions } from "@/features/finance/queries";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import { formatLocaleDate, getLocalizedErrorMessage } from "@/lib/i18n-utils";
import { exportInvoicesCsvFn, type InvoiceSummaryRow } from "@/server/functions/invoices";

export const Route = createFileRoute("/_app/invoices/")({
  head: () => ({ meta: [{ title: `Invoices · ${APP_NAME}` }] }),
  component: InvoicesPage,
});

function InvoicesPage() {
  const { t, locale } = useI18n();
  useDocumentTitle("finance.invoices.title", "Invoices");

  const [status, setStatus] = React.useState("all");
  const [search, setSearch] = React.useState("");
  const [page, setPage] = React.useState(1);

  const columns = React.useMemo<ColumnDef<InvoiceSummaryRow>[]>(
    () => [
      {
        accessorKey: "invoiceNumber",
        header: t("finance.invoices.col.invoiceNumber", "Invoice #"),
        cell: ({ row }) => (
          <Link
            to="/invoices/$invoiceId"
            params={{ invoiceId: row.original.id }}
            dir="ltr"
            className="font-mono text-xs font-medium text-primary hover:underline inline-block"
          >
            {row.original.invoiceNumber}
          </Link>
        ),
      },
      {
        accessorKey: "issueDate",
        header: t("finance.invoices.col.issueDate", "Issue Date"),
        cell: ({ row }) => formatLocaleDate(row.original.issueDate, locale),
      },
      {
        id: "member",
        header: t("finance.invoices.col.member", "Member"),
        cell: ({ row }) => (
          <div>
            <div className="font-medium text-sm">{row.original.memberName}</div>
            <div dir="ltr" className="font-mono text-xs text-muted-foreground w-fit">
              {row.original.memberNumber}
            </div>
          </div>
        ),
      },
      { accessorKey: "branchName", header: t("finance.invoices.col.branch", "Branch") },
      {
        accessorKey: "paymentNumber",
        header: t("finance.invoices.col.paymentNumber", "Payment #"),
        cell: ({ row }) => (
          <Link
            to="/payments/$paymentId"
            params={{ paymentId: row.original.paymentId }}
            dir="ltr"
            className="font-mono text-xs hover:underline inline-block"
          >
            {row.original.paymentNumber}
          </Link>
        ),
      },
      {
        id: "tax",
        header: t("finance.invoices.col.tax", "Tax"),
        cell: ({ row }) => (
          <MoneyDisplay
            amount={row.original.taxAmount}
            currencyCode={row.original.currencyCode}
            className="text-xs"
          />
        ),
      },
      {
        id: "total",
        header: t("finance.invoices.col.total", "Total"),
        cell: ({ row }) => (
          <MoneyDisplay
            amount={row.original.totalAmount}
            currencyCode={row.original.currencyCode}
            className="text-xs font-semibold"
          />
        ),
      },
      {
        accessorKey: "status",
        header: t("finance.invoices.col.status", "Status"),
        cell: ({ row }) => <FinanceStatusBadge status={row.original.status} />,
      },
      {
        accessorKey: "integrationStatus",
        header: t("finance.invoices.col.einvoice", "E-Invoice"),
        cell: ({ row }) => <FinanceStatusBadge status={row.original.integrationStatus} />,
      },
    ],
    [t, locale],
  );

  const query = useQuery(
    invoicesListQueryOptions({
      status: status === "all" ? undefined : (status as "issued"),
      search: search.trim() || undefined,
      page,
      pageSize: 25,
    }),
  );

  const exportMutation = useMutation({
    mutationFn: () =>
      exportInvoicesCsvFn({ data: { status: status === "all" ? undefined : (status as "issued") } }),
    onSuccess: (res) => {
      const headers = [
        t("finance.invoices.csv.invoiceNumber", "Invoice #"),
        t("finance.invoices.csv.issueDate", "Issue Date"),
        t("finance.invoices.csv.paymentNumber", "Payment #"),
        t("finance.invoices.csv.branch", "Branch"),
        t("finance.invoices.csv.memberNumber", "Member #"),
        t("finance.invoices.csv.member", "Member"),
        t("finance.invoices.csv.subtotal", "Subtotal"),
        t("finance.invoices.csv.discount", "Discount"),
        t("finance.invoices.csv.tax", "Tax"),
        t("finance.invoices.csv.total", "Total"),
        t("finance.invoices.csv.taxInclusive", "Tax Inclusive"),
        t("finance.invoices.csv.currency", "Currency"),
        t("finance.invoices.csv.status", "Status"),
      ];
      downloadCsvFile(res.fileName, localizeCsvHeaders(res.csv, headers));
      toast.success(t("finance.invoices.exportedToast", "Invoices exported"));
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  return (
    <ProtectedRoute permission="invoices.view" screenCode="SCR-INV-01">
      <div className="space-y-6">
        <PageHeader
          title={t("finance.invoices.title", "Invoices")}
          description={t(
            "finance.invoices.description",
            "Immutable official invoices issued strictly after successful payment confirmation.",
          )}
          actions={
            <PermissionGuard permission="invoices.export">
              <Button
                size="sm"
                variant="outline"
                disabled={exportMutation.isPending}
                onClick={() => exportMutation.mutate()}
              >
                <Download className="size-4" aria-hidden="true" />
                {t("finance.common.exportCsv", "Export CSV")}
              </Button>
            </PermissionGuard>
          }
        />

        <div className="flex flex-wrap gap-3">
          <Input
            placeholder={t(
              "finance.invoices.searchPlaceholder",
              "Search invoice #, payment #, member…",
            )}
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            className="w-72"
          />
          <Select
            value={status}
            onValueChange={(v) => {
              setStatus(v);
              setPage(1);
            }}
          >
            <SelectTrigger className="w-48">
              <SelectValue placeholder={t("finance.common.allStatuses", "All statuses")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("finance.common.allStatuses", "All statuses")}</SelectItem>
              <SelectItem value="issued">{t("finance.status.issued", "Issued")}</SelectItem>
              <SelectItem value="partially_refunded">
                {t("finance.status.partially_refunded", "Partially Refunded")}
              </SelectItem>
              <SelectItem value="refunded">{t("finance.status.refunded", "Refunded")}</SelectItem>
              <SelectItem value="voided">{t("finance.status.voided", "Voided")}</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <DataTable
          columns={columns}
          data={query.data?.items ?? []}
          isLoading={query.isPending}
          emptyMessage={t("finance.invoices.empty", "No invoices issued yet.")}
        />
      </div>
    </ProtectedRoute>
  );
}
