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
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import { formatStatusLabel } from "@/lib/i18n/index";
import { formatLocaleDate, formatLocaleNumber, getLocalizedErrorMessage } from "@/lib/i18n-utils";
import { membershipKeys } from "@/lib/query-keys";
import { cancelFreezeFn, decideFreezeFn } from "@/server/functions/freezes";

export const Route = createFileRoute("/_app/subscriptions/freezes/$freezeId")({
  head: () => ({ meta: [{ title: `Freeze Details · ${APP_NAME}` }] }),
  component: FreezeDetailPage,
});

function FreezeDetailPage() {
  const { t, locale, dir } = useI18n();
  useDocumentTitle("subscriptions.freezes.detail");
  const { freezeId } = Route.useParams();
  const queryClient = useQueryClient();
  const query = useQuery(freezeDetailsQueryOptions(freezeId));
  const [reason, setReason] = React.useState("");
  const arrow = dir === "rtl" ? "←" : "→";

  const invalidate = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: membershipKeys.subscriptions.all() }),
      queryClient.invalidateQueries({ queryKey: membershipKeys.subscriptions.freezeDetail(freezeId) }),
    ]);
  };

  const decideMutation = useMutation({
    mutationFn: decideFreezeFn,
    onSuccess: async (res) => {
      toast.success(
        t("subscriptions.toast.freezeUpdated", {
          status: formatStatusLabel(res.status, locale, "subscriptions.status"),
        }),
      );
      await invalidate();
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  const cancelMutation = useMutation({
    mutationFn: cancelFreezeFn,
    onSuccess: async () => {
      toast.success(t("subscriptions.toast.freezeCancelled"));
      await invalidate();
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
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
          <CardHeader><CardTitle className="text-base">{t("subscriptions.freezes.summaryTitle")}</CardTitle></CardHeader>
          <CardContent className="grid gap-3 text-sm sm:grid-cols-2">
            <div>
              <span className="text-muted-foreground">{t("subscriptions.col.status")}:</span>{" "}
              <Badge>{formatStatusLabel(f.status, locale, "subscriptions.status")}</Badge>
            </div>
            <div>
              <span className="text-muted-foreground">{t("subscriptions.col.dates")}:</span>{" "}
              {formatLocaleDate(f.startDate, locale)} {arrow} {formatLocaleDate(f.endDate, locale)}{" "}
              ({t("subscriptions.freezes.daysCount", { days: formatLocaleNumber(f.plannedDays, locale) })})
            </div>
            <div>
              <span className="text-muted-foreground">{t("subscriptions.col.plan")}:</span>{" "}
              {f.subscription.planName}
            </div>
            <div>
              <span className="text-muted-foreground">{t("subscriptions.freezes.requestedBy")}</span>{" "}
              {f.requestedByName}
            </div>
            <div className="sm:col-span-2">
              <span className="text-muted-foreground">{t("subscriptions.col.reason")}:</span>{" "}
              {f.reason}
            </div>
            {f.rejectedReason ? (
              <div className="sm:col-span-2 text-destructive">
                {t("subscriptions.freezes.rejectedReason", { reason: f.rejectedReason })}
              </div>
            ) : null}
          </CardContent>
        </Card>

        {f.status === "pending" || f.status === "approved" ? (
          <Card>
            <CardHeader><CardTitle className="text-base">{t("subscriptions.freezes.workflowActions")}</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-1.5">
                <Label>{t("subscriptions.freezes.decisionNote")}</Label>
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
                        {t("subscriptions.freezes.approveFreeze")}
                      </Button>
                    </PermissionGuard>
                    <PermissionGuard permission="freezes.reject">
                      <Button
                        variant="destructive"
                        disabled={decideMutation.isPending}
                        onClick={() =>
                          decideMutation.mutate({
                            data: {
                              freezeId,
                              decision: "reject",
                              reason: reason.trim() || t("subscriptions.cancellations.defaultRejectReason"),
                            },
                          })
                        }
                      >
                        {t("subscriptions.freezes.rejectFreeze")}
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
                    {t("subscriptions.freezes.cancelRequest")}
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
