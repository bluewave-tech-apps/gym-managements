import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { AlertCircle, ArrowLeft, Banknote, CheckCircle2, Landmark } from "lucide-react";
import { toast } from "sonner";
import { z } from "zod";
import { APP_NAME } from "@/config/app";
import { ProtectedRoute } from "@/components/auth/permission-guard";
import { PageHeader } from "@/components/shared/page-header";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { ProofUploader, type ProofFilePayload } from "@/features/finance/components/proof-uploader";
import { myActiveShiftQueryOptions } from "@/features/finance/queries";
import { paymentMethodsQueryOptions } from "@/features/payments/queries";
import { subscriptionDetailsQueryOptions, subscriptionsListQueryOptions } from "@/features/subscriptions/queries";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import {
  formatLocaleCurrency,
  formatLocaleDate,
  formatLocaleNumber,
  getLocalizedErrorMessage,
} from "@/lib/i18n-utils";
import { queueOfflinePaymentIntent } from "@/lib/offline/operations";
import { financeKeys, membershipKeys } from "@/lib/query-keys";
import { recordPaymentFn } from "@/server/functions/payments";
import { useSyncState } from "@/stores/sync-store";

export const Route = createFileRoute("/_app/payments/new")({
  validateSearch: (search) =>
    z.object({ subscriptionId: z.string().uuid().optional() }).parse(search),
  head: () => ({ meta: [{ title: `Record Payment · ${APP_NAME}` }] }),
  component: CreatePaymentPage,
});

