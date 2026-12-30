import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { PermissionGuard, ProtectedRoute } from "@/components/auth/permission-guard";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { freezeDetailsQueryOptions } from "@/features/subscriptions/queries";
import { useI18n } from "@/lib/i18n";
import { getErrorMessage } from "@/lib/errors";
import { membershipKeys } from "@/lib/query-keys";
import { cancelFreezeFn, decideFreezeFn } from "@/server/functions/freezes";

export const Route = createFileRoute("/_app/subscriptions/freezes/$freezeId")({
  head: () => ({ meta: [{ title: `Freeze Details · ${APP_NAME}` }] }),
  component: FreezeDetailPage,
});

function FreezeDetailPage() {
  const { t } = useI18n();
  const { freezeId } = Route.useParams();
  const queryClient = useQueryClient();
  const query = useQuery(freezeDetailsQueryOptions(freezeId));
  const [reason, setReason] = React.useState("");

  const invalidate = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: membershipKeys.subscriptions.all() }),
      queryClient.invalidateQueries({ queryKey: membershipKeys.subscriptions.freezeDetail(freezeId) }),
    ]);
  };

  const decideMutation = useMutation({
    mutationFn: decideFreezeFn,
    onSuccess: async (res) => {
      toast.success(`Freeze request ${res.status}`);
      await invalidate();
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const cancelMutation = useMutation({
    mutationFn: cancelFreezeFn,
    onSuccess: async () => {
      toast.success("Freeze request cancelled");
      await invalidate();
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  if (query.isPending) return <Skeleton className="h-64 w-full" />;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  const f = query.data;

  return (
    <ProtectedRoute permission="freezes.view" screenCode="SCR-FRZ-02">
      <div className="space-y-6">
        <PageHeader
          title={`${t("subscriptions.freezes.detail")} — ${f.subscription.subscriptionNumber}`}
          description={`${f.subscription.memberName} · ${f.branch.name}`}
          actions={
            <Button asChild variant="outline" size="sm">
              <Link to="/subscriptions/freezes"><ArrowLeft className="size-4 rtl:rotate-180" aria-hidden="true" />{t("subscriptions.freezes.title")}</Link>
            </Button>
          }
        />

        <Card>
          <CardHeader><CardTitle className="text-base">Freeze Summary</CardTitle></CardHeader>
          <CardContent className="grid gap-3 text-sm sm:grid-cols-2">
            <div><span className="text-muted-foreground">Status:</span> <Badge className="capitalize">{f.status}</Badge></div>
            <div><span className="text-muted-foreground">Dates:</span> {f.startDate} → {f.endDate} ({f.plannedDays} days)</div>
            <div><span className="text-muted-foreground">Plan:</span> {f.subscription.planName}</div>
            <div><span className="text-muted-foreground">Requested by:</span> {f.requestedByName}</div>
            <div className="sm:col-span-2"><span className="text-muted-foreground">Reason:</span> {f.reason}</div>
            {f.rejectedReason ? (
              <div className="sm:col-span-2 text-destructive">Rejected reason: {f.rejectedReason}</div>
            ) : null}
          </CardContent>
        </Card>

        {f.status === "pending" || f.status === "approved" ? (
          <Card>
            <CardHeader><CardTitle className="text-base">Workflow Actions</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-1.5">
                <Label>Decision / Cancellation Note</Label>
                <Textarea value={reason} onChange={(e) => setReason(e.target.value)} />
              </div>
              <div className="flex flex-wrap gap-2">
                {f.status === "pending" ? (
                  <>
                    <PermissionGuard permission="freezes.approve">
                      <Button
                        disabled={decideMutation.isPending}
                        onClick={() => decideMutation.mutate({ data: { freezeId, decision: "approve", reason: reason.trim() || undefined } })}
                      >
                        Approve Freeze
                      </Button>
                    </PermissionGuard>
                    <PermissionGuard permission="freezes.reject">
                      <Button
                        variant="destructive"
                        disabled={decideMutation.isPending}
                        onClick={() => decideMutation.mutate({ data: { freezeId, decision: "reject", reason: reason.trim() || "Rejected" } })}
                      >
                        Reject Freeze
                      </Button>
                    </PermissionGuard>
                  </>
                ) : null}
                <PermissionGuard permission="freezes.cancel">
                  <Button
                    variant="outline"
                    disabled={reason.trim().length < 3 || cancelMutation.isPending}
                    onClick={() => cancelMutation.mutate({ data: { freezeId, reason: reason.trim() } })}
                  >
                    Cancel Request
                  </Button>
                </PermissionGuard>
              </div>
            </CardContent>
          </Card>
        ) : null}
      </div>
    </ProtectedRoute>
  );
}
