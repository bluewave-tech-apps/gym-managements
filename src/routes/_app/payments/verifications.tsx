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
import { MoneyDisplay } from "@/features/finance/components/money-display";
import { paymentsListQueryOptions } from "@/features/payments/queries";
import { getErrorMessage } from "@/lib/errors";
import { financeKeys, membershipKeys } from "@/lib/query-keys";
import { verifyPaymentFn, type PaymentSummaryRow } from "@/server/functions/payments";

export const Route = createFileRoute("/_app/payments/verifications")({
  head: () => ({ meta: [{ title: `Bank Transfer Verification · ${APP_NAME}` }] }),
  component: BankTransferVerificationPage,
});

function BankTransferVerificationPage() {
  const queryClient = useQueryClient();
  const [selected, setSelected] = React.useState<{ row: PaymentSummaryRow; decision: "confirm" | "reject" } | null>(null);
  const [notes, setNotes] = React.useState("");

  const query = useQuery(paymentsListQueryOptions({ status: "awaiting_verification", page: 1, pageSize: 50 }));

  const mutation = useMutation({
    mutationFn: () => {
      if (!selected) throw new Error("No transfer selected");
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
          ? `Confirmed — Invoice ${res.invoiceNumber ?? ""} & Receipt ${res.receiptNumber ?? ""} issued`
          : "Transfer rejected — subscription remains pending payment",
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
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  const items = query.data?.items ?? [];

  return (
    <ProtectedRoute permission="payments.verify_bank_transfer" screenCode="SCR-PAY-04">
      <div className="space-y-6">
        <PageHeader
          title="Bank Transfer Verification Queue"
          description="Verify incoming bank transfers before issuing invoices, receipts, or activating subscriptions. Separation of duties is enforced."
        />

        {query.isPending ? (
          <Skeleton className="h-48 w-full" />
        ) : items.length === 0 ? (
          <EmptyState
            title="All caught up"
            description="No bank transfers are currently awaiting verification."
          />
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {items.map((row) => (
              <Card key={row.id}>
                <CardHeader className="pb-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <CardTitle className="font-mono text-base">{row.paymentNumber}</CardTitle>
                      <CardDescription>{row.memberName} ({row.memberNumber}) · {row.branchName}</CardDescription>
                    </div>
                    <MoneyDisplay amount={row.amount} currencyCode={row.currencyCode} className="font-semibold text-base" />
                  </div>
                </CardHeader>
                <CardContent className="space-y-3 text-sm">
                  <div className="grid gap-1 text-xs text-muted-foreground">
                    <div>Reference: <strong className="font-mono text-foreground">{row.transactionReference ?? "—"}</strong></div>
                    <div>Bank: {row.transferBankName ?? "—"} · Transfer Date: {row.transferDate ?? "—"}</div>
                    <div>Recorded by: {row.receivedByName} · Proof: {row.hasProof ? "Attached" : "Missing"}</div>
                  </div>
                  <div className="flex flex-wrap gap-2 pt-2">
                    <Button asChild size="sm" variant="outline">
                      <Link to="/payments/$paymentId" params={{ paymentId: row.id }}>
                        <Eye className="size-4" aria-hidden="true" />
                        Inspect Proof
                      </Link>
                    </Button>
                    <Button size="sm" onClick={() => setSelected({ row, decision: "confirm" })}>
                      <CheckCircle2 className="size-4" aria-hidden="true" />
                      Confirm
                    </Button>
                    <Button size="sm" variant="destructive" onClick={() => setSelected({ row, decision: "reject" })}>
                      <XCircle className="size-4" aria-hidden="true" />
                      Reject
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
                {selected?.decision === "confirm" ? "Confirm Bank Transfer" : "Reject Bank Transfer"}
              </DialogTitle>
              <DialogDescription>
                {selected?.row.paymentNumber} · {selected?.row.amount} {selected?.row.currencyCode}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-1.5">
              <Label htmlFor="ver-notes">
                {selected?.decision === "confirm" ? "Reviewer Notes (optional)" : "Rejection Reason *"}
              </Label>
              <Textarea id="ver-notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setSelected(null)}>Cancel</Button>
              <Button
                variant={selected?.decision === "confirm" ? "default" : "destructive"}
                disabled={mutation.isPending || (selected?.decision === "reject" && notes.trim().length < 3)}
                onClick={() => mutation.mutate()}
              >
                {selected?.decision === "confirm" ? "Confirm & Activate" : "Reject Transfer"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </ProtectedRoute>
  );
}
