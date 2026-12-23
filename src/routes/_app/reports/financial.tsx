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
import { downloadCsvFile } from "@/features/finance/components/csv-download";
import { financialReportQueryOptions } from "@/features/finance/queries";
import { getErrorMessage } from "@/lib/errors";
import { exportFinancialReportCsvFn } from "@/server/functions/financial-reports";

export const Route = createFileRoute("/_app/reports/financial")({
  head: () => ({ meta: [{ title: `Financial Reports · ${APP_NAME}` }] }),
  component: FinancialReportsPage,
});

const REPORT_TYPES = [
  { value: "daily_payments", label: "Daily Payments" },
  { value: "monthly_payments", label: "Monthly Payments" },
  { value: "payment_methods", label: "Payment Methods" },
  { value: "branch_revenue", label: "Branch Revenue" },
  { value: "employee_collections", label: "Employee Collections" },
  { value: "refunds", label: "Refunds" },
  { value: "cash_shift_performance", label: "Cash Shift Performance" },
  { value: "cash_discrepancies", label: "Cash Discrepancies" },
  { value: "discount_usage", label: "Discount Usage" },
  { value: "pending_bank_transfers", label: "Pending Bank Transfers" },
] as const;

type ReportKey = (typeof REPORT_TYPES)[number]["value"];

function FinancialReportsPage() {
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

  const exportMutation = useMutation({
    mutationFn: () =>
      exportFinancialReportCsvFn({
        data: { reportType, dateFrom: dateFrom || undefined, dateTo: dateTo || undefined },
      }),
    onSuccess: (res) => { downloadCsvFile(res.fileName, res.csv); toast.success("Report exported."); },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  return (
    <ProtectedRoute permission="financial_reports.view" screenCode="SCR-FIN-01">
      <div className="space-y-6">
        <PageHeader
          title="Financial Reports"
          description="Branch-scoped financial analytics with authorized formula-safe CSV exports."
          actions={
            <PermissionGuard permission="financial_reports.export">
              <Button size="sm" variant="outline" disabled={exportMutation.isPending} onClick={() => exportMutation.mutate()}>
                <Download className="size-4" aria-hidden="true" />
                Export CSV
              </Button>
            </PermissionGuard>
          }
        />

        <div className="flex flex-wrap items-end gap-3 rounded-lg border bg-card p-3">
          <div className="space-y-1">
            <Label className="text-xs">Report</Label>
            <Select value={reportType} onValueChange={(v) => setReportType(v as ReportKey)}>
              <SelectTrigger className="w-64"><SelectValue /></SelectTrigger>
              <SelectContent>
                {REPORT_TYPES.map((r) => (
                  <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="rpt-from" className="text-xs">From</Label>
            <Input id="rpt-from" type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className="w-40" />
          </div>
          <div className="space-y-1">
            <Label htmlFor="rpt-to" className="text-xs">To</Label>
            <Input id="rpt-to" type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className="w-40" />
          </div>
        </div>

        <Card>
          <CardHeader><CardTitle className="text-base">{query.data?.title ?? "Report"}</CardTitle></CardHeader>
          <CardContent>
            {query.isPending || !query.data ? (
              <Skeleton className="h-48 w-full" />
            ) : query.data.rows.length === 0 ? (
              <p className="text-sm text-muted-foreground">No records for the selected filters.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm border-collapse">
                  <thead>
                    <tr className="border-b text-xs uppercase text-muted-foreground">
                      {query.data.columns.map((c) => <th key={c} className="py-2 px-3 text-start">{c}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {query.data.rows.map((row, idx) => (
                      <tr key={idx} className="border-b hover:bg-muted/30">
                        {row.map((cell, ci) => <td key={ci} className="py-2 px-3 font-mono text-xs">{cell}</td>)}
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
