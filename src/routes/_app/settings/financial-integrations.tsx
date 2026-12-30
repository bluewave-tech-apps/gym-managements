import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Info, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { PermissionGuard, ProtectedRoute } from "@/components/auth/permission-guard";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { FinanceStatusBadge } from "@/features/finance/components/status-badges";
import { financialIntegrationsQueryOptions } from "@/features/finance/queries";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import {
  formatLocaleDateTime,
  formatLocaleNumber,
  formatStatusLabel,
  getLocalizedErrorMessage,
} from "@/lib/i18n-utils";
import { financeKeys } from "@/lib/query-keys";
import { retryFinancialIntegrationFn } from "@/server/functions/financial-integrations";

export const Route = createFileRoute("/_app/settings/financial-integrations")({
  head: () => ({ meta: [{ title: `E-Invoice Integrations · ${APP_NAME}` }] }),
  component: FinancialIntegrationsPage,
});

function FinancialIntegrationsPage() {
  const { t, locale } = useI18n();
  useDocumentTitle("finance.integrations.pageTitle", "E-Invoice Integrations");

  const qc = useQueryClient();
  const query = useQuery(financialIntegrationsQueryOptions);

  const retryMutation = useMutation({
    mutationFn: (integrationId: string) => retryFinancialIntegrationFn({ data: { integrationId } }),
    onSuccess: async (res) => {
      toast.info(res.message);
      await qc.invalidateQueries({ queryKey: financeKeys.integrations() });
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  if (query.isPending) return <Skeleton className="h-64 w-full" />;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  const data = query.data;

  return (
    <ProtectedRoute permission="financial_integrations.view" screenCode="SCR-FIN-03">
      <div className="space-y-6">
        <PageHeader
          title={t("finance.integrations.title", "E-Invoice Integrations & Outbox")}
          description={t(
            "finance.integrations.description",
            "Readiness queue for external tax/e-invoicing providers and reliable domain event delivery.",
          )}
        />

        <Alert>
          <Info className="size-4" />
          <AlertTitle>
            {t("finance.integrations.alertTitle", "Integration-Ready Mode (V1)")}
          </AlertTitle>
          <AlertDescription>
            {t("finance.integrations.alertProvider", "Provider:")}{" "}
            <span dir="ltr" className="font-mono">
              {data.providerCode}
            </span>{" "}
            · {t("finance.integrations.alertLive", "Live Connected:")}{" "}
            <strong>
              {data.isLiveEnabled
                ? t("finance.common.yes", "Yes")
                : t("finance.common.no", "No")}
            </strong>
            .{" "}
            {t(
              "finance.integrations.alertBody",
              "No live Egyptian e-invoicing (ETA) submission or regulatory compliance is claimed in version 1.",
            )}
          </AlertDescription>
        </Alert>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              {t("finance.integrations.queueTitle", "External Invoice & Credit Note Queue")}
            </CardTitle>
            <CardDescription>
              {t(
                "finance.integrations.recordCount",
                { count: formatLocaleNumber(data.records.length, locale) },
                `${data.records.length} record(s)`,
              )}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {data.records.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                {t("finance.integrations.queueEmpty", "No external integration records yet.")}
              </p>
            ) : (
              data.records.map((r) => (
                <div
                  key={r.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-sm"
                >
                  <div>
                    <p className="font-mono text-xs font-medium">
                      <span dir="ltr">{r.documentNumber}</span> (
                      {formatStatusLabel(r.documentType, locale, "finance.integrations.docType")})
                    </p>
                    <p className="text-xs text-muted-foreground">
                      <span dir="ltr">{r.providerCode}</span> ·{" "}
                      {t(
                        "finance.integrations.attempts",
                        { count: formatLocaleNumber(r.attemptCount, locale) },
                        `Attempts: ${r.attemptCount}`,
                      )}
                    </p>
                    {r.lastErrorMessage ? (
                      <p className="text-xs text-destructive">{r.lastErrorMessage}</p>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-2">
                    <FinanceStatusBadge status={r.submissionStatus} />
                    <PermissionGuard permission="financial_integrations.retry">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={retryMutation.isPending}
                        onClick={() => retryMutation.mutate(r.id)}
                      >
                        <RefreshCw className="size-3.5" aria-hidden="true" />
                        {t("finance.integrations.retryBtn", "Retry")}
                      </Button>
                    </PermissionGuard>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              {t("finance.integrations.outboxTitle", "Integration Outbox Events")}
            </CardTitle>
            <CardDescription>
              {t(
                "finance.integrations.eventCount",
                { count: formatLocaleNumber(data.outboxEvents.length, locale) },
                `${data.outboxEvents.length} event(s)`,
              )}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {data.outboxEvents.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                {t("finance.integrations.outboxEmpty", "No outbox events queued yet.")}
              </p>
            ) : (
              data.outboxEvents.map((e) => (
                <div
                  key={e.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-sm"
                >
                  <div>
                    <p dir="ltr" className="font-mono text-xs font-medium w-fit">
                      {e.eventType}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      <span dir="ltr">{e.aggregateType}</span> ·{" "}
                      {formatLocaleDateTime(e.createdAt, locale)}
                    </p>
                  </div>
                  <FinanceStatusBadge status={e.status} />
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>
    </ProtectedRoute>
  );
}
