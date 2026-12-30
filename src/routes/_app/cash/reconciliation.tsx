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
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import {
  formatLocaleDateTime,
  formatStatusLabel,
  getLocalizedErrorMessage,
} from "@/lib/i18n-utils";
import { financeKeys } from "@/lib/query-keys";
import { decideReconciliationFn } from "@/server/functions/cash";

export const Route = createFileRoute("/_app/cash/reconciliation")({
  head: () => ({ meta: [{ title: `Cash Reconciliation · ${APP_NAME}` }] }),
  component: CashReconciliationPage,
});

function CashReconciliationPage() {
  const { t, locale } = useI18n();
  useDocumentTitle("finance.cash.reconciliation.title", "Cash Reconciliation");

  const queryClient = useQueryClient();
  const [selected, setSelected] = React.useState<{ id: string; decision: "approve" | "reject" } | null>(null);
  const [notes, setNotes] = React.useState("");

  const query = useQuery(reconciliationsQueryOptions());

  const mutation = useMutation({
    mutationFn: () => {
      if (!selected) {
        throw new Error(t("finance.common.noneSelected", "None selected"));
      }
      return decideReconciliationFn({
        data: {
          reconciliationId: selected.id,
          decision: selected.decision,
          notes: notes.trim() || undefined,
        },
      });
    },
    onSuccess: async (res) => {
      const statusLabel = formatStatusLabel(res.reconciliationStatus, locale, "finance.status");
      toast.success(
        t(
          "finance.cash.reconciliation.decidedToast",
          { status: statusLabel },
          `Reconciliation ${statusLabel}.`,
        ),
      );
      setSelected(null);
      setNotes("");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: financeKeys.reconciliations.all() }),
        queryClient.invalidateQueries({ queryKey: financeKeys.cashShifts.all() }),
      ]);
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  const items = query.data ?? [];

  return (
    <ProtectedRoute permission="cash_shifts.approve_reconciliation" screenCode="SCR-CSH-04">
      <div className="space-y-6">
        <PageHeader
          title={t("finance.cash.reconciliation.headerTitle", "Cash Reconciliation Review")}
          description={t(
            "finance.cash.reconciliation.description",
            "Review shift closing variances. Separation of duties blocks submitters from approving their own reconciliation.",
          )}
        />
        {query.isPending ? (
          <Skeleton className="h-48 w-full" />
        ) : items.length === 0 ? (
          <EmptyState
            title={t("finance.cash.reconciliation.emptyTitle", "No reconciliation records")}
            description={t(
              "finance.cash.reconciliation.emptyDescription",
              "Closed shifts will appear here.",
            )}
          />
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {items.map((r) => (
              <Card key={r.id}>
                <CardHeader className="pb-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <CardTitle className="font-mono text-base">
                        <Link
                          to="/cash/shifts/$shiftId"
                          params={{ shiftId: r.shiftId }}
                          dir="ltr"
                          className="text-primary hover:underline inline-block"
                        >
                          {r.shiftNumber}
                        </Link>{" "}
                        <span dir="ltr">(#{r.submissionNumber})</span>
                      </CardTitle>
                      <CardDescription>
                        {r.branchName} · {r.registerName}
                      </CardDescription>
                    </div>
                    <FinanceStatusBadge status={r.status} />
                  </div>
                </CardHeader>
                <CardContent className="space-y-3 text-sm">
                  <div className="grid grid-cols-3 gap-2 text-xs">
                    <div>
                      <span className="text-muted-foreground block">
                        {t("finance.cash.reconciliation.expected", "Expected")}
                      </span>
                      <MoneyDisplay amount={r.expectedBalance} currencyCode={r.currencyCode} />
                    </div>
                    <div>
                      <span className="text-muted-foreground block">
                        {t("finance.cash.reconciliation.actual", "Actual")}
                      </span>
                      <MoneyDisplay amount={r.actualBalance} currencyCode={r.currencyCode} />
                    </div>
                    <div>
                      <span className="text-muted-foreground block">
                        {t("finance.cash.reconciliation.difference", "Difference")}
                      </span>
                      <MoneyDisplay
                        amount={r.differenceAmount}
                        currencyCode={r.currencyCode}
                        signed
                        className={Number(r.differenceAmount) !== 0 ? "text-amber-600 font-semibold" : ""}
                      />
                    </div>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {t(
                      "finance.cash.reconciliation.submittedBy",
                      {
                        name: r.submittedByName,
                        date: formatLocaleDateTime(r.submittedAt, locale),
                      },
                      `Submitted by ${r.submittedByName} · ${formatLocaleDateTime(r.submittedAt, locale)}`,
                    )}
                  </p>
                  {r.status === "submitted" ? (
                    <div className="flex gap-2">
                      <Button size="sm" onClick={() => setSelected({ id: r.id, decision: "approve" })}>
                        <CheckCircle2 className="size-4" aria-hidden="true" />
                        {t("finance.common.approve", "Approve")}
                      </Button>
                      <Button
                        size="sm"
                        variant="destructive"
                        onClick={() => setSelected({ id: r.id, decision: "reject" })}
                      >
                        <XCircle className="size-4" aria-hidden="true" />
                        {t("finance.common.reject", "Reject")}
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
            <DialogHeader>
              <DialogTitle>
                {selected?.decision === "approve"
                  ? t("finance.cash.reconciliation.approveTitle", "Approve Reconciliation")
                  : t("finance.cash.reconciliation.rejectTitle", "Reject Reconciliation")}
              </DialogTitle>
            </DialogHeader>
            <div className="space-y-1.5">
              <Label htmlFor="rec-notes">
                {t("finance.cash.reconciliation.notesLabel", "Review Notes")}
              </Label>
              <Textarea id="rec-notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setSelected(null)}>
                {t("finance.common.cancel", "Cancel")}
              </Button>
              <Button
                variant={selected?.decision === "approve" ? "default" : "destructive"}
                disabled={mutation.isPending}
                onClick={() => mutation.mutate()}
              >
                {t("finance.common.confirm", "Confirm")}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </ProtectedRoute>
  );
}
