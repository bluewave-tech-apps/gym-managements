import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  Activity,
  AlertTriangle,
  CalendarClock,
  Ban,
  Snowflake,
  Ticket,
  Plus,
} from "lucide-react";
import { APP_NAME } from "@/config/app";
import { PermissionGuard, ProtectedRoute } from "@/components/auth/permission-guard";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { subscriptionsDashboardQueryOptions } from "@/features/subscriptions/queries";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import { formatLocaleNumber } from "@/lib/i18n-utils";

export const Route = createFileRoute("/_app/subscriptions/dashboard")({
  head: () => ({ meta: [{ title: `Subscriptions Dashboard · ${APP_NAME}` }] }),
  component: SubscriptionsDashboardPage,
});

function SubscriptionsDashboardPage() {
  const { t, locale } = useI18n();
  useDocumentTitle("subscriptions.dashboard.title");
  const query = useQuery(subscriptionsDashboardQueryOptions());

  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  const kpis = query.data
    ? [
        { key: "active", label: t("subscriptions.dashboard.kpi.active"), value: query.data.active, icon: Activity, to: "/subscriptions" as const },
        { key: "scheduled", label: t("subscriptions.dashboard.kpi.scheduled"), value: query.data.scheduled, icon: CalendarClock, to: "/subscriptions" as const },
        { key: "frozen", label: t("subscriptions.dashboard.kpi.frozen"), value: query.data.frozen, icon: Snowflake, to: "/subscriptions/freezes" as const },
        { key: "expiringSoon", label: t("subscriptions.dashboard.kpi.expiringSoon"), value: query.data.expiringSoon, icon: AlertTriangle, to: "/subscriptions" as const },
        { key: "pendingPayment", label: t("subscriptions.dashboard.kpi.pendingPayment"), value: query.data.pendingPayment, icon: Activity, to: "/subscriptions" as const },
        { key: "pendingApproval", label: t("subscriptions.dashboard.kpi.pendingApproval"), value: query.data.pendingApproval, icon: AlertTriangle, to: "/approvals" as const },
        { key: "pendingFreezes", label: t("subscriptions.dashboard.kpi.pendingFreezes"), value: query.data.pendingFreezes, icon: Snowflake, to: "/subscriptions/freezes" as const },
        { key: "pendingCancellations", label: t("subscriptions.dashboard.kpi.pendingCancellations"), value: query.data.pendingCancellations, icon: Ban, to: "/subscriptions/cancellations" as const },
        { key: "issuedGuestPasses", label: t("subscriptions.dashboard.kpi.issuedGuestPasses"), value: query.data.issuedGuestPasses, icon: Ticket, to: "/subscriptions/guest-passes" as const },
      ]
    : [];

  return (
    <ProtectedRoute permission="subscriptions.view" screenCode="SCR-SUB-00">
      <div className="space-y-6">
        <PageHeader
          title={t("subscriptions.dashboard.title")}
          description={t("subscriptions.dashboard.subtitle")}
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <Button asChild variant="outline" size="sm"><Link to="/subscriptions">{t("subscriptions.title")}</Link></Button>
              <Button asChild variant="outline" size="sm"><Link to="/subscriptions/freezes">{t("subscriptions.freezes.title")}</Link></Button>
              <Button asChild variant="outline" size="sm"><Link to="/subscriptions/cancellations">{t("subscriptions.cancellations.title")}</Link></Button>
              <Button asChild variant="outline" size="sm"><Link to="/subscriptions/guest-passes">{t("subscriptions.guestPasses.title")}</Link></Button>
              <PermissionGuard permission="subscriptions.create">
                <Button asChild size="sm">
                  <Link to="/subscriptions/new"><Plus className="size-4" aria-hidden="true" />{t("subscriptions.new")}</Link>
                </Button>
              </PermissionGuard>
            </div>
          }
        />

        {query.isPending ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-28 w-full" />)}
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {kpis.map((item) => (
              <Link key={item.key} to={item.to} className="block transition-opacity hover:opacity-90">
                <Card>
                  <CardHeader className="flex flex-row items-center justify-between pb-2">
                    <CardTitle className="text-sm font-medium text-muted-foreground">{item.label}</CardTitle>
                    <item.icon className="size-4 text-muted-foreground" aria-hidden="true" />
                  </CardHeader>
                  <CardContent>
                    <div className="text-3xl font-semibold tracking-tight">{formatLocaleNumber(item.value, locale)}</div>
                  </CardContent>
                </Card>
              </Link>
            ))}
          </div>
        )}
      </div>
    </ProtectedRoute>
  );
}
