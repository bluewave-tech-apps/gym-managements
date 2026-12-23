import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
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
import { FinanceStatusBadge } from "@/features/finance/components/status-badges";
import { reconciliationsQueryOptions } from "@/features/finance/queries";
import { getErrorMessage } from "@/lib/errors";
import { financeKeys } from "@/lib/query-keys";
import { decideReconciliationFn } from "@/server/functions/cash";

export const Route = createFileRoute("/_app/cash/reconciliation")({
  head: () => ({ meta: [{ title: `Cash Reconciliation · ${APP_NAME}` }] }),
  component: CashReconciliationPage,
});

function CashReconciliationPage() {
  const queryClient = useQueryClient();
  const [selected, setSelected] = React.useState<{ id: string; decision: "approve" | "reject" } | null>(null);
  const [notes, setNotes] = React.useState("");

  const query = useQuery(reconciliationsQueryOptions());

  const mutation = useMutation({
    mutationFn: () => {
      if (!selected) throw new Error("None selected");
      return decideReconciliationFn({ data: { reconciliationId: selected.id, decision: selected.decision, notes: notes.trim() || undefined } });
    },
    onSuccess: async (res) => {
      toast.success(`Reconciliation ${res.reconciliationStatus}.`);
      setSelected(null);
      setNotes("");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: financeKeys.reconciliations.all() }),
        queryClient.invalidateQueries({ queryKey: financeKeys.cashShifts.all() }),
      ]);
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  const items = query.data ?? [];

  return (
    <ProtectedRoute permission="cash_shifts.approve_reconciliation" screenCode="SCR-CSH-04">
      <div className="space-y-6">
        <PageHeader
          title="Cash Reconciliation Review"
          description="Review shift closing variances. Separation of duties blocks submitters from approving their own reconciliation."
        />
        {query.isPending ? (
          <Skeleton className="h-48 w-full" />
        ) : items.length === 0 ? (
          <EmptyState title="No reconciliation records" description="Closed shifts will appear here." />
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {items.map((r) => (
              <Card key={r.id}>
                <CardHeader className="pb-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <CardTitle className="font-mono text-base">
                        <Link to="/cash/shifts/$shiftId" params={{ shiftId: r.shiftId }} className="text-primary hover:underline">
                          {r.shiftNumber}
                        </Link>{" "}
                        (#{r.submissionNumber})
                      </CardTitle>
                      <CardDescription>{r.branchName} · {r.registerName}</CardDescription>
                    </div>
                    <FinanceStatusBadge status={r.status} />
                  </div>
                </CardHeader>
                <CardContent className="space-y-3 text-sm">
                  <div className="grid grid-cols-3 gap-2 text-xs">
                    <div><span className="text-muted-foreground block">Expected</span><MoneyDisplay amount={r.expectedBalance} currencyCode={r.currencyCode} /></div>
                    <div><span className="text-muted-foreground block">Actual</span><MoneyDisplay amount={r.actualBalance} currencyCode={r.currencyCode} /></div>
                    <div>
                      <span className="text-muted-foreground block">Difference</span>
                      <MoneyDisplay amount={r.differenceAmount} currencyCode={r.currencyCode} signed className={Number(r.differenceAmount) !== 0 ? "text-amber-600 font-semibold" : ""} />
                    </div>
                  </div>
                  <p className="text-xs text-muted-foreground">Submitted by {r.submittedByName} · {new Date(r.submittedAt).toLocaleString()}</p>
                  {r.status === "submitted" ? (
                    <div className="flex gap-2">
                      <Button size="sm" onClick={() => setSelected({ id: r.id, decision: "approve" })}>
                        <CheckCircle2 className="size-4" aria-hidden="true" />Approve
                      </Button>
                      <Button size="sm" variant="destructive" onClick={() => setSelected({ id: r.id, decision: "reject" })}>
                        <XCircle className="size-4" aria-hidden="true" />Reject
                      </Button>
                    </div>
                  ) : null}
                </CardContent>
              </Card>
            ))}
          </div>
        )}

        <Dialog open={selected !== null} onOpenChange={(o) => !o && setSelected(null)}>
          <DialogContent>
            <DialogHeader><DialogTitle>{selected?.decision === "approve" ? "Approve Reconciliation" : "Reject Reconciliation"}</DialogTitle></DialogHeader>
            <div className="space-y-1.5">
              <Label htmlFor="rec-notes">Review Notes</Label>
              <Textarea id="rec-notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setSelected(null)}>Cancel</Button>
              <Button variant={selected?.decision === "approve" ? "default" : "destructive"} disabled={mutation.isPending} onClick={() => mutation.mutate()}>Confirm</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </ProtectedRoute>
  );
}
