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
import { getErrorMessage } from "@/lib/errors";
import { financeKeys } from "@/lib/query-keys";
import { retryFinancialIntegrationFn } from "@/server/functions/financial-integrations";

export const Route = createFileRoute("/_app/settings/financial-integrations")({
  head: () => ({ meta: [{ title: `E-Invoice Integrations · ${APP_NAME}` }] }),
  component: FinancialIntegrationsPage,
});

function FinancialIntegrationsPage() {
  const qc = useQueryClient();
  const query = useQuery(financialIntegrationsQueryOptions);

  const retryMutation = useMutation({
    mutationFn: (integrationId: string) => retryFinancialIntegrationFn({ data: { integrationId } }),
    onSuccess: async (res) => {
      toast.info(res.message);
      await qc.invalidateQueries({ queryKey: financeKeys.integrations() });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  if (query.isPending) return <Skeleton className="h-64 w-full" />;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  const data = query.data;

  return (
    <ProtectedRoute permission="financial_integrations.view" screenCode="SCR-FIN-03">
      <div className="space-y-6">
        <PageHeader
          title="E-Invoice Integrations & Outbox"
          description="Readiness queue for external tax/e-invoicing providers and reliable domain event delivery."
        />

        <Alert>
          <Info className="size-4" />
          <AlertTitle>Integration-Ready Mode (V1)</AlertTitle>
          <AlertDescription>
            Provider: <span className="font-mono">{data.providerCode}</span> · Live Connected: <strong>{data.isLiveEnabled ? "Yes" : "No"}</strong>. No live Egyptian e-invoicing (ETA) submission or regulatory compliance is claimed in version 1.
          </AlertDescription>
        </Alert>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">External Invoice & Credit Note Queue</CardTitle>
            <CardDescription>{data.records.length} record(s)</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {data.records.length === 0 ? (
              <p className="text-sm text-muted-foreground">No external integration records yet.</p>
            ) : (
              data.records.map((r) => (
                <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-sm">
                  <div>
                    <p className="font-mono text-xs font-medium">{r.documentNumber} ({r.documentType})</p>
                    <p className="text-xs text-muted-foreground">{r.providerCode} · Attempts: {r.attemptCount}</p>
                    {r.lastErrorMessage ? <p className="text-xs text-destructive">{r.lastErrorMessage}</p> : null}
                  </div>
                  <div className="flex items-center gap-2">
                    <FinanceStatusBadge status={r.submissionStatus} />
                    <PermissionGuard permission="financial_integrations.retry">
                      <Button size="sm" variant="outline" disabled={retryMutation.isPending} onClick={() => retryMutation.mutate(r.id)}>
                        <RefreshCw className="size-3.5" aria-hidden="true" />
                        Retry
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
            <CardTitle className="text-base">Integration Outbox Events</CardTitle>
            <CardDescription>{data.outboxEvents.length} event(s)</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {data.outboxEvents.length === 0 ? (
              <p className="text-sm text-muted-foreground">No outbox events queued yet.</p>
            ) : (
              data.outboxEvents.map((e) => (
                <div key={e.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-sm">
                  <div>
                    <p className="font-mono text-xs font-medium">{e.eventType}</p>
                    <p className="text-xs text-muted-foreground">{e.aggregateType} · {new Date(e.createdAt).toLocaleString()}</p>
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
