import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { PermissionGuard, ProtectedRoute } from "@/components/auth/permission-guard";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useAuthorization } from "@/hooks/use-permission";
import { getErrorMessage } from "@/lib/errors";
import { membershipKeys } from "@/lib/query-keys";
import { listNotificationsFn } from "@/server/functions/notifications";
import {
  getExpiringSubscriptionsReportFn,
  getFinancialSummaryReportFn,
  getMembershipDashboardFn,
} from "@/server/functions/reports";
import { runLifecycleTickFn } from "@/server/functions/subscriptions";

export const Route = createFileRoute("/_app/reports/memberships")({
  head: () => ({ meta: [{ title: `Membership Reports · ${APP_NAME}` }] }),
  component: MembershipReportsPage,
});

function MembershipReportsPage() {
  const auth = useAuthorization();
  const queryClient = useQueryClient();

  const dashQuery = useQuery({
    queryKey: membershipKeys.reports.dashboard(),
    queryFn: () => getMembershipDashboardFn({ data: {} }),
  });

  const finQuery = useQuery({
    queryKey: membershipKeys.reports.financial({}),
    queryFn: () => getFinancialSummaryReportFn({ data: {} }),
    enabled: auth.hasPermission("payments.view"),
  });

  const expQuery = useQuery({
    queryKey: membershipKeys.reports.expiring({}),
    queryFn: () => getExpiringSubscriptionsReportFn({ data: {} }),
    enabled: auth.hasPermission("subscriptions.view"),
  });

  const notifQuery = useQuery({
    queryKey: membershipKeys.notifications.list({}),
    queryFn: () => listNotificationsFn({ data: { page: 1, pageSize: 20 } }),
  });

  const tickMutation = useMutation({
    mutationFn: () => runLifecycleTickFn(),
    onSuccess: async (res) => {
      toast.success(`Lifecycle tick complete: ${JSON.stringify(res)}`);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: membershipKeys.reports.all() }),
        queryClient.invalidateQueries({ queryKey: membershipKeys.notifications.all() }),
        queryClient.invalidateQueries({ queryKey: membershipKeys.subscriptions.all() }),
      ]);
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const d = dashQuery.data;

  return (
    <ProtectedRoute permission="membership_reports.view" screenCode="SCR-RPT-01">
      <div className="space-y-6">
        <PageHeader
          title="Membership Reports"
          description="Live branch-scoped KPIs, expiring memberships, financial summaries, and deduplicated notification queue."
          actions={
            <PermissionGuard permission="settings.manage">
              <Button
                size="sm"
                variant="outline"
                disabled={tickMutation.isPending}
                onClick={() => tickMutation.mutate()}
              >
                <RefreshCw className="size-4" aria-hidden="true" />
                Run Lifecycle Tick
              </Button>
            </PermissionGuard>
          }
        />

        {d ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card><CardHeader className="pb-2"><CardTitle className="text-sm text-muted-foreground">Active Members</CardTitle></CardHeader><CardContent className="text-2xl font-bold">{d.activeMembers}</CardContent></Card>
            <Card><CardHeader className="pb-2"><CardTitle className="text-sm text-muted-foreground">Active Subscriptions</CardTitle></CardHeader><CardContent className="text-2xl font-bold">{d.activeSubscriptions}</CardContent></Card>
            <Card><CardHeader className="pb-2"><CardTitle className="text-sm text-muted-foreground">Scheduled / Frozen</CardTitle></CardHeader><CardContent className="text-2xl font-bold">{d.scheduledSubscriptions} / {d.frozenSubscriptions}</CardContent></Card>
            <Card><CardHeader className="pb-2"><CardTitle className="text-sm text-muted-foreground">Expiring ({d.expiringSoonWindowDays}d)</CardTitle></CardHeader><CardContent className="text-2xl font-bold">{d.expiringSoonSubscriptions}</CardContent></Card>
            <Card><CardHeader className="pb-2"><CardTitle className="text-sm text-muted-foreground">Today&apos;s Check-Ins</CardTitle></CardHeader><CardContent className="text-2xl font-bold">{d.todayCheckIns}</CardContent></Card>
            <Card><CardHeader className="pb-2"><CardTitle className="text-sm text-muted-foreground">Denied Attempts Today</CardTitle></CardHeader><CardContent className="text-2xl font-bold text-destructive">{d.deniedAttemptsToday}</CardContent></Card>
            <Card><CardHeader className="pb-2"><CardTitle className="text-sm text-muted-foreground">Expired Subscriptions</CardTitle></CardHeader><CardContent className="text-2xl font-bold">{d.expiredSubscriptions}</CardContent></Card>
            {d.canViewPayments ? (
              <Card><CardHeader className="pb-2"><CardTitle className="text-sm text-muted-foreground">Pending Verifications</CardTitle></CardHeader><CardContent className="text-2xl font-bold">{d.pendingVerifications}</CardContent></Card>
            ) : null}
          </div>
        ) : null}

        {finQuery.data ? (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Financial Summary</CardTitle>
              <CardDescription>Gated by `payments.view` permission.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-3 text-sm">
              <div><span className="text-muted-foreground">Gross Revenue:</span> <strong className="font-mono">{finQuery.data.grossRevenue}</strong> ({finQuery.data.completedPaymentsCount} payments)</div>
              <div><span className="text-muted-foreground">Refunded:</span> <strong className="font-mono text-destructive">{finQuery.data.totalRefunded}</strong> ({finQuery.data.refundCount} refunds)</div>
              <div><span className="text-muted-foreground">Net Revenue:</span> <strong className="font-mono">{finQuery.data.netRevenue}</strong></div>
            </CardContent>
          </Card>
        ) : null}

        {expQuery.data ? (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Expiring Soon ({expQuery.data.length})</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {expQuery.data.length === 0 ? (
                <p className="text-sm text-muted-foreground">No subscriptions expiring in this window.</p>
              ) : (
                expQuery.data.map((s) => (
                  <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-sm">
                    <div>
                      <Link
                        to="/subscriptions/$subscriptionId"
                        params={{ subscriptionId: s.id }}
                        className="font-medium text-primary hover:underline"
                      >
                        {s.memberName} — {s.planName}
                      </Link>
                      <p className="text-xs text-muted-foreground">{s.branchName} · {s.primaryPhone ?? "No phone"}</p>
                    </div>
                    <Badge variant="outline">Ends {s.endDate}</Badge>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        ) : null}

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Deduplicated Notifications Log</CardTitle>
            <CardDescription>Protected by UNIQUE (organization_id, dedupe_key).</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {(notifQuery.data?.items ?? []).length === 0 ? (
              <p className="text-sm text-muted-foreground">No notifications queued yet.</p>
            ) : (
              notifQuery.data!.items.map((n) => (
                <div key={n.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-sm">
                  <div>
                    <span className="font-mono text-xs font-medium">{n.definitionCode}</span>
                    <p className="text-xs text-muted-foreground truncate max-w-md">{n.dedupeKey}</p>
                  </div>
                  <Badge variant="secondary" className="capitalize">{n.status}</Badge>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>
    </ProtectedRoute>
  );
}
