import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { Download, Play } from "lucide-react";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { PermissionGuard, ProtectedRoute } from "@/components/auth/permission-guard";
import { DataTable } from "@/components/shared/data-table";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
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
import { myActiveShiftQueryOptions, refundRequestsListQueryOptions } from "@/features/finance/queries";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import { getLocalizedErrorMessage } from "@/lib/i18n-utils";
import { financeKeys, membershipKeys } from "@/lib/query-keys";
import { exportRefundsCsvFn, processRefundRequestFn, type RefundRequestRow } from "@/server/functions/refunds";

export const Route = createFileRoute("/_app/refunds/")({
  head: () => ({ meta: [{ title: `Refunds · ${APP_NAME}` }] }),
  component: RefundsPage,
});

function RefundsPage() {
  const { t, locale } = useI18n();
  useDocumentTitle("finance.refunds.title", "Refunds");

  const queryClient = useQueryClient();
  const [status, setStatus] = React.useState("all");
  const query = useQuery(
    refundRequestsListQueryOptions({
      status: status === "all" ? undefined : (status as "approved"),
      page: 1,
      pageSize: 50,
    }),
  );
  const shiftQuery = useQuery(myActiveShiftQueryOptions());

  const processMutation = useMutation({
    mutationFn: (row: RefundRequestRow) =>
      processRefundRequestFn({
        data: {
          refundRequestId: row.id,
          cashShiftId: row.methodCode === "cash" ? (shiftQuery.data?.id ?? null) : null,
        },
      }),
    onSuccess: async (res) => {
      toast.success(
        t(
          "finance.refunds.processedToast",
          {
            refundNumber: res.refundNumber,
            creditNoteNumber: res.creditNoteNumber ?? "",
          },
          `Refund ${res.refundNumber} processed — Credit Note ${res.creditNoteNumber ?? ""} issued.`,
        ),
      );
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: financeKeys.refunds.all() }),
        queryClient.invalidateQueries({ queryKey: membershipKeys.payments.all() }),
        queryClient.invalidateQueries({ queryKey: financeKeys.invoices.all() }),
        queryClient.invalidateQueries({ queryKey: financeKeys.cashShifts.all() }),
      ]);
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  const exportMutation = useMutation({
    mutationFn: () =>
      exportRefundsCsvFn({ data: { status: status === "all" ? undefined : (status as "approved") } }),
    onSuccess: (res) => {
      const headers = [
        t("finance.refunds.csv.requestNumber", "Request #"),
        t("finance.refunds.csv.paymentNumber", "Payment #"),
        t("finance.refunds.csv.refundNumber", "Refund #"),
        t("finance.refunds.csv.branch", "Branch"),
        t("finance.refunds.csv.member", "Member"),
        t("finance.refunds.csv.amount", "Amount"),
        t("finance.refunds.csv.currency", "Currency"),
        t("finance.refunds.csv.status", "Status"),
        t("finance.refunds.csv.reason", "Reason"),
        t("finance.refunds.csv.created", "Created"),
      ];
      downloadCsvFile(res.fileName, localizeCsvHeaders(res.csv, headers));
      toast.success(t("finance.refunds.exportedToast", "Refunds exported"));
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  const columns = React.useMemo<ColumnDef<RefundRequestRow>[]>(
    () => [
      {
        accessorKey: "requestNumber",
        header: t("finance.refunds.col.requestNumber", "Request #"),
        cell: ({ row }) => (
          <span dir="ltr" className="font-mono text-xs font-medium inline-block">
            {row.original.requestNumber}
          </span>
        ),
      },
      {
        accessorKey: "paymentNumber",
        header: t("finance.refunds.col.paymentNumber", "Payment #"),
        cell: ({ row }) => (
          <Link
            to="/payments/$paymentId"
            params={{ paymentId: row.original.paymentId }}
            dir="ltr"
            className="font-mono text-xs text-primary hover:underline inline-block"
          >
            {row.original.paymentNumber}
          </Link>
        ),
      },
      { accessorKey: "memberName", header: t("finance.refunds.col.member", "Member") },
      { accessorKey: "branchName", header: t("finance.refunds.col.branch", "Branch") },
      { accessorKey: "methodName", header: t("finance.refunds.col.method", "Method") },
      {
        id: "amount",
        header: t("finance.refunds.col.amount", "Amount"),
        cell: ({ row }) => (
          <MoneyDisplay
            amount={row.original.requestedAmount}
            currencyCode={row.original.currencyCode}
            className="text-xs font-semibold"
          />
        ),
      },
      { accessorKey: "reason", header: t("finance.refunds.col.reason", "Reason") },
      {
        accessorKey: "status",
        header: t("finance.refunds.col.status", "Status"),
        cell: ({ row }) => <FinanceStatusBadge status={row.original.status} />,
      },
      {
        id: "docs",
        header: t("finance.refunds.col.refundCn", "Refund / CN"),
        cell: ({ row }) => (
          <div dir="ltr" className="font-mono text-xs text-muted-foreground w-fit">
            {row.original.refundNumber ?? "—"}
            {row.original.creditNoteNumber ? (
              <span className="block">{row.original.creditNoteNumber}</span>
            ) : null}
          </div>
        ),
      },
      {
        id: "actions",
        header: t("finance.refunds.col.action", "Action"),
        cell: ({ row }) =>
          row.original.status === "approved" ? (
            <PermissionGuard permission="refunds.process">
              <Button
                size="sm"
                disabled={processMutation.isPending}
                onClick={() => processMutation.mutate(row.original)}
              >
                <Play className="size-3.5 rtl:rotate-180" aria-hidden="true" />
                {t("finance.refunds.processBtn", "Process")}
              </Button>
            </PermissionGuard>
          ) : null,
      },
    ],
    [t, processMutation],
  );

  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  return (
    <ProtectedRoute permission="refunds.view" screenCode="SCR-REF-01">
      <div className="space-y-6">
        <PageHeader
          title={t("finance.refunds.title", "Refunds")}
          description={t(
            "finance.refunds.description",
            "Tracked refund requests, approvals, and credit note reversals. Cash refunds require an open cash shift.",
          )}
          actions={
            <div className="flex gap-2">
              <PermissionGuard permission="refunds.approve">
                <Button asChild size="sm" variant="outline">
                  <Link to="/refunds/approvals">
                    {t("finance.refunds.approvalQueueBtn", "Approval Queue")}
                  </Link>
                </Button>
              </PermissionGuard>
              <PermissionGuard permission="refunds.export">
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
            </div>
          }
        />

        <Select value={status} onValueChange={setStatus}>
          <SelectTrigger className="w-48">
            <SelectValue placeholder={t("finance.refunds.statusPlaceholder", "Status")} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("finance.common.allStatuses", "All statuses")}</SelectItem>
            <SelectItem value="pending_approval">
              {t("finance.status.pending_approval", "Pending Approval")}
            </SelectItem>
            <SelectItem value="approved">
              {t("finance.refunds.status.approvedReady", "Approved (Ready)")}
            </SelectItem>
            <SelectItem value="processed">{t("finance.status.processed", "Processed")}</SelectItem>
            <SelectItem value="rejected">{t("finance.status.rejected", "Rejected")}</SelectItem>
          </SelectContent>
        </Select>

        <DataTable
          columns={columns}
          data={query.data?.items ?? []}
          isLoading={query.isPending}
          emptyMessage={t("finance.refunds.empty", "No refund requests found.")}
        />
      </div>
    </ProtectedRoute>
  );
}
