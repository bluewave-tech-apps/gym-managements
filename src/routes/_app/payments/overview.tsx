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
import { FinanceStatusBadge } from "@/features/finance/components/status-badges";
import { financeOverviewQueryOptions } from "@/features/finance/queries";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import { formatLocaleCurrency, formatLocaleNumber } from "@/lib/i18n-utils";

export const Route = createFileRoute("/_app/payments/overview")({
  head: () => ({ meta: [{ title: `Finance Overview · ${APP_NAME}` }] }),
  component: FinanceOverviewPage,
});

function FinanceOverviewPage() {
  const { t, locale } = useI18n();
  useDocumentTitle("payments.overview.title");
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
            <Label htmlFor="ov-from" className="text-xs">
              {t("payments.overview.from")}
            </Label>
            <Input
              id="ov-from"
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="w-40"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="ov-to" className="text-xs">
              {t("payments.overview.to")}
            </Label>
            <Input
              id="ov-to"
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="w-40"
            />
          </div>
        </div>

        {query.isPending || !data ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {Array.from({ length: 8 }).map((_, i) => (
              <Skeleton key={i} className="h-28" />
            ))}
          </div>
        ) : (
          <>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <StatCard
                stat={{
                  id: "total",
                  label: t("payments.overview.stat.totalCollected"),
                  value: formatLocaleCurrency(data.totalPaymentsToday, data.currencyCode, locale),
                  delta: t("payments.overview.stat.selectedRange"),
                  deltaTone: "neutral",
                }}
              />
              <StatCard
                stat={{
                  id: "cash",
                  label: t("payments.overview.stat.cashPayments"),
                  value: formatLocaleCurrency(data.totalCashPayments, data.currencyCode, locale),
                  delta: t("payments.overview.stat.drawerCollections"),
                  deltaTone: "positive",
                }}
              />
              <StatCard
                stat={{
                  id: "bank",
                  label: t("payments.overview.stat.bankTransfers"),
                  value: formatLocaleCurrency(data.totalBankTransfers, data.currencyCode, locale),
                  delta: t("payments.overview.stat.verifiedTransfers"),
                  deltaTone: "positive",
                }}
              />
              <StatCard
                stat={{
                  id: "net",
                  label: t("payments.overview.stat.netCollected"),
                  value: formatLocaleCurrency(data.netCollectedAmount, data.currencyCode, locale),
                  delta: t("payments.overview.stat.grossMinusRefunds"),
                  deltaTone: "positive",
                }}
              />
              <StatCard
                stat={{
                  id: "refunds",
                  label: t("payments.overview.stat.totalRefunds"),
                  value: formatLocaleCurrency(data.totalRefunds, data.currencyCode, locale),
                  delta: t("payments.overview.stat.processedCount", {
                    count: formatLocaleNumber(data.refundsCount, locale),
                  }),
                  deltaTone: data.refundsCount > 0 ? "negative" : "neutral",
                }}
              />
              <StatCard
                stat={{
                  id: "pending",
                  label: t("payments.overview.stat.pendingTransfers"),
                  value: formatLocaleNumber(data.pendingBankTransfersCount, locale),
                  delta: t("payments.overview.stat.awaitingVerification"),
                  deltaTone: data.pendingBankTransfersCount > 0 ? "negative" : "neutral",
                }}
              />
              <StatCard
                stat={{
                  id: "shifts",
                  label: t("payments.overview.stat.activeShifts"),
                  value: formatLocaleNumber(data.activeCashShiftsCount, locale),
                  delta: t("payments.overview.stat.activeRegistersCount", {
                    count: formatLocaleNumber(data.openCashRegistersCount, locale),
                  }),
                  deltaTone: "neutral",
                }}
              />
              <StatCard
                stat={{
                  id: "recon",
                  label: t("payments.overview.stat.pendingShifts"),
                  value: formatLocaleNumber(data.shiftsAwaitingReconciliationCount, locale),
                  delta: t("payments.overview.stat.discrepanciesCount", {
                    count: formatLocaleNumber(data.cashDiscrepanciesCount, locale),
                  }),
                  deltaTone: data.cashDiscrepanciesCount > 0 ? "negative" : "neutral",
                }}
              />
            </div>

            <div className="grid gap-4 lg:grid-cols-3">
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">{t("payments.overview.recentPayments")}</CardTitle>
                  <CardDescription>{t("payments.overview.recentPaymentsDesc")}</CardDescription>
                </CardHeader>
                <CardContent className="space-y-2">
                  {data.recentPayments.length === 0 ? (
                    <p className="text-sm text-muted-foreground">
                      {t("payments.overview.noPayments")}
                    </p>
                  ) : (
                    data.recentPayments.map((p) => (
                      <Link
                        key={p.id}
                        to="/payments/$paymentId"
                        params={{ paymentId: p.id }}
                        className="flex items-center justify-between gap-2 rounded-md border p-2.5 text-sm hover:bg-muted/50"
                      >
                        <div className="min-w-0">
                          <p
                            className="font-mono text-xs font-medium text-primary truncate"
                            dir="ltr"
                          >
                            {p.paymentNumber}
                          </p>
                          <p className="text-xs text-muted-foreground truncate">
                            {p.memberName} · {p.methodName}
                          </p>
                        </div>
                        <div className="text-end space-y-1 shrink-0">
                          <span
                            className="font-mono tabular-nums whitespace-nowrap text-xs block"
                            dir="ltr"
                          >
                            {formatLocaleCurrency(p.amount, p.currencyCode, locale)}
                          </span>
                          <FinanceStatusBadge status={p.status} />
                        </div>
                      </Link>
                    ))
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-base">{t("payments.overview.recentInvoices")}</CardTitle>
                  <CardDescription>{t("payments.overview.recentInvoicesDesc")}</CardDescription>
                </CardHeader>
                <CardContent className="space-y-2">
                  {data.recentInvoices.length === 0 ? (
                    <p className="text-sm text-muted-foreground">
                      {t("payments.overview.noInvoices")}
                    </p>
                  ) : (
                    data.recentInvoices.map((i) => (
                      <Link
                        key={i.id}
                        to="/invoices/$invoiceId"
                        params={{ invoiceId: i.id }}
                        className="flex items-center justify-between gap-2 rounded-md border p-2.5 text-sm hover:bg-muted/50"
                      >
                        <div className="min-w-0">
                          <p
                            className="font-mono text-xs font-medium text-primary truncate"
                            dir="ltr"
                          >
                            {i.invoiceNumber}
                          </p>
                          <p className="text-xs text-muted-foreground truncate">{i.memberName}</p>
                        </div>
                        <div className="text-end space-y-1 shrink-0">
                          <span
                            className="font-mono tabular-nums whitespace-nowrap text-xs block"
                            dir="ltr"
                          >
                            {formatLocaleCurrency(i.totalAmount, i.currencyCode, locale)}
                          </span>
                          <FinanceStatusBadge status={i.status} />
                        </div>
                      </Link>
                    ))
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-base">{t("payments.overview.recentRefunds")}</CardTitle>
                  <CardDescription>{t("payments.overview.recentRefundsDesc")}</CardDescription>
                </CardHeader>
                <CardContent className="space-y-2">
                  {data.recentRefunds.length === 0 ? (
                    <p className="text-sm text-muted-foreground">
                      {t("payments.overview.noRefunds")}
                    </p>
                  ) : (
                    data.recentRefunds.map((r) => (
                      <Link
                        key={r.id}
                        to="/refunds"
                        className="flex items-center justify-between gap-2 rounded-md border p-2.5 text-sm hover:bg-muted/50"
                      >
                        <div className="min-w-0">
                          <p
                            className="font-mono text-xs font-medium text-primary truncate"
                            dir="ltr"
                          >
                            {r.requestNumber}
                          </p>
                          <p className="text-xs text-muted-foreground truncate">{r.memberName}</p>
                        </div>
                        <div className="text-end space-y-1 shrink-0">
                          <span
                            className="font-mono tabular-nums whitespace-nowrap text-xs block"
                            dir="ltr"
                          >
                            {formatLocaleCurrency(r.requestedAmount, r.currencyCode, locale)}
                          </span>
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
