import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, Lock, Plus } from "lucide-react";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { MoneyDisplay } from "@/features/finance/components/money-display";
import { FinanceStatusBadge } from "@/features/finance/components/status-badges";
import { cashShiftDetailsQueryOptions } from "@/features/finance/queries";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import {
  formatLocaleCurrency,
  formatLocaleDateTime,
  formatStatusLabel,
  getLocalizedErrorMessage,
} from "@/lib/i18n-utils";
import { financeKeys } from "@/lib/query-keys";
import { closeCashShiftFn, recordCashMovementFn } from "@/server/functions/cash";

export const Route = createFileRoute("/_app/cash/shifts/$shiftId")({
  head: () => ({ meta: [{ title: `Cash Shift Details · ${APP_NAME}` }] }),
  component: CashShiftDetailPage,
});

function CashShiftDetailPage() {
  const { t, locale } = useI18n();
  useDocumentTitle("finance.cash.shiftDetail.pageTitle", "Cash Shift Details");

  const { shiftId } = Route.useParams();
  const queryClient = useQueryClient();

  const [moveOpen, setMoveOpen] = React.useState(false);
  const [moveType, setMoveType] = React.useState<"deposit" | "withdrawal" | "adjustment">("deposit");
  const [moveDir, setMoveDir] = React.useState<"in" | "out">("in");
  const [moveAmt, setMoveAmt] = React.useState("");
  const [moveReason, setMoveReason] = React.useState("");
  const [moveKey, setMoveKey] = React.useState(() => crypto.randomUUID());

  const [closeOpen, setCloseOpen] = React.useState(false);
  const [actualBal, setActualBal] = React.useState("");
  const [closeNotes, setCloseNotes] = React.useState("");

  const query = useQuery(cashShiftDetailsQueryOptions(shiftId));

  const invalidate = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: financeKeys.cashShifts.all() }),
      queryClient.invalidateQueries({ queryKey: financeKeys.cashRegisters.all() }),
      queryClient.invalidateQueries({ queryKey: financeKeys.reconciliations.all() }),
    ]);
  };

  const moveMutation = useMutation({
    mutationFn: () =>
      recordCashMovementFn({
        data: {
          shiftId,
          transactionType: moveType,
          direction: moveType === "deposit" ? "in" : moveType === "withdrawal" ? "out" : moveDir,
          amount: Number(moveAmt),
          reason: moveReason.trim(),
          idempotencyKey: moveKey,
        },
      }),
    onSuccess: async () => {
      toast.success(
        t("finance.cash.shiftDetail.movementRecordedToast", "Cash movement recorded."),
      );
      setMoveOpen(false);
      setMoveAmt("");
      setMoveReason("");
      setMoveKey(crypto.randomUUID());
      await invalidate();
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  const closeMutation = useMutation({
    mutationFn: () =>
      closeCashShiftFn({
        data: { shiftId, actualClosingBalance: Number(actualBal), notes: closeNotes.trim() || null },
      }),
    onSuccess: async (res) => {
      toast.success(
        res.requiresApproval
          ? t(
              "finance.cash.shiftDetail.closedApprovalToast",
              { difference: res.differenceAmount },
              `Shift submitted for reconciliation approval (variance: ${res.differenceAmount}).`,
            )
          : t(
              "finance.cash.shiftDetail.closedCleanToast",
              { difference: res.differenceAmount },
              `Shift closed cleanly (difference: ${res.differenceAmount}).`,
            ),
      );
      setCloseOpen(false);
      await invalidate();
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  if (query.isPending) return <Skeleton className="h-64 w-full" />;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  const s = query.data;
  const expectedFormatted = formatLocaleCurrency(
    s.summary.expectedClosingBalance,
    s.currencyCode,
    locale,
  );

  return (
    <ProtectedRoute permission="cash_shifts.view_details" screenCode="SCR-CSH-03">
      <div className="space-y-6">
        <PageHeader
          title={t(
            "finance.cash.shiftDetail.title",
            { shiftNumber: s.shiftNumber },
            `Cash Shift ${s.shiftNumber}`,
          )}
          description={`${s.branch.name} · ${s.register.name} (${s.register.register_code}) · ${t(
            "finance.cash.shiftDetail.responsible",
            { name: s.responsibleEmployeeName },
            `Responsible: ${s.responsibleEmployeeName}`,
          )}`}
          actions={
            <div className="flex flex-wrap gap-2">
              {s.status === "open" ? (
                <>
                  <PermissionGuard permission="cash_transactions.create_adjustment">
                    <Button size="sm" variant="outline" onClick={() => setMoveOpen(true)}>
                      <Plus className="size-4" aria-hidden="true" />
                      {t("finance.cash.shiftDetail.cashMovementBtn", "Cash Movement")}
                    </Button>
                  </PermissionGuard>
                  <PermissionGuard permission="cash_shifts.close">
                    <Button
                      size="sm"
                      onClick={() => {
                        setActualBal(s.summary.expectedClosingBalance);
                        setCloseOpen(true);
                      }}
                    >
                      <Lock className="size-4" aria-hidden="true" />
                      {t("finance.cash.shiftDetail.closeShiftBtn", "Close Shift")}
                    </Button>
                  </PermissionGuard>
                </>
              ) : null}
              {s.status === "discrepancy_rejected" ? (
                <PermissionGuard permission="cash_shifts.close">
                  <Button
                    size="sm"
                    onClick={() => {
                      setActualBal(s.summary.expectedClosingBalance);
                      setCloseOpen(true);
                    }}
                  >
                    {t("finance.cash.shiftDetail.resubmitBtn", "Resubmit Closing")}
                  </Button>
                </PermissionGuard>
              ) : null}
              <Button asChild size="sm" variant="outline">
                <Link to="/cash/shifts">
                  <ArrowLeft className="size-4 rtl:rotate-180" aria-hidden="true" />
                  {t("finance.cash.shiftDetail.backBtn", "Shifts")}
                </Link>
              </Button>
            </div>
          }
        />

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Card>
            <CardContent className="pt-4">
              <p className="text-xs text-muted-foreground">
                {t("finance.cash.shiftDetail.stat.status", "Status")}
              </p>
              <div className="pt-1">
                <FinanceStatusBadge status={s.status} />
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-4">
              <p className="text-xs text-muted-foreground">
                {t("finance.cash.shiftDetail.stat.openingBalance", "Opening Balance")}
              </p>
              <MoneyDisplay
                amount={s.summary.openingBalance}
                currencyCode={s.currencyCode}
                className="text-lg font-bold"
              />
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-4">
              <p className="text-xs text-muted-foreground">
                {t(
                  "finance.cash.shiftDetail.stat.cashPaymentsRefunds",
                  "Cash Payments / Refunds",
                )}
              </p>
              <div dir="ltr" className="text-xs font-mono space-y-0.5 w-fit">
                <div className="text-emerald-700 dark:text-emerald-400">
                  +{formatLocaleCurrency(s.summary.totalCashPayments, s.currencyCode, locale)}
                </div>
                <div className="text-destructive">
                  -{formatLocaleCurrency(s.summary.totalCashRefunds, s.currencyCode, locale)}
                </div>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-4">
              <p className="text-xs text-muted-foreground">
                {t("finance.cash.shiftDetail.stat.expectedClosing", "Expected Closing Balance")}
              </p>
              <MoneyDisplay
                amount={s.summary.expectedClosingBalance}
                currencyCode={s.currencyCode}
                className="text-lg font-bold"
              />
            </CardContent>
          </Card>
        </div>

        <div className="grid gap-3 sm:grid-cols-4">
          <Card>
            <CardContent className="pt-4">
              <p className="text-xs text-muted-foreground">
                {t("finance.cash.shiftDetail.stat.deposits", "Deposits")}
              </p>
              <MoneyDisplay amount={s.summary.totalDeposits} currencyCode={s.currencyCode} />
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-4">
              <p className="text-xs text-muted-foreground">
                {t("finance.cash.shiftDetail.stat.withdrawals", "Withdrawals")}
              </p>
              <MoneyDisplay amount={s.summary.totalWithdrawals} currencyCode={s.currencyCode} />
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-4">
              <p className="text-xs text-muted-foreground">
                {t("finance.cash.shiftDetail.stat.netAdjustments", "Net Adjustments")}
              </p>
              <MoneyDisplay
                amount={s.summary.totalAdjustmentsNet}
                currencyCode={s.currencyCode}
                signed
              />
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-4">
              <p className="text-xs text-muted-foreground">
                {t("finance.cash.shiftDetail.stat.actualDifference", "Actual / Difference")}
              </p>
              <div dir="ltr" className="text-sm font-mono w-fit">
                {s.actualClosingBalance !== null
                  ? formatLocaleCurrency(s.actualClosingBalance, s.currencyCode, locale)
                  : "—"}{" "}
                {s.differenceAmount
                  ? `(${Number(s.differenceAmount) > 0 ? "+" : ""}${formatLocaleCurrency(s.differenceAmount, s.currencyCode, locale)})`
                  : ""}
              </div>
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              {t("finance.cash.shiftDetail.historyTitle", "Cash Movement History (Immutable)")}
            </CardTitle>
            <CardDescription>
              {t(
                "finance.cash.shiftDetail.historyDescription",
                "Every cash inflow/outflow is append-only and auditable.",
              )}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {s.transactions.map((tx) => (
              <div
                key={tx.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-sm"
              >
                <div>
                  <span className="font-medium">
                    {formatStatusLabel(tx.transactionType, locale, "finance.cash.txType")}
                  </span>
                  <p className="text-xs text-muted-foreground">
                    {tx.reason ?? "—"} · {tx.performedByName}
                  </p>
                </div>
                <div className="text-end">
                  <MoneyDisplay
                    amount={`${tx.direction === "out" ? "-" : "+"}${tx.amount}`}
                    currencyCode={tx.currencyCode}
                    className={`text-xs font-semibold ${tx.direction === "out" ? "text-destructive" : "text-emerald-700 dark:text-emerald-400"}`}
                  />
                  <p className="text-[11px] text-muted-foreground">
                    {formatLocaleDateTime(tx.createdAt, locale)}
                  </p>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>

        {s.reconciliations.length > 0 ? (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                {t("finance.cash.shiftDetail.reconciliationsTitle", "Reconciliation History")}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {s.reconciliations.map((r) => (
                <div
                  key={r.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-sm"
                >
                  <div>
                    <span className="font-medium">
                      {t(
                        "finance.cash.shiftDetail.submissionLabel",
                        { number: r.submissionNumber },
                        `Submission #${r.submissionNumber}`,
                      )}
                    </span>
                    <p className="text-xs text-muted-foreground">
                      {t(
                        "finance.cash.shiftDetail.submissionMeta",
                        {
                          submittedBy: r.submittedByName,
                          reviewedBy:
                            r.reviewedByName ??
                            t("finance.cash.shiftDetail.pendingReview", "Pending"),
                        },
                        `Submitted by ${r.submittedByName} · Reviewed by ${r.reviewedByName ?? "Pending"}`,
                      )}
                    </p>
                    {r.reviewNotes ? <p className="text-xs">{r.reviewNotes}</p> : null}
                  </div>
                  <div className="flex items-center gap-3">
                    <MoneyDisplay
                      amount={r.differenceAmount}
                      currencyCode={s.currencyCode}
                      signed
                      className="text-xs"
                    />
                    <FinanceStatusBadge status={r.status} />
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        ) : null}

        <Dialog open={moveOpen} onOpenChange={setMoveOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>
                {t("finance.cash.shiftDetail.moveDialogTitle", "Record Cash Movement")}
              </DialogTitle>
            </DialogHeader>
            <div className="space-y-3">
              <div className="space-y-1">
                <Label>{t("finance.cash.shiftDetail.moveTypeLabel", "Type")}</Label>
                <Select
                  value={moveType}
                  onValueChange={(v) => setMoveType(v as "deposit" | "withdrawal" | "adjustment")}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="deposit">
                      {t("finance.cash.shiftDetail.moveType.deposit", "Deposit (In)")}
                    </SelectItem>
                    <SelectItem value="withdrawal">
                      {t("finance.cash.shiftDetail.moveType.withdrawal", "Withdrawal (Out)")}
                    </SelectItem>
                    <SelectItem value="adjustment">
                      {t(
                        "finance.cash.shiftDetail.moveType.adjustment",
                        "Adjustment (Requires Approval Permission)",
                      )}
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
              {moveType === "adjustment" ? (
                <div className="space-y-1">
                  <Label>{t("finance.cash.shiftDetail.directionLabel", "Direction")}</Label>
                  <Select value={moveDir} onValueChange={(v) => setMoveDir(v as "in" | "out")}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="in">
                        {t("finance.cash.shiftDetail.direction.in", "Inflow (+)")}
                      </SelectItem>
                      <SelectItem value="out">
                        {t("finance.cash.shiftDetail.direction.out", "Outflow (-)")}
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              ) : null}
              <div className="space-y-1">
                <Label htmlFor="mv-amt">
                  {t("finance.cash.shiftDetail.amountLabel", "Amount *")}
                </Label>
                <Input
                  id="mv-amt"
                  dir="ltr"
                  type="number"
                  min={0.01}
                  step="0.01"
                  value={moveAmt}
                  onChange={(e) => setMoveAmt(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="mv-reason">
                  {t("finance.cash.shiftDetail.reasonLabel", "Reason *")}
                </Label>
                <Textarea
                  id="mv-reason"
                  value={moveReason}
                  onChange={(e) => setMoveReason(e.target.value)}
                />
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setMoveOpen(false)}>
                {t("finance.common.cancel", "Cancel")}
              </Button>
              <Button
                disabled={
                  moveMutation.isPending || Number(moveAmt) <= 0 || moveReason.trim().length < 3
                }
                onClick={() => moveMutation.mutate()}
              >
                {t("finance.cash.shiftDetail.recordMovementSubmit", "Record Movement")}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <Dialog open={closeOpen} onOpenChange={setCloseOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>
                {t(
                  "finance.cash.shiftDetail.closeDialogTitle",
                  "Close Shift & Submit Reconciliation",
                )}
              </DialogTitle>
              <DialogDescription>
                {t(
                  "finance.cash.shiftDetail.closeDialogDescription",
                  { amount: expectedFormatted },
                  `Expected balance: ${expectedFormatted}. Variances above org threshold require manager approval.`,
                )}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-3">
              <div className="space-y-1">
                <Label htmlFor="cl-bal">
                  {t("finance.cash.shiftDetail.actualBalanceLabel", "Actual Counted Cash *")}
                </Label>
                <Input
                  id="cl-bal"
                  dir="ltr"
                  type="number"
                  min={0}
                  step="0.01"
                  value={actualBal}
                  onChange={(e) => setActualBal(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="cl-notes">
                  {t("finance.cash.shiftDetail.closingNotesLabel", "Closing Notes")}
                </Label>
                <Textarea
                  id="cl-notes"
                  value={closeNotes}
                  onChange={(e) => setCloseNotes(e.target.value)}
                />
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setCloseOpen(false)}>
                {t("finance.common.cancel", "Cancel")}
              </Button>
              <Button
                disabled={closeMutation.isPending || actualBal === "" || Number(actualBal) < 0}
                onClick={() => closeMutation.mutate()}
              >
                {t("finance.cash.shiftDetail.submitClosing", "Submit Closing")}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </ProtectedRoute>
  );
}
