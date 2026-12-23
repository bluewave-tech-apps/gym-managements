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
import { getErrorMessage } from "@/lib/errors";
import { financeKeys } from "@/lib/query-keys";
import { decideRefundRequestFn, type RefundRequestRow } from "@/server/functions/refunds";

export const Route = createFileRoute("/_app/refunds/approvals")({
  head: () => ({ meta: [{ title: `Refund Approvals · ${APP_NAME}` }] }),
  component: RefundApprovalsPage,
});

function RefundApprovalsPage() {
  const queryClient = useQueryClient();
  const [selected, setSelected] = React.useState<{ row: RefundRequestRow; decision: "approve" | "reject" } | null>(null);
  const [notes, setNotes] = React.useState("");

  const query = useQuery(refundRequestsListQueryOptions({ status: "pending_approval", page: 1, pageSize: 50 }));

  const mutation = useMutation({
    mutationFn: () => {
      if (!selected) throw new Error("No request selected");
      return decideRefundRequestFn({
        data: { refundRequestId: selected.row.id, decision: selected.decision, notes: notes.trim() || undefined },
      });
    },
    onSuccess: async (res) => {
      toast.success(`Refund request ${res.status}.`);
      setSelected(null);
      setNotes("");
      await queryClient.invalidateQueries({ queryKey: financeKeys.refunds.all() });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  const items = query.data?.items ?? [];

  return (
    <ProtectedRoute permission="refunds.approve" screenCode="SCR-REF-02">
      <div className="space-y-6">
        <PageHeader
          title="Refund Approval Queue"
          description="Maker-checker approval queue. Self-approval is strictly blocked server-side and in PostgreSQL."
        />
        {query.isPending ? (
          <Skeleton className="h-48 w-full" />
        ) : items.length === 0 ? (
          <EmptyState title="No pending approvals" description="All refund requests have been reviewed." />
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {items.map((row) => (
              <Card key={row.id}>
                <CardHeader className="pb-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <CardTitle className="font-mono text-base">{row.requestNumber}</CardTitle>
                      <CardDescription>{row.memberName} · {row.branchName} · {row.paymentNumber}</CardDescription>
                    </div>
                    <MoneyDisplay amount={row.requestedAmount} currencyCode={row.currencyCode} className="font-semibold" />
                  </div>
                </CardHeader>
                <CardContent className="space-y-3 text-sm">
                  <p>{row.reason}</p>
                  <p className="text-xs text-muted-foreground">
                    Requested by {row.requestedByName} · Original payment: <MoneyDisplay amount={row.originalAmount} currencyCode={row.currencyCode} />
                  </p>
                  <div className="flex gap-2">
                    <Button size="sm" onClick={() => setSelected({ row, decision: "approve" })}>
                      <CheckCircle2 className="size-4" aria-hidden="true" />
                      Approve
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
              <DialogTitle>{selected?.decision === "approve" ? "Approve Refund" : "Reject Refund"}</DialogTitle>
            </DialogHeader>
            <div className="space-y-1.5">
              <Label htmlFor="ref-dec-notes">Notes {selected?.decision === "reject" ? "*" : "(optional)"}</Label>
              <Textarea id="ref-dec-notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setSelected(null)}>Cancel</Button>
              <Button
                variant={selected?.decision === "approve" ? "default" : "destructive"}
                disabled={mutation.isPending || (selected?.decision === "reject" && notes.trim().length < 3)}
                onClick={() => mutation.mutate()}
              >
                Confirm Decision
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </ProtectedRoute>
  );
}