function CreatePaymentPage() {
  const search = Route.useSearch();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { t, locale } = useI18n();
  useDocumentTitle("payments.new");

  const syncState = useSyncState();
  const isOffline =
    (typeof navigator !== "undefined" && !navigator.onLine) ||
    syncState.connectivity !== "online";

  const [subscriptionId, setSubscriptionId] = React.useState(search.subscriptionId ?? "");
  const [methodId, setMethodId] = React.useState("");
  const [transferRef, setTransferRef] = React.useState("");
  const [bankName, setBankName] = React.useState("");
  const [last4, setLast4] = React.useState("");
  const [transferDate, setTransferDate] = React.useState(() => new Date().toISOString().slice(0, 10));
  const [proof, setProof] = React.useState<ProofFilePayload | null>(null);
  const [notes, setNotes] = React.useState("");
  const [idempotencyKey] = React.useState(() => crypto.randomUUID());

  const pendingSubsQuery = useQuery(subscriptionsListQueryOptions({ status: "pending_payment", pageSize: 100 }));
  const subDetailQuery = useQuery(subscriptionDetailsQueryOptions(subscriptionId));
  const methodsQuery = useQuery(paymentMethodsQueryOptions);
  const activeShiftQuery = useQuery(myActiveShiftQueryOptions(subDetailQuery.data?.branch.id ?? null));

  const effectiveMethodId = methodId || methodsQuery.data?.[0]?.id || "";
  const selectedMethod = methodsQuery.data?.find((m) => m.id === effectiveMethodId);
  const isCash = selectedMethod?.code === "cash";
  const isTransfer = selectedMethod?.code === "bank_transfer";
  const sub = subDetailQuery.data;
  const shift = activeShiftQuery.data;
  const shiftCurrencyMismatch = Boolean(
    isCash && shift && sub?.pricing && shift.currencyCode !== sub.pricing.currencyCode,
  );

  const submitMutation = useMutation({
    mutationFn: async () => {
      if (!sub?.pricing || !selectedMethod) {
        throw new Error(t("payments.form.selectRequired"));
      }
      if (isOffline) {
        if (!syncState.activeUserId || !syncState.activeOrgId) {
          throw new Error(t("payments.form.offlineSessionUnavailable"));
        }
        await queueOfflinePaymentIntent({
          userId: syncState.activeUserId,
          orgId: syncState.activeOrgId,
          branchId: sub.branch.id,
          subscriptionId: sub.id,
          paymentMethod: isTransfer ? "bank_transfer" : "cash",
          amountCents: Math.round(Number(sub.pricing.finalPrice) * 100),
          currency: sub.pricing.currencyCode,
          cashShiftId: isCash ? shift?.id ?? null : null,
          transferReference: isTransfer ? transferRef.trim() || null : null,
          notes: notes.trim() || null,
        });
        return { offlineQueued: true as const };
      }
      const res = await recordPaymentFn({
        data: {
          subscriptionId: sub.id,
          paymentMethodId: selectedMethod.id,
          cashShiftId: isCash ? shift?.id ?? null : null,
          amount: Number(sub.pricing.finalPrice),
          currencyCode: sub.pricing.currencyCode,
          transactionReference: isTransfer ? transferRef.trim() : null,
          transferBankName: isTransfer ? bankName.trim() || null : null,
          transferAccountLast4: isTransfer && last4.trim().length === 4 ? last4.trim() : null,
          transferDate: isTransfer ? transferDate : null,
          proof: isTransfer ? proof : null,
          markCompleted: isCash,
          notes: notes.trim() || null,
          idempotencyKey,
        },
      });
      return { offlineQueued: false as const, res };
    },
    onSuccess: async (outcome) => {
      if (outcome.offlineQueued) {
        toast.warning(t("sync.paymentNotice"));
        await navigate({ to: "/sync" });
        return;
      }
      const res = outcome.res;
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: membershipKeys.payments.all() }),
        queryClient.invalidateQueries({ queryKey: membershipKeys.subscriptions.all() }),
        queryClient.invalidateQueries({ queryKey: financeKeys.invoices.all() }),
        queryClient.invalidateQueries({ queryKey: financeKeys.receipts.all() }),
        queryClient.invalidateQueries({ queryKey: financeKeys.cashShifts.all() }),
      ]);
      toast.success(
        res.status === "completed"
          ? t("payments.form.completedToast", {
              paymentNumber: res.paymentNumber,
              invoiceNumber: res.invoiceNumber ?? "",
              receiptNumber: res.receiptNumber ?? "",
            })
          : t("payments.form.submittedToast", { paymentNumber: res.paymentNumber }),
      );
      await navigate({ to: "/payments/$paymentId", params: { paymentId: res.id } });
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  const canSubmit = isOffline
    ? Boolean(sub?.pricing && selectedMethod && sub.status === "pending_payment")
    : Boolean(sub?.pricing && selectedMethod && sub.status === "pending_payment") &&
      (!isCash || (Boolean(shift) && !shiftCurrencyMismatch)) &&
      (!isTransfer || transferRef.trim().length >= 3);

  return (
    <ProtectedRoute permission="payments.create" screenCode="SCR-PAY-03">
      <div className="space-y-6 max-w-3xl">
        <PageHeader
          title={t("payments.new")}
          description={t("payments.newPageSubtitle")}
          actions={
            <Button asChild variant="outline" size="sm">
              <Link to="/payments">
                <ArrowLeft className="size-4 rtl:rotate-180" aria-hidden="true" />
                {t("payments.backToPayments")}
              </Link>
            </Button>
          }
        />

        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("payments.form.step1Title")}</CardTitle>
            <CardDescription>{t("payments.form.step1Desc")}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="sub-select">{t("payments.form.pendingSubscription")}</Label>
              <Select value={subscriptionId} onValueChange={setSubscriptionId}>
                <SelectTrigger id="sub-select">
                  <SelectValue placeholder={t("payments.form.chooseSubscription")} />
                </SelectTrigger>
                <SelectContent>
                  {(pendingSubsQuery.data?.items ?? []).map((item) => (
                    <SelectItem key={item.id} value={item.id}>
                      <span dir="ltr" className="font-mono">{item.subscriptionNumber}</span> ·{" "}
                      {item.memberName} · {item.planName} (
                      <span dir="ltr" className="font-mono tabular-nums">
                        {item.currencyCode
                          ? formatLocaleCurrency(item.finalPrice, item.currencyCode, locale)
                          : formatLocaleNumber(item.finalPrice, locale)}
                      </span>
                      )
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {sub && sub.pricing ? (
              <div className="rounded-md border bg-muted/40 p-4 grid gap-2 sm:grid-cols-2 text-sm">
                <div>
                  <span className="text-muted-foreground">{t("payments.detail.member")}:</span>{" "}
                  <strong>{sub.member.fullName}</strong>{" "}
                  (<span className="font-mono" dir="ltr">{sub.member.memberNumber}</span>)
                </div>
                <div>
                  <span className="text-muted-foreground">{t("payments.detail.branch")}:</span>{" "}
                  {sub.branch.name}
                </div>
                <div>
                  <span className="text-muted-foreground">{t("payments.detail.plan")}:</span>{" "}
                  {sub.plan.name}
                </div>
                <div>
                  <span className="text-muted-foreground">{t("payments.detail.period")}:</span>{" "}
                  <span>{formatLocaleDate(sub.startDate, locale)}</span>{" "}
                  <span aria-hidden="true" className="inline-block rtl:rotate-180">→</span>{" "}
                  <span>{formatLocaleDate(sub.endDate, locale)}</span>
                </div>
                <div className="sm:col-span-2 border-t pt-2 mt-1 flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs text-muted-foreground flex flex-wrap items-center gap-3">
                    <Badge variant={sub.pricing.taxInclusive ? "secondary" : "outline"} className="text-[11px]">
                      {sub.pricing.taxInclusive
                        ? t("subscriptions.tax.inclusive")
                        : t("subscriptions.tax.exclusive")}
                    </Badge>
                    <span>
                      {t("payments.form.basePrice")}:{" "}
                      <span dir="ltr" className="font-mono tabular-nums">
                        {formatLocaleCurrency(sub.pricing.originalPrice, sub.pricing.currencyCode, locale)}
                      </span>
                    </span>
                    <span>
                      {t("payments.form.discount")}:{" "}
                      <span dir="ltr" className="font-mono tabular-nums">
                        -{formatLocaleCurrency(sub.pricing.discountAmount, sub.pricing.currencyCode, locale)}
                      </span>
                    </span>
                    {sub.pricing.taxInclusive ? (
                      <span>
                        {t("subscriptions.detail.netExclTax")}{" "}
                        <span dir="ltr" className="font-mono tabular-nums">
                          {formatLocaleCurrency(sub.pricing.netExclTax, sub.pricing.currencyCode, locale)}
                        </span>
                      </span>
                    ) : null}
                    <span>
                      {t("subscriptions.tax.labelWithRateAndMode", {
                        rate: formatLocaleNumber(sub.pricing.taxRatePercent, locale),
                        mode: sub.pricing.taxInclusive
                          ? t("subscriptions.tax.includedBadge")
                          : t("subscriptions.tax.addedBadge"),
                      })}{" "}
                      <span dir="ltr" className="font-mono tabular-nums">
                        {sub.pricing.taxInclusive ? "" : "+"}
                        {formatLocaleCurrency(sub.pricing.taxAmount, sub.pricing.currencyCode, locale)}
                      </span>
                    </span>
                  </div>
                  <div className="text-base font-semibold">
                    {t("payments.form.amountDue")}:{" "}
                    <span className="font-mono tabular-nums whitespace-nowrap" dir="ltr">
                      {formatLocaleCurrency(sub.pricing.finalPrice, sub.pricing.currencyCode, locale)}
                    </span>
                  </div>
                </div>
              </div>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("payments.form.step2Title")}</CardTitle>
            <CardDescription>{t("payments.form.step2Desc")}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              {(methodsQuery.data ?? []).map((m) => {
                const Icon = m.code === "cash" ? Banknote : Landmark;
                const active = m.id === effectiveMethodId;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setMethodId(m.id)}
                    className={`flex items-center gap-3 rounded-lg border p-3 text-start transition-colors ${active ? "border-primary bg-primary/5" : "hover:bg-muted/50"}`}
                  >
                    <Icon className="size-5 shrink-0 text-primary" aria-hidden="true" />
                    <div>
                      <p className="font-medium text-sm">{t(`payments.method.${m.code}`, m.name)}</p>
                      <p className="text-xs text-muted-foreground">
                        {m.requiresVerification
                          ? t("payments.form.requiresVerification")
                          : t("payments.form.immediateConfirmation")}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>

            {isCash ? (
              shift ? (
                shiftCurrencyMismatch && sub?.pricing ? (
                  <Alert variant="destructive">
                    <AlertCircle className="size-4" aria-hidden="true" />
                    <AlertTitle>
                      {t("payments.form.shiftCurrencyMismatchTitle", "Cash shift currency mismatch")}
                    </AlertTitle>
                    <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
                      <span>
                        {t(
                          "payments.form.shiftCurrencyMismatchDesc",
                          {
                            shiftCurrency: shift.currencyCode,
                            subscriptionCurrency: sub.pricing.currencyCode,
                          },
                          `Your active cash shift (${shift.shiftNumber}) is in ${shift.currencyCode}, but this subscription requires ${sub.pricing.currencyCode}. Close the shift and open one in ${sub.pricing.currencyCode}.`,
                        )}
                      </span>
                      <Button asChild size="sm" variant="outline">
                        <Link to="/cash/shifts">{t("payments.form.openShift")}</Link>
                      </Button>
                    </AlertDescription>
                  </Alert>
                ) : (
                  <Alert>
                    <CheckCircle2 className="size-4" aria-hidden="true" />
                    <AlertTitle>{t("payments.form.activeShiftTitle")}</AlertTitle>
                    <AlertDescription>
                      {t("payments.form.activeShiftDesc", {
                        shiftNumber: shift.shiftNumber,
                        registerName: shift.registerName,
                        registerCode: shift.registerCode,
                        amount: formatLocaleCurrency(shift.expectedClosingBalance, shift.currencyCode, locale),
                      })}
                    </AlertDescription>
                  </Alert>
                )
              ) : (
                <Alert variant="destructive">
                  <AlertCircle className="size-4" aria-hidden="true" />
                  <AlertTitle>{t("payments.form.noShiftTitle")}</AlertTitle>
                  <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
                    <span>{t("payments.form.noShiftDesc")}</span>
                    <Button asChild size="sm" variant="outline">
                      <Link to="/cash/shifts">{t("payments.form.openShift")}</Link>
                    </Button>
                  </AlertDescription>
                </Alert>
              )
            ) : null}

            {isTransfer ? (
              <div className="space-y-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="tx-ref">{t("payments.form.transferRef")}</Label>
                    <Input
                      id="tx-ref"
                      dir="ltr"
                      value={transferRef}
                      onChange={(e) => setTransferRef(e.target.value)}
                      placeholder={t("payments.form.transferRefPlaceholder")}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="tx-bank">{t("payments.form.bankName")}</Label>
                    <Input
                      id="tx-bank"
                      value={bankName}
                      onChange={(e) => setBankName(e.target.value)}
                      placeholder={t("payments.form.bankNamePlaceholder")}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="tx-date">{t("payments.form.transferDate")}</Label>
                    <Input
                      id="tx-date"
                      type="date"
                      value={transferDate}
                      onChange={(e) => setTransferDate(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="tx-last4">{t("payments.form.accountLast4")}</Label>
                    <Input
                      id="tx-last4"
                      dir="ltr"
                      maxLength={4}
                      value={last4}
                      onChange={(e) => setLast4(e.target.value.replace(/\D/g, ""))}
                      placeholder="1234"
                    />
                  </div>
                </div>
                <ProofUploader value={proof} onChange={setProof} required />
                <p className="text-xs text-muted-foreground">{t("payments.form.transferHelp")}</p>
              </div>
            ) : null}

            <div className="space-y-1.5">
              <Label htmlFor="pay-notes">{t("payments.form.notesOptional")}</Label>
              <Textarea id="pay-notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} />
            </div>

            {isOffline ? (
              <Alert className="border-amber-500/40 bg-amber-500/10 text-amber-900 dark:text-amber-200">
                <AlertCircle className="size-4" aria-hidden="true" />
                <AlertTitle>{t("payments.form.offlineTitle")}</AlertTitle>
                <AlertDescription>{t("sync.paymentNotice")}</AlertDescription>
              </Alert>
            ) : null}

            <div className="flex justify-end gap-2 pt-2">
              <Button asChild variant="outline">
                <Link to="/payments">{t("common.cancel")}</Link>
              </Button>
              <Button disabled={!canSubmit || submitMutation.isPending} onClick={() => submitMutation.mutate()}>
                {submitMutation.isPending
                  ? t("payments.form.submitting")
                  : isOffline
                    ? t("payments.form.submitOffline")
                    : isTransfer
                      ? t("payments.form.submitTransfer")
                      : t("payments.form.submitCash")}
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    </ProtectedRoute>
  );
}
