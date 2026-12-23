import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, GitMerge } from "lucide-react";
import { APP_NAME } from "@/config/app";
import { ProtectedRoute } from "@/components/auth/permission-guard";
import { EmptyState } from "@/components/shared/empty-state";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  MemberMergeDialog,
  type MergeCandidateItem,
} from "@/features/members/components/member-merge-dialog";
import { potentialDuplicatesQueryOptions } from "@/features/members/queries";
import { useI18n } from "@/lib/i18n";

export const Route = createFileRoute("/_app/members/duplicates")({
  head: () => ({ meta: [{ title: `Duplicate Resolution · ${APP_NAME}` }] }),
  component: MemberDuplicatesPage,
});

function MemberDuplicatesPage() {
  const { t } = useI18n();
  const q = useQuery(potentialDuplicatesQueryOptions);
  const [activeGroup, setActiveGroup] = React.useState<MergeCandidateItem[] | null>(null);

  return (
    <ProtectedRoute permission="members.merge" screenCode="SCR-MEM-06">
      <div className="space-y-6">
        <PageHeader
          title={t("members.duplicates", "Duplicate Detection & Merge")}
          description="Review potential duplicate member groups and merge transactionally without losing subscriptions, payments, or attendance."
          actions={
            <Button variant="outline" size="sm" asChild>
              <Link to="/members">
                <ArrowLeft className="size-4 rtl:rotate-180" />
                {t("common.back", "Back")}
              </Link>
            </Button>
          }
        />

        {q.isLoading ? (
          <Skeleton className="h-48 w-full" />
        ) : q.error ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : (q.data?.groups ?? []).length === 0 ? (
          <EmptyState
            icon={GitMerge}
            title="No duplicate groups detected"
            description="No active members share the same national ID, normalized phone, or email."
          />
        ) : (
          <div className="space-y-4">
            {(q.data?.groups ?? []).map((group) => (
              <Card key={`${group.reason}-${group.key}`}>
                <CardHeader className="flex flex-row items-center justify-between gap-2 pb-3">
                  <div className="space-y-1">
                    <CardTitle className="text-base">
                      Matched on <Badge variant="secondary">{group.reason}</Badge>
                    </CardTitle>
                    <p className="font-mono text-xs text-muted-foreground">{group.key}</p>
                  </div>
                  <Button size="sm" onClick={() => setActiveGroup(group.members)}>
                    <GitMerge className="size-4" />
                    Review & Merge
                  </Button>
                </CardHeader>
                <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {group.members.map((m) => (
                    <div key={m.id} className="rounded-md border p-3 text-sm">
                      <Link to="/members/$memberId" params={{ memberId: m.id }} className="font-medium hover:underline">
                        {m.fullName}
                      </Link>
                      <p className="font-mono text-xs text-muted-foreground">{m.memberNumber}</p>
                      <p className="mt-1 text-xs">
                        Subs: {m.subscriptionsCount} · Payments: {m.paymentsCount} · Attendance: {m.attendanceCount}
                      </p>
                    </div>
                  ))}
                </CardContent>
              </Card>
            ))}
          </div>
        )}

        {activeGroup ? (
          <MemberMergeDialog
            open={Boolean(activeGroup)}
            onOpenChange={(open) => { if (!open) setActiveGroup(null); }}
            candidates={activeGroup}
          />
        ) : null}
      </div>
    </ProtectedRoute>
  );
}
