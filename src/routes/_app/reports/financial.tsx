import * as React from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Download } from "lucide-react";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { PermissionGuard, ProtectedRoute } from "@/components/auth/permission-guard";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { downloadCsvFile, localizeCsvHeaders } from "@/features/finance/components/csv-download";
import { financialReportQueryOptions } from "@/features/finance/queries";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import { getLocalizedErrorMessage } from "@/lib/i18n-utils";
import { exportFinancialReportCsvFn } from "@/server/functions/financial-reports";

export const Route = createFileRoute("/_app/reports/financial")({
  head: () => ({ meta: [{ title: `Financial Reports · ${APP_NAME}` }] }),
  component: FinancialReportsPage,
});

const REPORT_TYPES = [
  "daily_payments",
  "monthly_payments",
  "payment_methods",
  "branch_revenue",
  "employee_collections",
  "refunds",
  "cash_shift_performance",
  "cash_discrepancies",
  "discount_usage",
  "pending_bank_transfers",
] as const;

type ReportKey = (typeof REPORT_TYPES)[number];

const REPORT_LABEL_MAP: Record<ReportKey, { key: string; fallback: string }> = {
  daily_payments: { key: "finance.reports.type.daily_payments", fallback: "Daily Payments" },
  monthly_payments: { key: "finance.reports.type.monthly_payments", fallback: "Monthly Payments" },
  payment_methods: { key: "finance.reports.type.payment_methods", fallback: "Payment Methods" },
  branch_revenue: { key: "finance.reports.type.branch_revenue", fallback: "Branch Revenue" },
  employee_collections: {
    key: "finance.reports.type.employee_collections",
    fallback: "Employee Collections",
  },
  refunds: { key: "finance.reports.type.refunds", fallback: "Refunds" },
  cash_shift_performance: {
    key: "finance.reports.type.cash_shift_performance",
    fallback: "Cash Shift Performance",
  },
  cash_discrepancies: {
    key: "finance.reports.type.cash_discrepancies",
    fallback: "Cash Discrepancies",
  },
  discount_usage: { key: "finance.reports.type.discount_usage", fallback: "Discount Usage" },
  pending_bank_transfers: {
    key: "finance.reports.type.pending_bank_transfers",
    fallback: "Pending Bank Transfers",
  },
};

const REPORT_COLUMN_KEY_MAP: Record<string, string> = {
  Period: "finance.reports.col.period",
  Currency: "finance.reports.col.currency",
  "Payments Count": "finance.reports.col.paymentsCount",
  "Total Amount": "finance.reports.col.totalAmount",
  "Payment Method": "finance.reports.col.paymentMethod",
  Count: "finance.reports.col.count",
  "Gross Collected": "finance.reports.col.grossCollected",
  Branch: "finance.reports.col.branch",
  "Gross Revenue": "finance.reports.col.grossRevenue",
  Employee: "finance.reports.col.employee",
  "Payments Recorded": "finance.reports.col.paymentsRecorded",
  "Total Collected": "finance.reports.col.totalCollected",
  "Refund #": "finance.reports.col.refundNumber",
  "Payment #": "finance.reports.col.paymentNumber",
  Amount: "finance.reports.col.amount",
  Reason: "finance.reports.col.reason",
  "Processed By": "finance.reports.col.processedBy",
  Date: "finance.reports.col.date",
  "Shift #": "finance.reports.col.shiftNumber",
  Register: "finance.reports.col.register",
  Opening: "finance.reports.col.opening",
  Expected: "finance.reports.col.expected",
  Actual: "finance.reports.col.actual",
  Difference: "finance.reports.col.difference",
  Variance: "finance.reports.col.variance",
  Status: "finance.reports.col.status",
  Member: "finance.reports.col.member",
  Code: "finance.reports.col.code",
  "Discount Name": "finance.reports.col.discountName",
  Type: "finance.reports.col.type",
  Reference: "finance.reports.col.reference",
  Bank: "finance.reports.col.bank",
  "Recorded By": "finance.reports.col.recordedBy",
  "Submitted At": "finance.reports.col.submittedAt",
};

