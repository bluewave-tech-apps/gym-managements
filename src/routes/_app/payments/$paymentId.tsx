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
import { FinanceStatusBadge } from "@/features/finance/components/status-badges";
import { paymentDetailsQueryOptions } from "@/features/payments/queries";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import {
  formatLocaleCurrency,
  formatLocaleDate,
  formatLocaleDateTime,
  getLocalizedErrorMessage,
} from "@/lib/i18n-utils";
import { financeKeys, membershipKeys } from "@/lib/query-keys";
import { cancelPendingPaymentFn, verifyPaymentFn } from "@/server/functions/payments";
import { createRefundRequestFn } from "@/server/functions/refunds";

export const Route = createFileRoute("/_app/payments/$paymentId")({
  head: () => ({ meta: [{ title: `Payment Details · ${APP_NAME}` }] }),
  component: PaymentDetailPage,
});

function PaymentDetailPage() {
  const { t, locale } = useI18n();
  useDocumentTitle("payments.detail.title");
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
          ? t("payments.detail.verifiedToast")
          : t("payments.detail.statusUpdatedToast", {
              status: t(`payments.status.${res.paymentStatus}`, res.paymentStatus),
            }),
      );
      setReviewDialog(null);
      setReviewReason("");
      await invalidate();
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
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
          ? t("payments.detail.refundRequestedToast", { requestNumber: res.requestNumber })
          : t("payments.detail.refundApprovedToast", { requestNumber: res.requestNumber }),
      );
      setRefundOpen(false);
      setRefundReason("");
      setRefundRef("");
      setRefundKey(crypto.randomUUID());
      await invalidate();
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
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
                    {t("nav.segment.invoices")}{" "}
                    <span dir="ltr" className="font-mono">{p.invoice.invoiceNumber}</span>
                  </Link>
                </Button>
              ) : null}
              {p.receipt ? (
                <Button asChild size="sm" variant="outline">
                  <Link to="/receipts/$receiptId" params={{ receiptId: p.receipt.id }}>
                    <ReceiptText className="size-4" aria-hidden="true" />
                    {t("nav.segment.receipts")}{" "}
                    <span dir="ltr" className="font-mono">{p.receipt.receiptNumber}</span>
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
              <CardTitle>{t("payments.detail.summaryTitle")}</CardTitle>
              <FinanceStatusBadge status={p.status} />
            </div>
            <CardDescription>{t("payments.detail.summaryDesc")}</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-2 text-sm">
            <div>
              <span className="text-muted-foreground">{t("payments.detail.member")}:</span>{" "}
              {p.member.fullName} (<span className="font-mono" dir="ltr">{p.member.memberNumber}</span>)
            </div>
            <div>
              <span className="text-muted-foreground">{t("payments.detail.subscription")}:</span>{" "}
              <span className="font-mono" dir="ltr">{p.subscription.subscriptionNumber}</span> (
              {p.subscription.planName})
            </div>
            <div>
              <span className="text-muted-foreground">{t("payments.detail.method")}:</span>{" "}
              {t(`payments.method.${p.method.code}`, p.method.name)}
            </div>
            <div>
              <span className="text-muted-foreground">{t("payments.detail.reference")}:</span>{" "}
              <span className="font-mono" dir="ltr">{p.transactionReference ?? "—"}</span>
            </div>
            <div>
              <span className="text-muted-foreground">{t("payments.detail.amount")}:</span>{" "}
              <span className="font-mono tabular-nums whitespace-nowrap font-semibold" dir="ltr">
                {formatLocaleCurrency(p.amount, p.currencyCode, locale)}
              </span>
            </div>
            <div>
              <span className="text-muted-foreground">{t("payments.detail.refunded")}:</span>{" "}
              <span className="font-mono tabular-nums whitespace-nowrap" dir="ltr">
                {formatLocaleCurrency(p.refundedTotal, p.currencyCode, locale)}
              </span>{" "}
              ({t("payments.detail.remaining")}:{" "}
              <span className="font-mono tabular-nums whitespace-nowrap" dir="ltr">
                {formatLocaleCurrency(p.refundableRemaining, p.currencyCode, locale)}
              </span>
              )
            </div>
            <div>
              <span className="text-muted-foreground">{t("payments.detail.recordedBy")}:</span>{" "}
              {p.receivedByName}
            </div>
            <div>
              <span className="text-muted-foreground">{t("payments.detail.confirmedBy")}:</span>{" "}
              {p.verifiedByName ?? "—"}
            </div>
            {p.cashShift ? (
              <div>
                <span className="text-muted-foreground">{t("payments.detail.cashShift")}:</span>{" "}
                <Link
                  to="/cash/shifts/$shiftId"
                  params={{ shiftId: p.cashShift.id }}
                  className="font-mono text-primary hover:underline"
                  dir="ltr"
                >
                  {p.cashShift.shiftNumber} ({p.cashShift.registerCode})
                </Link>
              </div>
            ) : null}
            {p.transferBankName ? (
              <div>
                <span className="text-muted-foreground">{t("payments.detail.bank")}:</span>{" "}
                {p.transferBankName}
                {p.transferAccountLast4 ? (
                  <span dir="ltr" className="font-mono">{` (•••• ${p.transferAccountLast4})`}</span>
                ) : null}
              </div>
            ) : null}
            {p.transferDate ? (
              <div>
                <span className="text-muted-foreground">{t("payments.detail.transferDate")}:</span>{" "}
                {formatLocaleDate(p.transferDate, locale)}
              </div>
            ) : null}
            {p.proofSignedUrl ? (
              <div className="sm:col-span-2 flex items-center gap-2 rounded-md border p-3 bg-muted/30">
                <span className="text-muted-foreground">{t("payments.detail.transferProof")}:</span>
                <a
                  href={p.proofSignedUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-primary hover:underline font-medium"
                >
                  {p.proofFileName ?? t("payments.detail.viewProof")}
                  <ExternalLink className="size-3.5" aria-hidden="true" />
                </a>
              </div>
            ) : null}
            {p.rejectionReason ? (
              <div className="sm:col-span-2 text-destructive">
                {t("payments.detail.rejectionReason")}: {p.rejectionReason}
                {p.rejectedByName ? ` (${p.rejectedByName})` : ""}
              </div>
            ) : null}
            {p.failureReason && p.failureReason !== p.rejectionReason ? (
              <div className="sm:col-span-2 text-destructive">
                {t("payments.detail.failureReason")}: {p.failureReason}
              </div>
            ) : null}
          </CardContent>
        </Card>

        <div className="flex flex-wrap gap-2">
          {isReviewable ? (
            <>
              <PermissionGuard permission="payments.verify_bank_transfer">
                <Button onClick={() => setReviewDialog("confirm")}>
                  <CheckCircle2 className="size-4" aria-hidden="true" />
                  {t("payments.detail.confirmTransfer")}
                </Button>
              </PermissionGuard>
              <PermissionGuard permission="payments.reject_bank_transfer">
                <Button variant="destructive" onClick={() => setReviewDialog("reject")}>
                  <XCircle className="size-4" aria-hidden="true" />
                  {t("payments.detail.rejectTransfer")}
                </Button>
              </PermissionGuard>
              <PermissionGuard permission="payments.cancel">
                <Button variant="outline" onClick={() => setReviewDialog("cancel")}>
                  {t("payments.detail.cancelPending")}
                </Button>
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
                {t("payments.detail.requestRefund")}
              </Button>
            </PermissionGuard>
          ) : null}
        </div>

        {p.refundRequests.length > 0 ? (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t("payments.detail.refundRequestsTitle")}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {p.refundRequests.map((rr) => (
                <div
                  key={rr.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-sm"
                >
                  <div>
                    <span className="font-mono text-xs font-medium" dir="ltr">
                      {rr.requestNumber}
                    </span>
                    <p className="text-xs text-muted-foreground">{rr.reason}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono tabular-nums whitespace-nowrap text-xs" dir="ltr">
                      {formatLocaleCurrency(rr.requestedAmount, p.currencyCode, locale)}
                    </span>
                    <FinanceStatusBadge status={rr.status} />
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        ) : null}

        {p.refunds.length > 0 ? (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t("payments.detail.executedRefundsTitle")}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {p.refunds.map((r) => (
                <div
                  key={r.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-sm"
                >
                  <div>
                    <span className="font-mono text-xs font-medium" dir="ltr">
                      {r.refundNumber}
                    </span>
                    <p className="text-xs text-muted-foreground">{r.reason}</p>
                  </div>
                  <div className="text-end">
                    <span className="font-mono tabular-nums whitespace-nowrap text-xs block" dir="ltr">
                      -{formatLocaleCurrency(r.amount, r.currencyCode, locale)}
                    </span>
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
                  ? t("payments.dialog.confirmTitle")
                  : reviewDialog === "reject"
                    ? t("payments.dialog.rejectTitle")
                    : t("payments.dialog.cancelTitle")}
              </DialogTitle>
              <DialogDescription>
                {reviewDialog === "confirm"
                  ? t("payments.dialog.confirmDesc")
                  : t("payments.dialog.reasonDesc")}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-1.5">
              <Label htmlFor="rev-notes">
                {reviewDialog === "confirm"
                  ? t("payments.dialog.reviewerNotes")
                  : t("payments.dialog.reasonRequired")}
              </Label>
              <Textarea
                id="rev-notes"
                value={reviewReason}
                onChange={(e) => setReviewReason(e.target.value)}
              />
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setReviewDialog(null)}>
                {t("common.back")}
              </Button>
              <Button
                variant={reviewDialog === "confirm" ? "default" : "destructive"}
                disabled={
                  reviewMutation.isPending ||
                  (reviewDialog !== "confirm" && reviewReason.trim().length < 3)
                }
                onClick={() => reviewMutation.mutate()}
              >
                {t("payments.dialog.confirmAction")}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <Dialog open={refundOpen} onOpenChange={setRefundOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>
                {t("payments.refundDialog.title", { paymentNumber: p.paymentNumber })}
              </DialogTitle>
              <DialogDescription>
                {t("payments.refundDialog.desc", {
                  amount: formatLocaleCurrency(p.refundableRemaining, p.currencyCode, locale),
                })}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="ref-amt">{t("payments.refundDialog.amount")}</Label>
                <Input
                  id="ref-amt"
                  dir="ltr"
                  type="number"
                  min={0.01}
                  max={Number(p.refundableRemaining)}
                  step="0.01"
                  value={refundAmount}
                  onChange={(e) => setRefundAmount(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ref-num">{t("payments.refundDialog.referenceOptional")}</Label>
                <Input
                  id="ref-num"
                  dir="ltr"
                  value={refundRef}
                  onChange={(e) => setRefundRef(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ref-reason">{t("payments.dialog.reasonRequired")}</Label>
                <Textarea
                  id="ref-reason"
                  value={refundReason}
                  onChange={(e) => setRefundReason(e.target.value)}
                />
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setRefundOpen(false)}>
                {t("common.cancel")}
              </Button>
              <Button
                variant="destructive"
                disabled={
                  refundMutation.isPending ||
                  refundReason.trim().length < 3 ||
                  Number(refundAmount) <= 0
                }
                onClick={() => refundMutation.mutate()}
              >
                {t("payments.refundDialog.submit")}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </ProtectedRoute>
  );
}
