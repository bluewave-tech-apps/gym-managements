import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { FileWarning, Plus, UserCheck, UserPlus, Users, UserX } from "lucide-react";
import { APP_NAME } from "@/config/app";
import { PermissionGuard, ProtectedRoute } from "@/components/auth/permission-guard";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { membersDashboardQueryOptions } from "@/features/members/queries";
import { MembersTourMenu } from "@/features/members/onboarding/members-tour-menu";
import { MEMBERS_TOURS } from "@/features/members/onboarding/members-tours";
import { useModuleTour } from "@/components/onboarding/use-module-tour";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import { formatLocaleNumber } from "@/lib/i18n-utils";

export const Route = createFileRoute("/_app/members/dashboard")({
  head: () => ({ meta: [{ title: `Members Dashboard · ${APP_NAME}` }] }),
  component: MembersDashboardPage,
});

function MembersDashboardPage() {
  const { t, locale } = useI18n();
  useDocumentTitle("members.dashboard");
  const q = useQuery(membersDashboardQueryOptions);
  const tour = useModuleTour({
    definition: MEMBERS_TOURS["members-dashboard"],
    ready: !q.isLoading,
  });

  return (
    <ProtectedRoute permission="members.view" screenCode="SCR-MEM-05">
      <div className="space-y-6">
        <PageHeader
          title={t("members.dashboard")}
          description={t("members.dashboard.description")}
          actions={
            <div className="flex gap-2" data-tour="members-dash-actions">
              <MembersTourMenu
                currentTourId="members-dashboard"
                userId={tour.userId}
                onStartCurrent={() => tour.startTour({ startIndex: 0 })}
              />
              <Button variant="outline" size="sm" asChild>
                <Link to="/members">{t("members.dashboard.viewAll")}</Link>
              </Button>
              <PermissionGuard permission="members.create">
                <Button size="sm" asChild>
                  <Link to="/members/new">
                    <Plus className="size-4" />
                    {t("members.register")}
                  </Link>
                </Button>
              </PermissionGuard>
            </div>
          }
        />

        {q.isLoading ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-28 w-full" />
            ))}
          </div>
        ) : q.error || !q.data ? (
          <ErrorState
            error={q.error ?? new Error(t("members.dashboard.loadError"))}
            onRetry={() => void q.refetch()}
          />
        ) : (
          <>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" data-tour="members-dash-kpis">
              <Card>
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <CardTitle className="text-sm font-medium">
                    {t("members.dashboard.totalMembers")}
                  </CardTitle>
                  <Users className="size-4 text-muted-foreground" />
                </CardHeader>
                <CardContent>
                  <div className="text-2xl font-bold">{formatLocaleNumber(q.data.total, locale)}</div>
                  <p className="text-xs text-muted-foreground">
                    {t("members.dashboard.archivedCount", {
                      count: formatLocaleNumber(q.data.archived, locale),
                    })}
                  </p>
                </CardContent>
              </Card>
              <Card>
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <CardTitle className="text-sm font-medium">
                    {t("members.dashboard.activeProfiles")}
                  </CardTitle>
                  <UserCheck className="size-4 text-emerald-600" />
                </CardHeader>
                <CardContent>
                  <div className="text-2xl font-bold">{formatLocaleNumber(q.data.active, locale)}</div>
                  <p className="text-xs text-muted-foreground">
                    {t("members.dashboard.pendingInactive", {
                      pending: formatLocaleNumber(q.data.pending, locale),
                      inactive: formatLocaleNumber(q.data.inactive, locale),
                    })}
                  </p>
                </CardContent>
              </Card>
              <Card>
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <CardTitle className="text-sm font-medium">
                    {t("members.dashboard.newThisMonth")}
                  </CardTitle>
                  <UserPlus className="size-4 text-primary" />
                </CardHeader>
                <CardContent>
                  <div className="text-2xl font-bold">
                    {formatLocaleNumber(q.data.newThisMonth, locale)}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {t("members.dashboard.independentHint")}
                  </p>
                </CardContent>
              </Card>
              <Card>
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <CardTitle className="text-sm font-medium">
                    {t("members.dashboard.restrictedAlerts")}
                  </CardTitle>
                  <FileWarning className="size-4 text-amber-600" />
                </CardHeader>
                <CardContent>
                  <div className="text-2xl font-bold">
                    {formatLocaleNumber(q.data.suspended + q.data.blocked, locale)}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {t("members.dashboard.expiringDocs", {
                      count: formatLocaleNumber(q.data.expiringDocuments, locale),
                    })}
                  </p>
                </CardContent>
              </Card>
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              <Card data-tour="members-dash-branches">
                <CardHeader>
                  <CardTitle className="text-base">{t("members.dashboard.byBranch")}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  {q.data.byBranch.length === 0 ? (
                    <p className="text-sm text-muted-foreground">
                      {t("members.dashboard.noMembers")}
                    </p>
                  ) : (
                    q.data.byBranch.map((b) => {
                      const pct = q.data.total > 0 ? Math.round((b.count / q.data.total) * 100) : 0;
                      return (
                        <div key={b.branchId ?? "none"} className="space-y-1">
                          <div className="flex justify-between text-sm">
                            <span>{b.branchName}</span>
                            <span className="font-mono text-xs" dir="ltr">
                              {formatLocaleNumber(b.count, locale)} ({pct}%)
                            </span>
                          </div>
                          <Progress value={pct} />
                        </div>
                      );
                    })
                  )}
                </CardContent>
              </Card>

              <Card data-tour="members-dash-statuses">
                <CardHeader>
                  <CardTitle className="text-base">
                    {t("members.dashboard.statusBreakdown")}
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-2 text-sm">
                  {(
                    [
                      ["active", q.data.active],
                      ["pending", q.data.pending],
                      ["inactive", q.data.inactive],
                      ["suspended", q.data.suspended],
                      ["blocked", q.data.blocked],
                      ["archived", q.data.archived],
                    ] as const
                  ).map(([statusKey, count]) => (
                    <div
                      key={statusKey}
                      className="flex items-center justify-between border-b py-1.5 last:border-0"
                    >
                      <span className="flex items-center gap-2">
                        {statusKey === "blocked" || statusKey === "suspended" ? (
                          <UserX className="size-3.5 text-destructive" />
                        ) : null}
                        {t(`members.status.${statusKey}`)}
                      </span>
                      <span className="font-mono font-medium" dir="ltr">
                        {formatLocaleNumber(count, locale)}
                      </span>
                    </div>
                  ))}
                </CardContent>
              </Card>
            </div>
          </>
        )}
      </div>
    </ProtectedRoute>
  );
}
