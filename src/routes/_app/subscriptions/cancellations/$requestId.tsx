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
import { useI18n } from "@/lib/i18n";
import { getErrorMessage } from "@/lib/errors";
import { membershipKeys } from "@/lib/query-keys";
import { completeCancellationFn, decideCancellationFn } from "@/server/functions/cancellations";
import { refundPaymentFn } from "@/server/functions/payments";

export const Route = createFileRoute("/_app/subscriptions/cancellations/$requestId")({
  head: () => ({ meta: [{ title: `Cancellation Approval · ${APP_NAME}` }] }),
  component: CancellationApprovalPage,
});

function CancellationApprovalPage() {
  const { t } = useI18n();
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
      toast.success(`Cancellation updated to ${res.status}`);
      await invalidate();
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const refundMutation = useMutation({
    mutationFn: refundPaymentFn,
    onSuccess: async (res) => {
      toast.success(
        res.status === "approval_requested"
          ? "Refund approval requested"
          : "Refund request approved and ready to process",
      );
      await invalidate();
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const completeMutation = useMutation({
    mutationFn: completeCancellationFn,
    onSuccess: async () => {
      toast.success("Cancellation completed and entitlements revoked");
      await invalidate();
    },
    onError: (err) => toast.error(getErrorMessage(err)),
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
            <CardTitle className="text-base">Request & Refund Context</CardTitle>
            <CardDescription>Policy mode: {c.refundPolicyUsed.replace(/_/g, " ")}</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 text-sm sm:grid-cols-2">
            <div><span className="text-muted-foreground">Status:</span> <Badge className="capitalize">{c.status.replace(/_/g, " ")}</Badge></div>
            <div><span className="text-muted-foreground">Type:</span> <span className="capitalize">{c.cancellationType.replace(/_/g, " ")}</span></div>
            <div><span className="text-muted-foreground">Refundable Remaining:</span> {c.refundableRemaining} {c.currencyCode}</div>
            <div><span className="text-muted-foreground">Suggested Refund:</span> {c.suggestedRefundAmount ?? "Manual entry"} {c.suggestedRefundAmount ? c.currencyCode : ""}</div>
            <div><span className="text-muted-foreground">Requested By:</span> {c.requestedByName}</div>
            <div><span className="text-muted-foreground">Approved By:</span> {c.approvedByName ?? "—"}</div>
            <div className="sm:col-span-2"><span className="text-muted-foreground">Reason:</span> {c.cancellationReason}</div>
          </CardContent>
        </Card>

        {c.status === "requested" || c.status === "under_review" ? (
          <Card>
            <CardHeader><CardTitle className="text-base">Approval Decision</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={refundRequired} onChange={(e) => setRefundRequired(e.target.checked)} />
                Refund required
              </label>
              {refundRequired ? (
                <div className="max-w-xs space-y-1.5">
                  <Label>Approved Refund Amount ({c.currencyCode})</Label>
                  <Input type="number" step="0.01" min="0" value={refundAmount} onChange={(e) => setRefundAmount(e.target.value)} />
                </div>
              ) : null}
              <div className="space-y-1.5">
                <Label>Decision Reason</Label>
                <Textarea value={reason} onChange={(e) => setReason(e.target.value)} />
              </div>
              <div className="flex gap-2">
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
                    Approve Cancellation
                  </Button>
                </PermissionGuard>
                <PermissionGuard permission="subscription_cancellations.reject">
                  <Button
                    variant="destructive"
                    disabled={decideMutation.isPending}
                    onClick={() =>
                      decideMutation.mutate({
                        data: { cancellationId: requestId, decision: "reject", reason: reason.trim() || "Rejected" },
                      })
                    }
                  >
                    Reject
                  </Button>
                </PermissionGuard>
              </div>
            </CardContent>
          </Card>
        ) : null}

        {c.status === "refund_pending" && c.completedPaymentId ? (
          <Card>
            <CardHeader><CardTitle className="text-base">Pending Refund Settlement</CardTitle></CardHeader>
            <CardContent className="flex items-center justify-between gap-4">
              <div className="text-sm">
                Payment <span className="font-mono">{c.completedPaymentNumber}</span> requires refund of{" "}
                <strong>{c.refundAmount} {c.currencyCode}</strong> before cancellation can complete.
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
                  Process Refund
                </Button>
              </PermissionGuard>
            </CardContent>
          </Card>
        ) : null}

        {c.status === "cancellation_pending" ? (
          <Card>
            <CardHeader><CardTitle className="text-base">Finalize Cancellation</CardTitle></CardHeader>
            <CardContent>
              <PermissionGuard permission="subscription_cancellations.complete">
                <Button
                  disabled={completeMutation.isPending}
                  onClick={() => completeMutation.mutate({ data: { cancellationId: requestId } })}
                >
                  Complete Cancellation
                </Button>
              </PermissionGuard>
            </CardContent>
          </Card>
        ) : null}
      </div>
    </ProtectedRoute>
  );
}
