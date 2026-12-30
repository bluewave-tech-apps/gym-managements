import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Plus } from "lucide-react";
import { APP_NAME } from "@/config/app";
import { PermissionGuard, ProtectedRoute } from "@/components/auth/permission-guard";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { StatCard } from "@/features/dashboard/components/stat-card";
import { MoneyDisplay } from "@/features/finance/components/money-display";
import { FinanceStatusBadge } from "@/features/finance/components/status-badges";
import { financeOverviewQueryOptions } from "@/features/finance/queries";
import { useI18n } from "@/lib/i18n";

export const Route = createFileRoute("/_app/payments/overview")({
  head: () => ({ meta: [{ title: `Finance Overview · ${APP_NAME}` }] }),
  component: FinanceOverviewPage,
});

function FinanceOverviewPage() {
  const { t } = useI18n();
  const today = new Date().toISOString().slice(0, 10);
  const [dateFrom, setDateFrom] = React.useState(today);
  const [dateTo, setDateTo] = React.useState(today);

  const query = useQuery(financeOverviewQueryOptions({ dateFrom, dateTo }));

  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  const data = query.data;

  return (
    <ProtectedRoute permission="financial_reports.view" screenCode="SCR-PAY-00">
      <div className="space-y-6">
        <PageHeader
          title={t("payments.overview.title")}
          description={t("payments.overview.subtitle")}
          actions={
            <div className="flex flex-wrap gap-2">
              <PermissionGuard permission="payments.create">
                <Button asChild size="sm">
                  <Link to="/payments/new">
                    <Plus className="size-4" aria-hidden="true" />
                    {t("payments.new")}
                  </Link>
                </Button>
              </PermissionGuard>
              <PermissionGuard permission="payments.verify_bank_transfer">
                <Button asChild variant="outline" size="sm">
                  <Link to="/payments/verifications">{t("payments.verifications.title")}</Link>
                </Button>
              </PermissionGuard>
            </div>
          }
        />

        <div className="flex flex-wrap items-end gap-3 rounded-lg border bg-card p-3">
          <div className="space-y-1">
            <Label htmlFor="ov-from" className="text-xs">From</Label>
            <Input id="ov-from" type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className="w-40" />
          </div>
          <div className="space-y-1">
            <Label htmlFor="ov-to" className="text-xs">To</Label>
            <Input id="ov-to" type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className="w-40" />
          </div>
        </div>

        {query.isPending || !data ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-28" />)}
          </div>
        ) : (
          <>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <StatCard stat={{ id: "total", label: "Total Collected", value: `${data.totalPaymentsToday} ${data.currencyCode}`, delta: "Selected date range", deltaTone: "neutral" }} />
              <StatCard stat={{ id: "cash", label: "Cash Payments", value: `${data.totalCashPayments} ${data.currencyCode}`, delta: "Drawer collections", deltaTone: "positive" }} />
              <StatCard stat={{ id: "bank", label: "Bank Transfers", value: `${data.totalBankTransfers} ${data.currencyCode}`, delta: "Verified transfers", deltaTone: "positive" }} />
              <StatCard stat={{ id: "net", label: "Net Collected", value: `${data.netCollectedAmount} ${data.currencyCode}`, delta: "Gross minus refunds", deltaTone: "positive" }} />
              <StatCard stat={{ id: "refunds", label: "Total Refunds", value: `${data.totalRefunds} ${data.currencyCode}`, delta: `${data.refundsCount} processed`, deltaTone: data.refundsCount > 0 ? "negative" : "neutral" }} />
              <StatCard stat={{ id: "pending", label: "Pending Transfers", value: String(data.pendingBankTransfersCount), delta: "Awaiting verification", deltaTone: data.pendingBankTransfersCount > 0 ? "negative" : "neutral" }} />
              <StatCard stat={{ id: "shifts", label: "Active Cash Shifts", value: String(data.activeCashShiftsCount), delta: `${data.openCashRegistersCount} active registers`, deltaTone: "neutral" }} />
              <StatCard stat={{ id: "recon", label: "Shifts Pending Review", value: String(data.shiftsAwaitingReconciliationCount), delta: `${data.cashDiscrepanciesCount} discrepancies`, deltaTone: data.cashDiscrepanciesCount > 0 ? "negative" : "neutral" }} />
            </div>

            <div className="grid gap-4 lg:grid-cols-3">
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Recent Payments</CardTitle>
                  <CardDescription>Latest recorded transactions</CardDescription>
                </CardHeader>
                <CardContent className="space-y-2">
                  {data.recentPayments.length === 0 ? (
                    <p className="text-sm text-muted-foreground">No payments yet.</p>
                  ) : (
                    data.recentPayments.map((p) => (
                      <Link
                        key={p.id}
                        to="/payments/$paymentId"
                        params={{ paymentId: p.id }}
                        className="flex items-center justify-between gap-2 rounded-md border p-2.5 text-sm hover:bg-muted/50"
                      >
                        <div className="min-w-0">
                          <p className="font-mono text-xs font-medium text-primary truncate">{p.paymentNumber}</p>
                          <p className="text-xs text-muted-foreground truncate">{p.memberName} · {p.methodName}</p>
                        </div>
                        <div className="text-end space-y-1 shrink-0">
                          <MoneyDisplay amount={p.amount} currencyCode={p.currencyCode} className="text-xs block" />
                          <FinanceStatusBadge status={p.status} />
                        </div>
                      </Link>
                    ))
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Recent Invoices</CardTitle>
                  <CardDescription>Issued official invoices</CardDescription>
                </CardHeader>
                <CardContent className="space-y-2">
                  {data.recentInvoices.length === 0 ? (
                    <p className="text-sm text-muted-foreground">No invoices issued yet.</p>
                  ) : (
                    data.recentInvoices.map((i) => (
                      <Link
                        key={i.id}
                        to="/invoices/$invoiceId"
                        params={{ invoiceId: i.id }}
                        className="flex items-center justify-between gap-2 rounded-md border p-2.5 text-sm hover:bg-muted/50"
                      >
                        <div className="min-w-0">
                          <p className="font-mono text-xs font-medium text-primary truncate">{i.invoiceNumber}</p>
                          <p className="text-xs text-muted-foreground truncate">{i.memberName}</p>
                        </div>
                        <div className="text-end space-y-1 shrink-0">
                          <MoneyDisplay amount={i.totalAmount} currencyCode={i.currencyCode} className="text-xs block" />
                          <FinanceStatusBadge status={i.status} />
                        </div>
                      </Link>
                    ))
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Recent Refund Requests</CardTitle>
                  <CardDescription>Tracked approval & reversal history</CardDescription>
                </CardHeader>
                <CardContent className="space-y-2">
                  {data.recentRefunds.length === 0 ? (
                    <p className="text-sm text-muted-foreground">No refund requests yet.</p>
                  ) : (
                    data.recentRefunds.map((r) => (
                      <Link
                        key={r.id}
                        to="/refunds"
                        className="flex items-center justify-between gap-2 rounded-md border p-2.5 text-sm hover:bg-muted/50"
                      >
                        <div className="min-w-0">
                          <p className="font-mono text-xs font-medium text-primary truncate">{r.requestNumber}</p>
                          <p className="text-xs text-muted-foreground truncate">{r.memberName}</p>
                        </div>
                        <div className="text-end space-y-1 shrink-0">
                          <MoneyDisplay amount={r.requestedAmount} currencyCode={r.currencyCode} className="text-xs block" />
                          <FinanceStatusBadge status={r.status} />
                        </div>
                      </Link>
                    ))
                  )}
                </CardContent>
              </Card>
            </div>
          </>
        )}
      </div>
    </ProtectedRoute>
  );
}
