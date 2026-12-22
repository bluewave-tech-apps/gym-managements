import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, CheckCircle2, Printer, XCircle } from "lucide-react";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { PermissionGuard, ProtectedRoute } from "@/components/auth/permission-guard";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { paymentDetailsQueryOptions } from "@/features/payments/queries";
import { getErrorMessage } from "@/lib/errors";
import { membershipKeys } from "@/lib/query-keys";
import { refundPaymentFn, verifyPaymentFn } from "@/server/functions/payments";

export const Route = createFileRoute("/_app/payments/$paymentId")({
  head: () => ({ meta: [{ title: `Payment Receipt · ${APP_NAME}` }] }),
  component: PaymentDetailPage,
});

function PaymentDetailPage() {
  const { paymentId } = Route.useParams();
  const queryClient = useQueryClient();
  const [refundOpen, setRefundOpen] = React.useState(false);
  const [refundAmount, setRefundAmount] = React.useState("");
  const [refundReason, setRefundReason] = React.useState("");
  const [refundRef, setRefundRef] = React.useState("");
  const [refundKey] = React.useState(() => crypto.randomUUID());

  const query = useQuery(paymentDetailsQueryOptions(paymentId));

  const invalidate = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: membershipKeys.payments.all() }),
      queryClient.invalidateQueries({ queryKey: membershipKeys.subscriptions.all() }),
    ]);
  };

  const verifyMutation = useMutation({
    mutationFn: verifyPaymentFn,
    onSuccess: async (res) => {
      toast.success(
        res.paymentStatus === "completed"
          ? `Payment verified — subscription is now ${res.subscriptionStatus}`
          : "Payment rejected",
      );
      await invalidate();
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const refundMutation = useMutation({
    mutationFn: refundPaymentFn,
    onSuccess: async (res) => {
      toast.success(
        res.status === "approval_requested"
          ? "Refund submitted for maker-checker approval"
          : "Refund processed",
      );
      setRefundOpen(false);
      await invalidate();
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  if (query.isPending) return <Skeleton className="h-64 w-full" />;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  const p = query.data;

  return (
    <ProtectedRoute permission="payments.view" screenCode="SCR-PAY-02">
      <div className="space-y-6 max-w-3xl">
        <PageHeader
          title={`Receipt ${p.paymentNumber}`}
          description={`${p.branch.name} · ${new Date(p.paymentDate).toLocaleString()}`}
          actions={
            <div className="flex flex-wrap items-center gap-2 print:hidden">
              <Button size="sm" variant="outline" onClick={() => window.print()}>
                <Printer className="size-4" aria-hidden="true" />
                Print Receipt
              </Button>
              <Button asChild variant="outline" size="sm">
                <Link to="/payments">
                  <ArrowLeft className="size-4" aria-hidden="true" />
                  Payments
                </Link>
              </Button>
            </div>
          }
        />

        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle>Payment Summary</CardTitle>
              <Badge className="capitalize">{p.status}</Badge>
            </div>
            <CardDescription>
              Completed payments are permanently immutable; reversals are recorded as refunds.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-2 text-sm">
            <div><span className="text-muted-foreground">Member:</span> {p.member.fullName} ({p.member.memberNumber})</div>
            <div><span className="text-muted-foreground">Subscription:</span> {p.subscription.subscriptionNumber} ({p.subscription.planName})</div>
            <div><span className="text-muted-foreground">Method:</span> {p.method.name}</div>
            <div><span className="text-muted-foreground">Reference:</span> {p.transactionReference ?? "—"}</div>
            <div><span className="text-muted-foreground">Amount:</span> <strong className="font-mono">{p.amount} {p.currencyCode}</strong></div>
            <div><span className="text-muted-foreground">Refunded:</span> <span className="font-mono">{p.refundedTotal} {p.currencyCode}</span></div>
            <div><span className="text-muted-foreground">Received by:</span> {p.receivedByName}</div>
            <div><span className="text-muted-foreground">Verified by:</span> {p.verifiedByName ?? "—"}</div>
            {p.failureReason ? (
              <div className="sm:col-span-2 text-destructive">Failure reason: {p.failureReason}</div>
            ) : null}
          </CardContent>
        </Card>

        <div className="flex flex-wrap gap-2 print:hidden">
          {p.status === "pending" ? (
            <PermissionGuard permission="payments.verify">
              <Button
                disabled={verifyMutation.isPending}
                onClick={() =>
                  verifyMutation.mutate({ data: { paymentId: p.id, decision: "confirm" } })
                }
              >
                <CheckCircle2 className="size-4" aria-hidden="true" />
                Verify & Activate Subscription
              </Button>
              <Button
                variant="destructive"
                disabled={verifyMutation.isPending}
                onClick={() =>
                  verifyMutation.mutate({
                    data: { paymentId: p.id, decision: "reject", reason: "Reference could not be verified" },
                  })
                }
              >
                <XCircle className="size-4" aria-hidden="true" />
                Reject Payment
              </Button>
            </PermissionGuard>
          ) : null}

          {p.status === "completed" && Number(p.refundableRemaining) > 0 ? (
            <PermissionGuard permission="payments.refund">
              <Button
                variant="outline"
                onClick={() => {
                  setRefundAmount(p.refundableRemaining);
                  setRefundOpen(true);
                }}
              >
                Request / Process Refund
              </Button>
            </PermissionGuard>
          ) : null}
        </div>

        {p.refunds.length > 0 ? (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Refund History (Append-Only)</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {p.refunds.map((r) => (
                <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-sm">
                  <div>
                    <span className="font-mono text-xs font-medium">{r.refundNumber}</span>
                    <p className="text-xs text-muted-foreground">{r.reason}</p>
                  </div>
                  <div className="text-right">
                    <div className="font-mono text-xs">-{r.amount} {r.currencyCode}</div>
                    <div className="text-xs text-muted-foreground">{r.processedByName}</div>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        ) : null}

        <Dialog open={refundOpen} onOpenChange={setRefundOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Refund Payment {p.paymentNumber}</DialogTitle>
              <DialogDescription>
                Max refundable: {p.refundableRemaining} {p.currencyCode}. Goes through maker-checker approval when policy is enabled.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="ref-amt">Amount *</Label>
                <Input
                  id="ref-amt"
                  type="number"
                  min={0.01}
                  max={Number(p.refundableRemaining)}
                  step="0.01"
                  value={refundAmount}
                  onChange={(e) => setRefundAmount(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ref-num">Reference Number (optional)</Label>
                <Input id="ref-num" value={refundRef} onChange={(e) => setRefundRef(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ref-reason">Reason *</Label>
                <Textarea id="ref-reason" value={refundReason} onChange={(e) => setRefundReason(e.target.value)} />
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setRefundOpen(false)}>Cancel</Button>
              <Button
                variant="destructive"
                disabled={refundMutation.isPending || refundReason.trim().length < 3}
                onClick={() =>
                  refundMutation.mutate({
                    data: {
                      paymentId: p.id,
                      amount: Number(refundAmount),
                      reason: refundReason.trim(),
                      referenceNumber: refundRef.trim() || null,
                      idempotencyKey: refundKey,
                    },
                  })
                }
              >
                Submit Refund
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </ProtectedRoute>
  );
}
