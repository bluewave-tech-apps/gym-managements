import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { CheckCircle2, XCircle } from "lucide-react";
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
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { MoneyDisplay } from "@/features/finance/components/money-display";
import { refundRequestsListQueryOptions } from "@/features/finance/queries";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import { formatStatusLabel, getLocalizedErrorMessage } from "@/lib/i18n-utils";
import { financeKeys } from "@/lib/query-keys";
import { decideRefundRequestFn, type RefundRequestRow } from "@/server/functions/refunds";

export const Route = createFileRoute("/_app/refunds/approvals")({
  head: () => ({ meta: [{ title: `Refund Approvals · ${APP_NAME}` }] }),
  component: RefundApprovalsPage,
});

function RefundApprovalsPage() {
  const { t, locale } = useI18n();
  useDocumentTitle("finance.refunds.approvals.title", "Refund Approvals");

  const queryClient = useQueryClient();
  const [selected, setSelected] = React.useState<{
    row: RefundRequestRow;
    decision: "approve" | "reject";
  } | null>(null);
  const [notes, setNotes] = React.useState("");

  const query = useQuery(
    refundRequestsListQueryOptions({ status: "pending_approval", page: 1, pageSize: 50 }),
  );

  const mutation = useMutation({
    mutationFn: () => {
      if (!selected) {
        throw new Error(t("finance.common.noneSelected", "No request selected"));
      }
      return decideRefundRequestFn({
        data: {
          refundRequestId: selected.row.id,
          decision: selected.decision,
          notes: notes.trim() || undefined,
        },
      });
    },
    onSuccess: async (res) => {
      const statusLabel = formatStatusLabel(res.status, locale, "finance.status");
      toast.success(
        t(
          "finance.refunds.approvals.decidedToast",
          { status: statusLabel },
          `Refund request ${statusLabel}.`,
        ),
      );
      setSelected(null);
      setNotes("");
      await queryClient.invalidateQueries({ queryKey: financeKeys.refunds.all() });
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  const items = query.data?.items ?? [];

  return (
    <ProtectedRoute permission="refunds.approve" screenCode="SCR-REF-02">
      <div className="space-y-6">
        <PageHeader
          title={t("finance.refunds.approvals.headerTitle", "Refund Approval Queue")}
          description={t(
            "finance.refunds.approvals.description",
            "Maker-checker approval queue. Self-approval is strictly blocked server-side and in PostgreSQL.",
          )}
        />
        {query.isPending ? (
          <Skeleton className="h-48 w-full" />
        ) : items.length === 0 ? (
          <EmptyState
            title={t("finance.refunds.approvals.emptyTitle", "No pending approvals")}
            description={t(
              "finance.refunds.approvals.emptyDescription",
              "All refund requests have been reviewed.",
            )}
          />
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {items.map((row) => (
              <Card key={row.id}>
                <CardHeader className="pb-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <CardTitle dir="ltr" className="font-mono text-base w-fit">
                        {row.requestNumber}
                      </CardTitle>
                      <CardDescription>
                        {row.memberName} · {row.branchName} ·{" "}
                        <span dir="ltr">{row.paymentNumber}</span>
                      </CardDescription>
                    </div>
                    <MoneyDisplay
                      amount={row.requestedAmount}
                      currencyCode={row.currencyCode}
                      className="font-semibold"
                    />
                  </div>
                </CardHeader>
                <CardContent className="space-y-3 text-sm">
                  <p>{row.reason}</p>
                  <p className="text-xs text-muted-foreground">
                    {t(
                      "finance.refunds.approvals.requestedBy",
                      { name: row.requestedByName },
                      `Requested by ${row.requestedByName} · Original payment:`,
                    )}{" "}
                    <MoneyDisplay amount={row.originalAmount} currencyCode={row.currencyCode} />
                  </p>
                  <div className="flex gap-2">
                    <Button size="sm" onClick={() => setSelected({ row, decision: "approve" })}>
                      <CheckCircle2 className="size-4" aria-hidden="true" />
                      {t("finance.common.approve", "Approve")}
                    </Button>
                    <Button
                      size="sm"
                      variant="destructive"
                      onClick={() => setSelected({ row, decision: "reject" })}
                    >
                      <XCircle className="size-4" aria-hidden="true" />
                      {t("finance.common.reject", "Reject")}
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
                {selected?.decision === "approve"
                  ? t("finance.refunds.approvals.approveTitle", "Approve Refund")
                  : t("finance.refunds.approvals.rejectTitle", "Reject Refund")}
              </DialogTitle>
            </DialogHeader>
            <div className="space-y-1.5">
              <Label htmlFor="ref-dec-notes">
                {selected?.decision === "reject"
                  ? t("finance.refunds.approvals.notesRequired", "Notes *")
                  : t("finance.refunds.approvals.notesOptional", "Notes (optional)")}
              </Label>
              <Textarea
                id="ref-dec-notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setSelected(null)}>
                {t("finance.common.cancel", "Cancel")}
              </Button>
              <Button
                variant={selected?.decision === "approve" ? "default" : "destructive"}
                disabled={
                  mutation.isPending || (selected?.decision === "reject" && notes.trim().length < 3)
                }
                onClick={() => mutation.mutate()}
              >
                {t("finance.refunds.approvals.confirmDecision", "Confirm Decision")}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </ProtectedRoute>
  );
}
