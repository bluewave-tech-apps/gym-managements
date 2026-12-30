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
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useAuthorization } from "@/hooks/use-permission";
import { useI18n } from "@/lib/i18n";
import {
  formatLocaleDate,
  formatLocaleNumber,
  formatStatusLabel,
  getLocalizedErrorMessage,
} from "@/lib/i18n-utils";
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
  const { t, locale } = useI18n();
  useDocumentTitle("plans.reports.title");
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
      toast.success(
        t("plans.reports.lifecycleTickSuccess", { details: JSON.stringify(res) }),
      );
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: membershipKeys.reports.all() }),
        queryClient.invalidateQueries({ queryKey: membershipKeys.notifications.all() }),
        queryClient.invalidateQueries({ queryKey: membershipKeys.subscriptions.all() }),
      ]);
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  const d = dashQuery.data;
  const formatAmount = (val: string) =>
    formatLocaleNumber(val, locale, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });

  return (
    <ProtectedRoute permission="membership_reports.view" screenCode="SCR-RPT-01">
      <div className="space-y-6">
        <PageHeader
          title={t("plans.reports.title")}
          description={t("plans.reports.subtitle")}
          actions={
            <PermissionGuard permission="settings.manage">
              <Button
                size="sm"
                variant="outline"
                disabled={tickMutation.isPending}
                onClick={() => tickMutation.mutate()}
              >
                <RefreshCw className="size-4" aria-hidden="true" />
                {t("plans.reports.runLifecycleTick")}
              </Button>
            </PermissionGuard>
          }
        />

        {d ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm text-muted-foreground">
                  {t("plans.reports.kpi.activeMembers")}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-2xl font-bold" dir="ltr">
                {formatLocaleNumber(d.activeMembers, locale)}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm text-muted-foreground">
                  {t("plans.reports.kpi.activeSubscriptions")}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-2xl font-bold" dir="ltr">
                {formatLocaleNumber(d.activeSubscriptions, locale)}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm text-muted-foreground">
                  {t("plans.reports.kpi.scheduledFrozen")}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-2xl font-bold" dir="ltr">
                {formatLocaleNumber(d.scheduledSubscriptions, locale)} /{" "}
                {formatLocaleNumber(d.frozenSubscriptions, locale)}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm text-muted-foreground">
                  {t("plans.reports.kpi.expiringSoon", {
                    days: formatLocaleNumber(d.expiringSoonWindowDays, locale),
                  })}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-2xl font-bold" dir="ltr">
                {formatLocaleNumber(d.expiringSoonSubscriptions, locale)}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm text-muted-foreground">
                  {t("plans.reports.kpi.todayCheckIns")}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-2xl font-bold" dir="ltr">
                {formatLocaleNumber(d.todayCheckIns, locale)}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm text-muted-foreground">
                  {t("plans.reports.kpi.deniedAttempts")}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-2xl font-bold text-destructive" dir="ltr">
                {formatLocaleNumber(d.deniedAttemptsToday, locale)}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm text-muted-foreground">
                  {t("plans.reports.kpi.expiredSubscriptions")}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-2xl font-bold" dir="ltr">
                {formatLocaleNumber(d.expiredSubscriptions, locale)}
              </CardContent>
            </Card>
            {d.canViewPayments ? (
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm text-muted-foreground">
                    {t("plans.reports.kpi.pendingVerifications")}
                  </CardTitle>
                </CardHeader>
                <CardContent className="text-2xl font-bold" dir="ltr">
                  {formatLocaleNumber(d.pendingVerifications, locale)}
                </CardContent>
              </Card>
            ) : null}
          </div>
        ) : null}

        {finQuery.data ? (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t("plans.reports.financial.title")}</CardTitle>
              <CardDescription>{t("plans.reports.financial.description")}</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-3 text-sm">
              <div>
                <span className="text-muted-foreground">
                  {t("plans.reports.financial.grossRevenue")}
                </span>{" "}
                <strong className="font-mono inline-block" dir="ltr">
                  {formatAmount(finQuery.data.grossRevenue)}
                </strong>{" "}
                {t("plans.reports.financial.paymentsCount", {
                  count: formatLocaleNumber(finQuery.data.completedPaymentsCount, locale),
                })}
              </div>
              <div>
                <span className="text-muted-foreground">
                  {t("plans.reports.financial.refunded")}
                </span>{" "}
                <strong className="font-mono text-destructive inline-block" dir="ltr">
                  {formatAmount(finQuery.data.totalRefunded)}
                </strong>{" "}
                {t("plans.reports.financial.refundsCount", {
                  count: formatLocaleNumber(finQuery.data.refundCount, locale),
                })}
              </div>
              <div>
                <span className="text-muted-foreground">
                  {t("plans.reports.financial.netRevenue")}
                </span>{" "}
                <strong className="font-mono inline-block" dir="ltr">
                  {formatAmount(finQuery.data.netRevenue)}
                </strong>
              </div>
            </CardContent>
          </Card>
        ) : null}

        {expQuery.data ? (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                {t("plans.reports.expiring.title", {
                  count: formatLocaleNumber(expQuery.data.length, locale),
                })}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {expQuery.data.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t("plans.reports.expiring.empty")}</p>
              ) : (
                expQuery.data.map((s) => (
                  <div
                    key={s.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-sm"
                  >
                    <div>
                      <Link
                        to="/subscriptions/$subscriptionId"
                        params={{ subscriptionId: s.id }}
                        className="font-medium text-primary hover:underline"
                      >
                        {s.memberName} — {s.planName}
                      </Link>
                      <p className="text-xs text-muted-foreground">
                        {s.branchName} ·{" "}
                        {s.primaryPhone ? (
                          <span dir="ltr" className="inline-block">
                            {s.primaryPhone}
                          </span>
                        ) : (
                          t("plans.reports.expiring.noPhone")
                        )}
                      </p>
                    </div>
                    <Badge variant="outline">
                      {t("plans.reports.expiring.ends", {
                        date: formatLocaleDate(s.endDate, locale),
                      })}
                    </Badge>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        ) : null}

        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("plans.reports.notifications.title")}</CardTitle>
            <CardDescription>{t("plans.reports.notifications.description")}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {(notifQuery.data?.items ?? []).length === 0 ? (
              <p className="text-sm text-muted-foreground">
                {t("plans.reports.notifications.empty")}
              </p>
            ) : (
              notifQuery.data!.items.map((n) => (
                <div
                  key={n.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-sm"
                >
                  <div>
                    <span className="font-mono text-xs font-medium inline-block" dir="ltr">
                      {n.definitionCode}
                    </span>
                    <p
                      className="text-xs text-muted-foreground truncate max-w-md"
                      dir="ltr"
                    >
                      {n.dedupeKey}
                    </p>
                  </div>
                  <Badge variant="secondary">
                    {formatStatusLabel(n.status, locale, "plans.reports.notificationStatus")}
                  </Badge>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>
    </ProtectedRoute>
  );
}
