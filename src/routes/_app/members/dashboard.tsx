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
import { useI18n } from "@/lib/i18n";

export const Route = createFileRoute("/_app/members/dashboard")({
  head: () => ({ meta: [{ title: `Members Dashboard · ${APP_NAME}` }] }),
  component: MembersDashboardPage,
});

function MembersDashboardPage() {
  const { t } = useI18n();
  const q = useQuery(membersDashboardQueryOptions);

  return (
    <ProtectedRoute permission="members.view" screenCode="SCR-MEM-05">
      <div className="space-y-6">
        <PageHeader
          title={t("members.dashboard", "Members Dashboard")}
          description="Overview of member profiles, lifecycle statuses, expiring documents, and branch distribution."
          actions={
            <div className="flex gap-2">
              <Button variant="outline" size="sm" asChild>
                <Link to="/members">View All Members</Link>
              </Button>
              <PermissionGuard permission="members.create">
                <Button size="sm" asChild>
                  <Link to="/members/new">
                    <Plus className="size-4" />
                    {t("members.register", "Register Member")}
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
          <ErrorState error={q.error ?? new Error("Failed to load summary")} onRetry={() => void q.refetch()} />
        ) : (
          <>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Card>
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <CardTitle className="text-sm font-medium">Total Members</CardTitle>
                  <Users className="size-4 text-muted-foreground" />
                </CardHeader>
                <CardContent>
                  <div className="text-2xl font-bold">{q.data.total}</div>
                  <p className="text-xs text-muted-foreground">{q.data.archived} archived</p>
                </CardContent>
              </Card>
              <Card>
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <CardTitle className="text-sm font-medium">Active Profiles</CardTitle>
                  <UserCheck className="size-4 text-emerald-600" />
                </CardHeader>
                <CardContent>
                  <div className="text-2xl font-bold">{q.data.active}</div>
                  <p className="text-xs text-muted-foreground">{q.data.pending} pending · {q.data.inactive} inactive</p>
                </CardContent>
              </Card>
              <Card>
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <CardTitle className="text-sm font-medium">New This Month</CardTitle>
                  <UserPlus className="size-4 text-primary" />
                </CardHeader>
                <CardContent>
                  <div className="text-2xl font-bold">{q.data.newThisMonth}</div>
                  <p className="text-xs text-muted-foreground">Independent of subscriptions</p>
                </CardContent>
              </Card>
              <Card>
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <CardTitle className="text-sm font-medium">Restricted / Alerts</CardTitle>
                  <FileWarning className="size-4 text-amber-600" />
                </CardHeader>
                <CardContent>
                  <div className="text-2xl font-bold">{q.data.suspended + q.data.blocked}</div>
                  <p className="text-xs text-muted-foreground">{q.data.expiringDocuments} documents expiring (30d)</p>
                </CardContent>
              </Card>
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              <Card>
                <CardHeader><CardTitle className="text-base">Members by Registration Branch</CardTitle></CardHeader>
                <CardContent className="space-y-3">
                  {q.data.byBranch.length === 0 ? (
                    <p className="text-sm text-muted-foreground">No members yet.</p>
                  ) : (
                    q.data.byBranch.map((b) => {
                      const pct = q.data.total > 0 ? Math.round((b.count / q.data.total) * 100) : 0;
                      return (
                        <div key={b.branchId ?? "none"} className="space-y-1">
                          <div className="flex justify-between text-sm">
                            <span>{b.branchName}</span>
                            <span className="font-mono text-xs">{b.count} ({pct}%)</span>
                          </div>
                          <Progress value={pct} />
                        </div>
                      );
                    })
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader><CardTitle className="text-base">Status Breakdown</CardTitle></CardHeader>
                <CardContent className="space-y-2 text-sm">
                  {[
                    ["Active", q.data.active],
                    ["Pending", q.data.pending],
                    ["Inactive", q.data.inactive],
                    ["Suspended", q.data.suspended],
                    ["Blocked", q.data.blocked],
                    ["Archived", q.data.archived],
                  ].map(([label, count]) => (
                    <div key={String(label)} className="flex items-center justify-between border-b py-1.5 last:border-0">
                      <span className="flex items-center gap-2">
                        {label === "Blocked" || label === "Suspended" ? (
                          <UserX className="size-3.5 text-destructive" />
                        ) : null}
                        {label}
                      </span>
                      <span className="font-mono font-medium">{count}</span>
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
