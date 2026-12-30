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
import { FinanceStatusBadge } from "@/features/finance/components/status-badges";
import { paymentMethodsQueryOptions, paymentsListQueryOptions } from "@/features/payments/queries";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import {
  formatLocaleCurrency,
  formatLocaleDateTime,
  formatLocaleNumber,
  getLocalizedErrorMessage,
} from "@/lib/i18n-utils";
import { exportPaymentsCsvFn, type PaymentSummaryRow } from "@/server/functions/payments";

export const Route = createFileRoute("/_app/payments/")({
  head: () => ({ meta: [{ title: `Payments · ${APP_NAME}` }] }),
  component: PaymentsPage,
});

function PaymentsPage() {
  const { t, locale } = useI18n();
  useDocumentTitle("payments.title");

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

  const columns = React.useMemo<ColumnDef<PaymentSummaryRow>[]>(
    () => [
      {
        accessorKey: "paymentNumber",
        header: t("payments.col.paymentNumber"),
        cell: ({ row }) => (
          <Link
            to="/payments/$paymentId"
            params={{ paymentId: row.original.id }}
            className="font-mono text-xs font-medium text-primary hover:underline"
            dir="ltr"
          >
            {row.original.paymentNumber}
          </Link>
        ),
      },
      {
        accessorKey: "paymentDate",
        header: t("payments.col.date"),
        cell: ({ row }) => (
          <span className="whitespace-nowrap">
            {formatLocaleDateTime(row.original.paymentDate, locale)}
          </span>
        ),
      },
      {
        id: "member",
        header: t("payments.col.member"),
        cell: ({ row }) => (
          <div>
            <div className="font-medium text-sm">{row.original.memberName}</div>
            <div className="font-mono text-xs text-muted-foreground" dir="ltr">
              {row.original.memberNumber}
            </div>
          </div>
        ),
      },
      { accessorKey: "branchName", header: t("payments.col.branch") },
      {
        accessorKey: "subscriptionNumber",
        header: t("payments.col.subscription"),
        cell: ({ row }) => (
          <span className="font-mono text-xs" dir="ltr">
            {row.original.subscriptionNumber}
          </span>
        ),
      },
      { accessorKey: "methodName", header: t("payments.col.method") },
      {
        id: "amount",
        header: t("payments.col.amount"),
        cell: ({ row }) => (
          <span className="font-mono tabular-nums whitespace-nowrap text-xs" dir="ltr">
            {formatLocaleCurrency(row.original.amount, row.original.currencyCode, locale)}
          </span>
        ),
      },
      {
        accessorKey: "status",
        header: t("payments.col.status"),
        cell: ({ row }) => <FinanceStatusBadge status={row.original.status} />,
      },
      { accessorKey: "receivedByName", header: t("payments.col.recordedBy") },
      {
        id: "verifiedBy",
        header: t("payments.col.confirmedBy"),
        cell: ({ row }) => row.original.verifiedByName ?? "—",
      },
      {
        id: "docs",
        header: t("payments.col.documents"),
        cell: ({ row }) => (
          <div className="flex gap-2 text-xs">
            {row.original.invoiceId ? (
              <Link
                to="/invoices/$invoiceId"
                params={{ invoiceId: row.original.invoiceId }}
                className="text-primary hover:underline"
              >
                {t("payments.doc.invoice")}
              </Link>
            ) : null}
            {row.original.receiptId ? (
              <Link
                to="/receipts/$receiptId"
                params={{ receiptId: row.original.receiptId }}
                className="text-emerald-700 dark:text-emerald-400 hover:underline"
              >
                {t("payments.doc.receipt")}
              </Link>
            ) : null}
            {!row.original.invoiceId && !row.original.receiptId ? (
              <span className="text-muted-foreground">—</span>
            ) : null}
          </div>
        ),
      },
    ],
    [t, locale],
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
      toast.success(t("payments.exportSuccess"));
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  return (
    <ProtectedRoute permission="payments.view" screenCode="SCR-PAY-01">
      <div className="space-y-6">
        <PageHeader
          title={t("payments.title")}
          description={t("payments.subtitle")}
          actions={
            <div className="flex flex-wrap gap-2">
              <PermissionGuard permission="payments.export">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={exportMutation.isPending}
                  onClick={() => exportMutation.mutate()}
                >
                  <Download className="size-4" aria-hidden="true" />
                  {t("common.export")}
                </Button>
              </PermissionGuard>
              <PermissionGuard permission="payments.create">
                <Button asChild size="sm">
                  <Link to="/payments/new">
                    <Plus className="size-4" aria-hidden="true" />
                    {t("payments.new")}
                  </Link>
                </Button>
              </PermissionGuard>
            </div>
          }
        />

        <div className="flex flex-wrap items-center gap-3">
          <Input
            placeholder={t("payments.searchPlaceholder")}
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
              <SelectValue placeholder={t("payments.filter.status")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("payments.status.all")}</SelectItem>
              <SelectItem value="awaiting_verification">
                {t("payments.status.awaiting_verification")}
              </SelectItem>
              <SelectItem value="pending">{t("payments.status.pending")}</SelectItem>
              <SelectItem value="completed">{t("payments.status.completed")}</SelectItem>
              <SelectItem value="rejected">{t("payments.status.rejected")}</SelectItem>
              <SelectItem value="refunded">{t("payments.status.refunded")}</SelectItem>
              <SelectItem value="cancelled">{t("payments.status.cancelled")}</SelectItem>
            </SelectContent>
          </Select>
          <Select
            value={methodId}
            onValueChange={(v) => {
              setMethodId(v);
              setPage(1);
            }}
          >
            <SelectTrigger className="w-44">
              <SelectValue placeholder={t("payments.filter.method")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("payments.filter.allMethods")}</SelectItem>
              {(methodsQuery.data ?? []).map((m) => (
                <SelectItem key={m.id} value={m.id}>
                  {t(`payments.method.${m.code}`, m.name)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Input
            type="date"
            value={dateFrom}
            onChange={(e) => {
              setDateFrom(e.target.value);
              setPage(1);
            }}
            className="w-40"
            aria-label={t("payments.filter.dateFrom")}
          />
          <Input
            type="date"
            value={dateTo}
            onChange={(e) => {
              setDateTo(e.target.value);
              setPage(1);
            }}
            className="w-40"
            aria-label={t("payments.filter.dateTo")}
          />
        </div>

        <DataTable
          columns={columns}
          data={query.data?.items ?? []}
          isLoading={query.isPending}
          emptyMessage={t("payments.empty")}
        />

        {query.data && query.data.pagination.totalPages > 1 ? (
          <div className="flex items-center justify-between text-sm text-muted-foreground">
            <span>
              {t("payments.pagination.summary", {
                page: formatLocaleNumber(query.data.pagination.page, locale),
                totalPages: formatLocaleNumber(query.data.pagination.totalPages, locale),
                totalItems: formatLocaleNumber(query.data.pagination.totalItems, locale),
              })}
            </span>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={!query.data.pagination.hasPreviousPage}
                onClick={() => setPage((p) => p - 1)}
              >
                {t("common.previous")}
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={!query.data.pagination.hasNextPage}
                onClick={() => setPage((p) => p + 1)}
              >
                {t("common.next")}
              </Button>
            </div>
          </div>
        ) : null}
      </div>
    </ProtectedRoute>
  );
}
