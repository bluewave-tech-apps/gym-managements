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
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { cancellationDetailsQueryOptions } from "@/features/subscriptions/queries";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import { formatStatusLabel } from "@/lib/i18n/index";
import { formatLocaleCurrency, getLocalizedErrorMessage } from "@/lib/i18n-utils";
import { membershipKeys } from "@/lib/query-keys";
import { completeCancellationFn, decideCancellationFn } from "@/server/functions/cancellations";
import { refundPaymentFn } from "@/server/functions/payments";

export const Route = createFileRoute("/_app/subscriptions/cancellations/$requestId")({
  head: () => ({ meta: [{ title: `Cancellation Approval · ${APP_NAME}` }] }),
  component: CancellationApprovalPage,
});

function CancellationApprovalPage() {
  const { t, locale } = useI18n();
  useDocumentTitle("subscriptions.cancellations.approvalTitle");
  const { requestId } = Route.useParams();
  const queryClient = useQueryClient();
  const query = useQuery(cancellationDetailsQueryOptions(requestId));

  const [refundRequired, setRefundRequired] = React.useState(false);
  const [refundAmount, setRefundAmount] = React.useState("");
  const [reason, setReason] = React.useState("");

  React.useEffect(() => {
    if (query.data) {
      setRefundRequired(query.data.refundRequired);
      setRefundAmount(query.data.refundAmount ?? query.data.suggestedRefundAmount ?? "0.00");
    }
  }, [query.data]);

  const invalidate = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: membershipKeys.subscriptions.all() }),
      queryClient.invalidateQueries({ queryKey: membershipKeys.payments.all() }),
      queryClient.invalidateQueries({ queryKey: membershipKeys.subscriptions.cancellationDetail(requestId) }),
    ]);
  };

  const decideMutation = useMutation({
    mutationFn: decideCancellationFn,
    onSuccess: async (res) => {
      toast.success(
        t("subscriptions.toast.cancellationUpdated", {
          status: formatStatusLabel(res.status, locale, "subscriptions.status"),
        }),
      );
      await invalidate();
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  const refundMutation = useMutation({
    mutationFn: refundPaymentFn,
    onSuccess: async (res) => {
      toast.success(
        res.status === "approval_requested"
          ? t("subscriptions.toast.refundApprovalRequested")
          : t("subscriptions.toast.refundApproved"),
      );
      await invalidate();
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  const completeMutation = useMutation({
    mutationFn: completeCancellationFn,
    onSuccess: async () => {
      toast.success(t("subscriptions.toast.cancellationCompleted"));
      await invalidate();
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  if (query.isPending) return <Skeleton className="h-64 w-full" />;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  const c = query.data;

  return (
    <ProtectedRoute permission="subscription_cancellations.view" screenCode="SCR-CAN-02">
      <div className="space-y-6">
        <PageHeader
          title={`${t("subscriptions.cancellations.detail")} — ${c.subscription.subscriptionNumber}`}
          description={`${c.subscription.memberName} · ${c.branch.name}`}
          actions={
            <Button asChild variant="outline" size="sm">
              <Link to="/subscriptions/cancellations"><ArrowLeft className="size-4 rtl:rotate-180" aria-hidden="true" />{t("subscriptions.cancellations.title")}</Link>
            </Button>
          }
        />

        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("subscriptions.cancellations.contextTitle")}</CardTitle>
            <CardDescription>
              {t("subscriptions.cancellations.policyMode", {
                mode: formatStatusLabel(c.refundPolicyUsed, locale, "subscriptions.refundPolicy"),
              })}
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 text-sm sm:grid-cols-2">
            <div>
              <span className="text-muted-foreground">{t("subscriptions.col.status")}:</span>{" "}
              <Badge>{formatStatusLabel(c.status, locale, "subscriptions.status")}</Badge>
            </div>
            <div>
              <span className="text-muted-foreground">{t("subscriptions.col.type")}:</span>{" "}
              <span>{formatStatusLabel(c.cancellationType, locale, "subscriptions.type")}</span>
            </div>
            <div>
              <span className="text-muted-foreground">{t("subscriptions.cancellations.refundableRemaining")}</span>{" "}
              <span dir="ltr" className="font-mono">
                {formatLocaleCurrency(c.refundableRemaining, c.currencyCode, locale)}
              </span>
            </div>
            <div>
              <span className="text-muted-foreground">{t("subscriptions.cancellations.suggestedRefund")}</span>{" "}
              {c.suggestedRefundAmount ? (
                <span dir="ltr" className="font-mono">
                  {formatLocaleCurrency(c.suggestedRefundAmount, c.currencyCode, locale)}
                </span>
              ) : (
                t("subscriptions.cancellations.manualEntry")
              )}
            </div>
            <div>
              <span className="text-muted-foreground">{t("subscriptions.cancellations.requestedBy")}</span>{" "}
              {c.requestedByName}
            </div>
            <div>
              <span className="text-muted-foreground">{t("subscriptions.cancellations.approvedBy")}</span>{" "}
              {c.approvedByName ?? "—"}
            </div>
            <div className="sm:col-span-2">
              <span className="text-muted-foreground">{t("subscriptions.col.reason")}:</span>{" "}
              {c.cancellationReason}
            </div>
          </CardContent>
        </Card>

        {c.status === "requested" || c.status === "under_review" ? (
          <Card>
            <CardHeader><CardTitle className="text-base">{t("subscriptions.cancellations.approvalDecision")}</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={refundRequired} onChange={(e) => setRefundRequired(e.target.checked)} />
                {t("subscriptions.cancellations.refundRequired")}
              </label>
              {refundRequired ? (
                <div className="max-w-xs space-y-1.5">
                  <Label>{t("subscriptions.cancellations.approvedRefundAmount", { currency: c.currencyCode })}</Label>
                  <Input type="number" dir="ltr" step="0.01" min="0" value={refundAmount} onChange={(e) => setRefundAmount(e.target.value)} />
                </div>
              ) : null}
              <div className="space-y-1.5">
                <Label>{t("subscriptions.cancellations.decisionReason")}</Label>
                <Textarea value={reason} onChange={(e) => setReason(e.target.value)} />
              </div>
              <div className="flex flex-wrap gap-2">
                <PermissionGuard permission="subscription_cancellations.approve">
                  <Button
                    disabled={decideMutation.isPending}
                    onClick={() =>
                      decideMutation.mutate({
                        data: {
                          cancellationId: requestId,
                          decision: "approve",
                          refundRequired,
                          refundAmount: refundRequired ? Number(refundAmount) : 0,
                          reason: reason.trim() || undefined,
                        },
                      })
                    }
                  >
                    {t("subscriptions.cancellations.approveCancellation")}
                  </Button>
                </PermissionGuard>
                <PermissionGuard permission="subscription_cancellations.reject">
                  <Button
                    variant="destructive"
                    disabled={decideMutation.isPending}
                    onClick={() =>
                      decideMutation.mutate({
                        data: {
                          cancellationId: requestId,
                          decision: "reject",
                          reason: reason.trim() || t("subscriptions.cancellations.defaultRejectReason"),
                        },
                      })
                    }
                  >
                    {t("common.reject")}
                  </Button>
                </PermissionGuard>
              </div>
            </CardContent>
          </Card>
        ) : null}

        {c.status === "refund_pending" && c.completedPaymentId ? (
          <Card>
            <CardHeader><CardTitle className="text-base">{t("subscriptions.cancellations.pendingRefundTitle")}</CardTitle></CardHeader>
            <CardContent className="flex flex-wrap items-center justify-between gap-4">
              <div className="text-sm">
                {t("subscriptions.cancellations.pendingRefundBefore")}{" "}
                <span dir="ltr" className="inline-block font-mono">{c.completedPaymentNumber}</span>{" "}
                {t("subscriptions.cancellations.pendingRefundMiddle")}{" "}
                <strong dir="ltr" className="font-mono">
                  {formatLocaleCurrency(c.refundAmount ?? "0", c.currencyCode, locale)}
                </strong>{" "}
                {t("subscriptions.cancellations.pendingRefundAfter")}
              </div>
              <PermissionGuard permission="payments.refund">
                <Button
                  disabled={refundMutation.isPending}
                  onClick={() =>
                    refundMutation.mutate({
                      data: {
                        paymentId: c.completedPaymentId!,
                        amount: Number(c.refundAmount ?? 0),
                        reason: c.cancellationReason,
                        idempotencyKey: `cancel_refund:${requestId}`,
                      },
                    })
                  }
                >
                  {t("subscriptions.cancellations.processRefund")}
                </Button>
              </PermissionGuard>
            </CardContent>
          </Card>
        ) : null}

        {c.status === "cancellation_pending" ? (
          <Card>
            <CardHeader><CardTitle className="text-base">{t("subscriptions.cancellations.finalizeTitle")}</CardTitle></CardHeader>
            <CardContent>
              <PermissionGuard permission="subscription_cancellations.complete">
                <Button
                  disabled={completeMutation.isPending}
                  onClick={() => completeMutation.mutate({ data: { cancellationId: requestId } })}
                >
                  {t("subscriptions.cancellations.completeCancellation")}
                </Button>
              </PermissionGuard>
            </CardContent>
          </Card>
        ) : null}
      </div>
    </ProtectedRoute>
  );
}
