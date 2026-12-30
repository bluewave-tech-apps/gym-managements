import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, CheckCircle2, ExternalLink, FileText, ReceiptText, XCircle } from "lucide-react";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { PermissionGuard, ProtectedRoute } from "@/components/auth/permission-guard";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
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
import { MoneyDisplay } from "@/features/finance/components/money-display";
import { FinanceStatusBadge } from "@/features/finance/components/status-badges";
import { paymentDetailsQueryOptions } from "@/features/payments/queries";
import { getErrorMessage } from "@/lib/errors";
import { useI18n } from "@/lib/i18n";
import { formatLocaleDateTime } from "@/lib/i18n/index";
import { financeKeys, membershipKeys } from "@/lib/query-keys";
import { cancelPendingPaymentFn, verifyPaymentFn } from "@/server/functions/payments";
import { createRefundRequestFn } from "@/server/functions/refunds";

export const Route = createFileRoute("/_app/payments/$paymentId")({
  head: () => ({ meta: [{ title: `Payment Details · ${APP_NAME}` }] }),
  component: PaymentDetailPage,
});

function PaymentDetailPage() {
  const { t, locale } = useI18n();
  const { paymentId } = Route.useParams();
  const queryClient = useQueryClient();

  const [refundOpen, setRefundOpen] = React.useState(false);
  const [refundAmount, setRefundAmount] = React.useState("");
  const [refundReason, setRefundReason] = React.useState("");
  const [refundRef, setRefundRef] = React.useState("");
  const [refundKey, setRefundKey] = React.useState(() => crypto.randomUUID());

  const [reviewDialog, setReviewDialog] = React.useState<"confirm" | "reject" | "cancel" | null>(null);
  const [reviewReason, setReviewReason] = React.useState("");

  const query = useQuery(paymentDetailsQueryOptions(paymentId));

  const invalidate = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: membershipKeys.payments.all() }),
      queryClient.invalidateQueries({ queryKey: membershipKeys.subscriptions.all() }),
      queryClient.invalidateQueries({ queryKey: financeKeys.invoices.all() }),
      queryClient.invalidateQueries({ queryKey: financeKeys.receipts.all() }),
      queryClient.invalidateQueries({ queryKey: financeKeys.refunds.all() }),
    ]);
  };

  const reviewMutation = useMutation({
    mutationFn: async () => {
      if (reviewDialog === "cancel") {
        return cancelPendingPaymentFn({ data: { paymentId, reason: reviewReason.trim() } });
      }
      return verifyPaymentFn({
        data: {
          paymentId,
          decision: reviewDialog === "confirm" ? "confirm" : "reject",
          reason: reviewReason.trim() || undefined,
        },
      });
    },
    onSuccess: async (res) => {
      toast.success(
        res.paymentStatus === "completed"
          ? "Payment verified — Invoice, Receipt & subscription activation completed."
          : `Payment marked as ${res.paymentStatus}.`,
      );
      setReviewDialog(null);
      setReviewReason("");
      await invalidate();
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const refundMutation = useMutation({
    mutationFn: () =>
      createRefundRequestFn({
        data: {
          paymentId,
          amount: Number(refundAmount),
          reason: refundReason.trim(),
          referenceNumber: refundRef.trim() || null,
          idempotencyKey: refundKey,
        },
      }),
    onSuccess: async (res) => {
      toast.success(
        res.status === "approval_requested"
          ? `Refund request ${res.requestNumber} submitted for approval.`
          : `Refund request ${res.requestNumber} approved and ready to process.`,
      );
      setRefundOpen(false);
      setRefundReason("");
      setRefundRef("");
      setRefundKey(crypto.randomUUID());
      await invalidate();
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  if (query.isPending) return <Skeleton className="h-64 w-full" />;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  const p = query.data;
  const isReviewable = p.status === "awaiting_verification" || p.status === "pending";

  return (
    <ProtectedRoute permission="payments.view" screenCode="SCR-PAY-02">
      <div className="space-y-6 max-w-4xl">
        <PageHeader
          title={`${t("payments.detail.title")} — ${p.paymentNumber}`}
          description={`${p.branch.name} · ${formatLocaleDateTime(p.paymentDate, locale)}`}
          actions={
            <div className="flex flex-wrap items-center gap-2">
              {p.invoice ? (
                <Button asChild size="sm" variant="outline">
                  <Link to="/invoices/$invoiceId" params={{ invoiceId: p.invoice.id }}>
                    <FileText className="size-4" aria-hidden="true" />
                    {t("nav.segment.invoices")} {p.invoice.invoiceNumber}
                  </Link>
                </Button>
              ) : null}
              {p.receipt ? (
                <Button asChild size="sm" variant="outline">
                  <Link to="/receipts/$receiptId" params={{ receiptId: p.receipt.id }}>
                    <ReceiptText className="size-4" aria-hidden="true" />
                    {t("nav.segment.receipts")} {p.receipt.receiptNumber}
                  </Link>
                </Button>
              ) : null}
              <Button asChild variant="outline" size="sm">
                <Link to="/payments">
                  <ArrowLeft className="size-4 rtl:rotate-180" aria-hidden="true" />
                  {t("payments.title")}
                </Link>
              </Button>
            </div>
          }
        />

        <Card>
          <CardHeader>
            <div className="flex items-center justify-between gap-2">
              <CardTitle>Payment Summary</CardTitle>
              <FinanceStatusBadge status={p.status} />
            </div>
            <CardDescription>
              Completed payments are permanently immutable. Invoices and receipts are issued as separate documents after confirmation.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-2 text-sm">
            <div><span className="text-muted-foreground">Member:</span> {p.member.fullName} ({p.member.memberNumber})</div>
            <div><span className="text-muted-foreground">Subscription:</span> {p.subscription.subscriptionNumber} ({p.subscription.planName})</div>
            <div><span className="text-muted-foreground">Method:</span> {p.method.name}</div>
            <div><span className="text-muted-foreground">Reference:</span> <span className="font-mono">{p.transactionReference ?? "—"}</span></div>
            <div><span className="text-muted-foreground">Amount:</span> <MoneyDisplay amount={p.amount} currencyCode={p.currencyCode} className="font-semibold" /></div>
            <div><span className="text-muted-foreground">Refunded:</span> <MoneyDisplay amount={p.refundedTotal} currencyCode={p.currencyCode} /> (Remaining: <MoneyDisplay amount={p.refundableRemaining} currencyCode={p.currencyCode} />)</div>
            <div><span className="text-muted-foreground">Recorded by:</span> {p.receivedByName}</div>
            <div><span className="text-muted-foreground">Confirmed by:</span> {p.verifiedByName ?? "—"}</div>
            {p.cashShift ? (
              <div>
                <span className="text-muted-foreground">Cash Shift:</span>{" "}
                <Link to="/cash/shifts/$shiftId" params={{ shiftId: p.cashShift.id }} className="font-mono text-primary hover:underline">
                  {p.cashShift.shiftNumber} ({p.cashShift.registerCode})
                </Link>
              </div>
            ) : null}
            {p.transferBankName ? (
              <div><span className="text-muted-foreground">Bank:</span> {p.transferBankName}{p.transferAccountLast4 ? ` (•••• ${p.transferAccountLast4})` : ""}</div>
            ) : null}
            {p.transferDate ? (
              <div><span className="text-muted-foreground">Transfer Date:</span> {p.transferDate}</div>
            ) : null}
            {p.proofSignedUrl ? (
              <div className="sm:col-span-2 flex items-center gap-2 rounded-md border p-3 bg-muted/30">
                <span className="text-muted-foreground">Transfer Proof:</span>
                <a href={p.proofSignedUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline font-medium">
                  {p.proofFileName ?? "View Proof"}
                  <ExternalLink className="size-3.5" aria-hidden="true" />
                </a>
              </div>
            ) : null}
            {p.rejectionReason ? (
              <div className="sm:col-span-2 text-destructive">Rejection reason: {p.rejectionReason} ({p.rejectedByName ?? ""})</div>
            ) : null}
            {p.failureReason && p.failureReason !== p.rejectionReason ? (
              <div className="sm:col-span-2 text-destructive">Failure reason: {p.failureReason}</div>
            ) : null}
          </CardContent>
        </Card>

        <div className="flex flex-wrap gap-2">
          {isReviewable ? (
            <>
              <PermissionGuard permission="payments.verify_bank_transfer">
                <Button onClick={() => setReviewDialog("confirm")}>
                  <CheckCircle2 className="size-4" aria-hidden="true" />
                  Confirm Transfer & Issue Docs
                </Button>
              </PermissionGuard>
              <PermissionGuard permission="payments.reject_bank_transfer">
                <Button variant="destructive" onClick={() => setReviewDialog("reject")}>
                  <XCircle className="size-4" aria-hidden="true" />
                  Reject Transfer
                </Button>
              </PermissionGuard>
              <PermissionGuard permission="payments.cancel">
                <Button variant="outline" onClick={() => setReviewDialog("cancel")}>Cancel Pending</Button>
              </PermissionGuard>
            </>
          ) : null}

          {p.status === "completed" && Number(p.refundableRemaining) > 0 ? (
            <PermissionGuard permission="refunds.create">
              <Button
                variant="outline"
                onClick={() => {
                  setRefundAmount(p.refundableRemaining);
                  setRefundOpen(true);
                }}
              >
                Request Refund
              </Button>
            </PermissionGuard>
          ) : null}
        </div>

        {p.refundRequests.length > 0 ? (
          <Card>
            <CardHeader><CardTitle className="text-base">Refund Requests</CardTitle></CardHeader>
            <CardContent className="space-y-2">
              {p.refundRequests.map((rr) => (
                <div key={rr.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-sm">
                  <div>
                    <span className="font-mono text-xs font-medium">{rr.requestNumber}</span>
                    <p className="text-xs text-muted-foreground">{rr.reason}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <MoneyDisplay amount={rr.requestedAmount} currencyCode={p.currencyCode} className="text-xs" />
                    <FinanceStatusBadge status={rr.status} />
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        ) : null}

        {p.refunds.length > 0 ? (
          <Card>
            <CardHeader><CardTitle className="text-base">Executed Refunds (Append-Only)</CardTitle></CardHeader>
            <CardContent className="space-y-2">
              {p.refunds.map((r) => (
                <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-sm">
                  <div>
                    <span className="font-mono text-xs font-medium">{r.refundNumber}</span>
                    <p className="text-xs text-muted-foreground">{r.reason}</p>
                  </div>
                  <div className="text-end">
                    <MoneyDisplay amount={`-${r.amount}`} currencyCode={r.currencyCode} className="text-xs block" />
                    <span className="text-xs text-muted-foreground">{r.processedByName}</span>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        ) : null}

        <Dialog open={reviewDialog !== null} onOpenChange={(o) => !o && setReviewDialog(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>
                {reviewDialog === "confirm"
                  ? "Confirm Bank Transfer"
                  : reviewDialog === "reject"
                    ? "Reject Bank Transfer"
                    : "Cancel Pending Payment"}
              </DialogTitle>
              <DialogDescription>
                {reviewDialog === "confirm"
                  ? "Confirmation atomically activates the subscription and generates separate Invoice & Receipt documents. Separation of duties is enforced."
                  : "A reason is mandatory and will be recorded in the immutable audit log."}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-1.5">
              <Label htmlFor="rev-notes">{reviewDialog === "confirm" ? "Reviewer Notes (optional)" : "Reason *"}</Label>
              <Textarea id="rev-notes" value={reviewReason} onChange={(e) => setReviewReason(e.target.value)} />
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setReviewDialog(null)}>Back</Button>
              <Button
                variant={reviewDialog === "confirm" ? "default" : "destructive"}
                disabled={reviewMutation.isPending || (reviewDialog !== "confirm" && reviewReason.trim().length < 3)}
                onClick={() => reviewMutation.mutate()}
              >
                Confirm Action
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <Dialog open={refundOpen} onOpenChange={setRefundOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Request Refund for {p.paymentNumber}</DialogTitle>
              <DialogDescription>
                Remaining refundable: {p.refundableRemaining} {p.currencyCode}. Subject to financial policy & maker-checker approval.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="ref-amt">Amount *</Label>
                <Input id="ref-amt" type="number" min={0.01} max={Number(p.refundableRemaining)} step="0.01" value={refundAmount} onChange={(e) => setRefundAmount(e.target.value)} />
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
                disabled={refundMutation.isPending || refundReason.trim().length < 3 || Number(refundAmount) <= 0}
                onClick={() => refundMutation.mutate()}
              >
                Submit Refund Request
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </ProtectedRoute>
  );
}
