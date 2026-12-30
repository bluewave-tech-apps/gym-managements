import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { CheckCircle2, Eye, XCircle } from "lucide-react";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { ProtectedRoute } from "@/components/auth/permission-guard";
import { EmptyState } from "@/components/shared/empty-state";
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
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { paymentsListQueryOptions } from "@/features/payments/queries";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import {
  formatLocaleCurrency,
  formatLocaleDate,
  getLocalizedErrorMessage,
} from "@/lib/i18n-utils";
import { financeKeys, membershipKeys } from "@/lib/query-keys";
import { verifyPaymentFn, type PaymentSummaryRow } from "@/server/functions/payments";

export const Route = createFileRoute("/_app/payments/verifications")({
  head: () => ({ meta: [{ title: `Bank Transfer Verification · ${APP_NAME}` }] }),
  component: BankTransferVerificationPage,
});

function BankTransferVerificationPage() {
  const { t, locale } = useI18n();
  useDocumentTitle("payments.verifications.title");
  const queryClient = useQueryClient();
  const [selected, setSelected] = React.useState<{
    row: PaymentSummaryRow;
    decision: "confirm" | "reject";
  } | null>(null);
  const [notes, setNotes] = React.useState("");

  const query = useQuery(
    paymentsListQueryOptions({ status: "awaiting_verification", page: 1, pageSize: 50 }),
  );

  const mutation = useMutation({
    mutationFn: () => {
      if (!selected) throw new Error(t("payments.verifications.noneSelected"));
      return verifyPaymentFn({
        data: {
          paymentId: selected.row.id,
          decision: selected.decision,
          reason: notes.trim() || undefined,
        },
      });
    },
    onSuccess: async (res) => {
      toast.success(
        res.paymentStatus === "completed"
          ? t("payments.verifications.confirmedToast", {
              invoiceNumber: res.invoiceNumber ?? "",
              receiptNumber: res.receiptNumber ?? "",
            })
          : t("payments.verifications.rejectedToast"),
      );
      setSelected(null);
      setNotes("");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: membershipKeys.payments.all() }),
        queryClient.invalidateQueries({ queryKey: financeKeys.invoices.all() }),
        queryClient.invalidateQueries({ queryKey: financeKeys.receipts.all() }),
        queryClient.invalidateQueries({ queryKey: financeKeys.overview() }),
      ]);
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  const items = query.data?.items ?? [];

  return (
    <ProtectedRoute permission="payments.verify_bank_transfer" screenCode="SCR-PAY-04">
      <div className="space-y-6">
        <PageHeader
          title={t("payments.verifications.title")}
          description={t("payments.verifications.subtitle")}
        />

        {query.isPending ? (
          <Skeleton className="h-48 w-full" />
        ) : items.length === 0 ? (
          <EmptyState
            title={t("payments.verifications.empty")}
            description={t("payments.verifications.subtitle")}
          />
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {items.map((row) => (
              <Card key={row.id}>
                <CardHeader className="pb-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <CardTitle className="font-mono text-base" dir="ltr">
                        {row.paymentNumber}
                      </CardTitle>
                      <CardDescription>
                        {row.memberName} (
                        <span className="font-mono" dir="ltr">
                          {row.memberNumber}
                        </span>
                        ) · {row.branchName}
                      </CardDescription>
                    </div>
                    <span
                      className="font-mono tabular-nums whitespace-nowrap font-semibold text-base"
                      dir="ltr"
                    >
                      {formatLocaleCurrency(row.amount, row.currencyCode, locale)}
                    </span>
                  </div>
                </CardHeader>
                <CardContent className="space-y-3 text-sm">
                  <div className="grid gap-1 text-xs text-muted-foreground">
                    <div>
                      {t("payments.detail.reference")}:{" "}
                      <strong className="font-mono text-foreground" dir="ltr">
                        {row.transactionReference ?? "—"}
                      </strong>
                    </div>
                    <div>
                      {t("payments.detail.bank")}: {row.transferBankName ?? "—"} ·{" "}
                      {t("payments.detail.transferDate")}:{" "}
                      {row.transferDate ? formatLocaleDate(row.transferDate, locale) : "—"}
                    </div>
                    <div>
                      {t("payments.detail.recordedBy")}: {row.receivedByName} ·{" "}
                      {t("payments.verifications.proof")}:{" "}
                      {row.hasProof
                        ? t("payments.verifications.proofAttached")
                        : t("payments.verifications.proofMissing")}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2 pt-2">
                    <Button asChild size="sm" variant="outline">
                      <Link to="/payments/$paymentId" params={{ paymentId: row.id }}>
                        <Eye className="size-4" aria-hidden="true" />
                        {t("payments.verifications.inspectProof")}
                      </Link>
                    </Button>
                    <Button size="sm" onClick={() => setSelected({ row, decision: "confirm" })}>
                      <CheckCircle2 className="size-4" aria-hidden="true" />
                      {t("payments.verifications.confirm")}
                    </Button>
                    <Button
                      size="sm"
                      variant="destructive"
                      onClick={() => setSelected({ row, decision: "reject" })}
                    >
                      <XCircle className="size-4" aria-hidden="true" />
                      {t("payments.verifications.reject")}
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}

        <Dialog open={selected !== null} onOpenChange={(o) => !o && setSelected(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>
                {selected?.decision === "confirm"
                  ? t("payments.dialog.confirmTitle")
                  : t("payments.dialog.rejectTitle")}
              </DialogTitle>
              <DialogDescription>
                {selected ? (
                  <>
                    <span className="font-mono" dir="ltr">
                      {selected.row.paymentNumber}
                    </span>{" "}
                    ·{" "}
                    <span className="font-mono tabular-nums whitespace-nowrap" dir="ltr">
                      {formatLocaleCurrency(selected.row.amount, selected.row.currencyCode, locale)}
                    </span>
                  </>
                ) : null}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-1.5">
              <Label htmlFor="ver-notes">
                {selected?.decision === "confirm"
                  ? t("payments.dialog.reviewerNotes")
                  : t("payments.verifications.rejectionReasonRequired")}
              </Label>
              <Textarea id="ver-notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setSelected(null)}>
                {t("common.cancel")}
              </Button>
              <Button
                variant={selected?.decision === "confirm" ? "default" : "destructive"}
                disabled={
                  mutation.isPending ||
                  (selected?.decision === "reject" && notes.trim().length < 3)
                }
                onClick={() => mutation.mutate()}
              >
                {selected?.decision === "confirm"
                  ? t("payments.verifications.confirmAndActivate")
                  : t("payments.detail.rejectTransfer")}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </ProtectedRoute>
  );
}