function FinancialReportsPage() {
  const { t, locale } = useI18n();
  useDocumentTitle("finance.reports.title", "Financial Reports");

  const [reportType, setReportType] = React.useState<ReportKey>("daily_payments");
  const [dateFrom, setDateFrom] = React.useState("");
  const [dateTo, setDateTo] = React.useState("");

  const query = useQuery(
    financialReportQueryOptions({
      reportType,
      dateFrom: dateFrom || undefined,
      dateTo: dateTo || undefined,
    }),
  );

  const translateColumn = React.useCallback(
    (col: string) => {
      const key = REPORT_COLUMN_KEY_MAP[col];
      return key ? t(key, col) : col;
    },
    [t],
  );

  const exportMutation = useMutation({
    mutationFn: () =>
      exportFinancialReportCsvFn({
        data: { reportType, dateFrom: dateFrom || undefined, dateTo: dateTo || undefined },
      }),
    onSuccess: (res) => {
      const localizedCols = (query.data?.columns ?? []).map(translateColumn);
      const csv = localizedCols.length > 0 ? localizeCsvHeaders(res.csv, localizedCols) : res.csv;
      downloadCsvFile(res.fileName, csv);
      toast.success(t("finance.reports.exportedToast", "Report exported."));
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  const cardTitle = query.data
    ? t(
        `finance.reports.cardTitle.${reportType}`,
        query.data.title || t("finance.reports.defaultCardTitle", "Report"),
      )
    : t("finance.reports.defaultCardTitle", "Report");

  return (
    <ProtectedRoute permission="financial_reports.view" screenCode="SCR-FIN-01">
      <div className="space-y-6">
        <PageHeader
          title={t("finance.reports.title", "Financial Reports")}
          description={t(
            "finance.reports.description",
            "Branch-scoped financial analytics with authorized formula-safe CSV exports.",
          )}
          actions={
            <PermissionGuard permission="financial_reports.export">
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

        <div className="flex flex-wrap items-end gap-3 rounded-lg border bg-card p-3">
          <div className="space-y-1">
            <Label className="text-xs">{t("finance.reports.reportLabel", "Report")}</Label>
            <Select value={reportType} onValueChange={(v) => setReportType(v as ReportKey)}>
              <SelectTrigger className="w-64">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {REPORT_TYPES.map((r) => (
                  <SelectItem key={r} value={r}>
                    {t(REPORT_LABEL_MAP[r].key, REPORT_LABEL_MAP[r].fallback)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="rpt-from" className="text-xs">
              {t("finance.reports.fromLabel", "From")}
            </Label>
            <Input
              id="rpt-from"
              dir="ltr"
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="w-40"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="rpt-to" className="text-xs">
              {t("finance.reports.toLabel", "To")}
            </Label>
            <Input
              id="rpt-to"
              dir="ltr"
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="w-40"
            />
          </div>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">{cardTitle}</CardTitle>
          </CardHeader>
          <CardContent>
            {query.isPending || !query.data ? (
              <Skeleton className="h-48 w-full" />
            ) : query.data.rows.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                {t("finance.reports.empty", "No records for the selected filters.")}
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm border-collapse">
                  <thead>
                    <tr className="border-b text-xs uppercase text-muted-foreground">
                      {query.data.columns.map((c) => (
                        <th key={c} className="py-2 px-3 text-start">
                          {translateColumn(c)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {query.data.rows.map((row, idx) => (
                      <tr key={idx} className="border-b hover:bg-muted/30">
                        {row.map((cell, ci) => (
                          <td key={ci} className="py-2 px-3 font-mono text-xs">
                            {cell}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </ProtectedRoute>
  );
}
