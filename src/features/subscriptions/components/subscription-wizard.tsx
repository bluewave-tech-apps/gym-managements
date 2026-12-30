import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { Check, ChevronLeft, ChevronRight } from "lucide-react";
import { toast } from "sonner";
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
import { membersListQueryOptions } from "@/features/members/queries";
import { plansListQueryOptions } from "@/features/membership-plans/queries";
import { paymentMethodsQueryOptions } from "@/features/payments/queries";
import { useAuthorization } from "@/hooks/use-permission";
import { useI18n } from "@/lib/i18n";
import { formatStatusLabel } from "@/lib/i18n/index";
import {
  formatLocaleCurrency,
  formatLocaleDate,
  formatLocaleNumber,
  getLocalizedErrorMessage,
} from "@/lib/i18n-utils";
import { membershipKeys } from "@/lib/query-keys";
import { recordPaymentFn } from "@/server/functions/payments";
import { createSubscriptionFn, previewSubscriptionFn } from "@/server/functions/subscriptions";

const STEP_KEYS = [
  "subscriptions.wizard.step.member",
  "subscriptions.wizard.step.plan",
  "subscriptions.wizard.step.dates",
  "subscriptions.wizard.step.benefits",
  "subscriptions.wizard.step.summary",
  "subscriptions.wizard.step.pay",
] as const;

export function SubscriptionWizard({ defaultMemberId }: { defaultMemberId?: string }) {
  const { t, locale, dir } = useI18n();
  const arrow = dir === "rtl" ? "←" : "→";
  const auth = useAuthorization();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [step, setStep] = React.useState(0);
  const [subIdempotencyKey] = React.useState(() => crypto.randomUUID());
  const [payIdempotencyKey] = React.useState(() => crypto.randomUUID());

  const [memberId, setMemberId] = React.useState(defaultMemberId ?? "");
  const [planId, setPlanId] = React.useState("");
  const [branchId, setBranchId] = React.useState(auth.accessibleBranches[0]?.id ?? "");
  const [startDate, setStartDate] = React.useState(() => new Date().toISOString().slice(0, 10));
  const [discountAmount, setDiscountAmount] = React.useState(0);
  const [paymentMethodId, setPaymentMethodId] = React.useState("");
  const [txRef, setTxRef] = React.useState("");
  const [markCompleted] = React.useState(true);
  const [createdSub, setCreatedSub] = React.useState<{
    id: string;
    subscriptionNumber: string;
    finalPrice: string;
    currencyCode: string;
    discountApprovalRequired: boolean;
  } | null>(null);

  const effectiveBranchId = branchId || auth.accessibleBranches[0]?.id || "";

  const membersQuery = useQuery(membersListQueryOptions({ page: 1, pageSize: 100 }));
  const plansQuery = useQuery(plansListQueryOptions({ status: "active", page: 1, pageSize: 100 }));
  const methodsQuery = useQuery({
    ...paymentMethodsQueryOptions,
    enabled: auth.hasAnyPermission(["payments.view", "payments.create"]),
  });

  const effectivePaymentMethodId = paymentMethodId || methodsQuery.data?.[0]?.id || "";

  const previewMutation = useMutation({
    mutationFn: previewSubscriptionFn,
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  const createSubMutation = useMutation({
    mutationFn: createSubscriptionFn,
    onSuccess: async (res) => {
      setCreatedSub(res);
      await queryClient.invalidateQueries({ queryKey: membershipKeys.subscriptions.all() });
      toast.success(t("subscriptions.toast.created", { number: res.subscriptionNumber }));
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  const payMutation = useMutation({
    mutationFn: recordPaymentFn,
    onSuccess: async (res) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: membershipKeys.subscriptions.all() }),
        queryClient.invalidateQueries({ queryKey: membershipKeys.payments.all() }),
      ]);
      toast.success(
        res.status === "completed"
          ? t("subscriptions.toast.paymentCompleted", {
              status: formatStatusLabel(res.subscriptionStatus, locale, "subscriptions.status"),
            })
          : t("subscriptions.toast.paymentRecordedPending", { number: res.paymentNumber }),
      );
      if (createdSub) {
        await navigate({
          to: "/subscriptions/$subscriptionId",
          params: { subscriptionId: createdSub.id },
        });
      }
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  const canProceed = () => {
    if (step === 0) return Boolean(memberId);
    if (step === 1) return Boolean(planId && effectiveBranchId);
    if (step === 2) return Boolean(startDate);
    if (step === 3) return Boolean(previewMutation.data);
    return true;
  };

  const handleNext = () => {
    if (step === 2 && memberId && planId && effectiveBranchId && startDate) {
      previewMutation.mutate(
        {
          data: {
            memberId,
            planId,
            branchId: effectiveBranchId,
            startDate,
            discountAmount: Number(discountAmount) || 0,
          },
        },
        { onSuccess: () => setStep(3) },
      );
      return;
    }
    setStep((s) => Math.min(STEP_KEYS.length - 1, s + 1));
  };

  const selectedMethod = methodsQuery.data?.find((m) => m.id === effectivePaymentMethodId);
  const preview = previewMutation.data;

  return (
    <div className="space-y-6">
      {/* Stepper */}
      <ol className="flex flex-wrap gap-2">
        {STEP_KEYS.map((key, idx) => (
          <li
            key={key}
            className={`flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium ${
              idx === step
                ? "border-primary bg-primary text-primary-foreground"
                : idx < step
                  ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                  : "text-muted-foreground"
            }`}
          >
            {idx < step ? <Check className="size-3.5" aria-hidden="true" /> : <span>{idx + 1}.</span>}
            {t(key)}
          </li>
        ))}
      </ol>

      <Card>
        <CardHeader>
          <CardTitle>{t(STEP_KEYS[step] ?? STEP_KEYS[0])}</CardTitle>
          <CardDescription>{t("subscriptions.wizard.description")}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {step === 0 ? (
            <div className="space-y-2 max-w-md">
              <Label>{t("subscriptions.wizard.memberRequired")}</Label>
              <Select value={memberId} onValueChange={setMemberId}>
                <SelectTrigger><SelectValue placeholder={t("subscriptions.wizard.selectMember")} /></SelectTrigger>
                <SelectContent>
                  {(membersQuery.data?.items ?? []).map((m) => (
                    <SelectItem key={m.id} value={m.id}>
                      {m.fullName} ({m.memberNumber}) — {formatStatusLabel(m.status, locale, "subscriptions.status")}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}

          {step === 1 ? (
            <div className="grid gap-4 sm:grid-cols-2 max-w-xl">
              <div className="space-y-1.5">
                <Label>{t("subscriptions.wizard.salesBranchRequired")}</Label>
                <Select value={effectiveBranchId} onValueChange={setBranchId}>
                  <SelectTrigger><SelectValue placeholder={t("subscriptions.wizard.selectBranch")} /></SelectTrigger>
                  <SelectContent>
                    {auth.accessibleBranches.map((b) => (
                      <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>{t("subscriptions.wizard.planRequired")}</Label>
                <Select value={planId} onValueChange={setPlanId}>
                  <SelectTrigger><SelectValue placeholder={t("subscriptions.wizard.selectPlan")} /></SelectTrigger>
                  <SelectContent>
                    {(plansQuery.data?.items ?? []).map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.name} — {p.priceLabel} ({p.durationLabel})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          ) : null}

          {step === 2 ? (
            <div className="grid gap-4 sm:grid-cols-2 max-w-xl">
              <div className="space-y-1.5">
                <Label htmlFor="wiz-start">{t("subscriptions.wizard.startDateRequired")}</Label>
                <Input
                  id="wiz-start"
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                />
              </div>
              {auth.hasPermission("subscriptions.discount") ? (
                <div className="space-y-1.5">
                  <Label htmlFor="wiz-disc">{t("subscriptions.wizard.manualDiscount")}</Label>
                  <Input
                    id="wiz-disc"
                    type="number"
                    dir="ltr"
                    min={0}
                    step="0.01"
                    value={discountAmount}
                    onChange={(e) => setDiscountAmount(Number(e.target.value))}
                  />
                </div>
              ) : null}
            </div>
          ) : null}

          {step === 3 && preview ? (
            <div className="space-y-4 text-sm">
              <div className="grid gap-3 sm:grid-cols-2 rounded-md border p-4">
                <div className="sm:col-span-2 flex items-center justify-between gap-2 border-b pb-2">
                  <span className="font-medium">{t("subscriptions.detail.pricingSnapshot")}</span>
                  <Badge variant={preview.taxInclusive ? "secondary" : "outline"}>
                    {preview.taxInclusive
                      ? t("subscriptions.tax.inclusive")
                      : t("subscriptions.tax.exclusive")}
                  </Badge>
                </div>
                <div>
                  <span className="text-muted-foreground">{t("subscriptions.wizard.period")}</span>{" "}
                  {formatLocaleDate(preview.startDate, locale)} {arrow}{" "}
                  {formatLocaleDate(preview.endDate, locale)}
                </div>
                <div>
                  <span className="text-muted-foreground">{t("subscriptions.wizard.duration")}</span>{" "}
                  {formatLocaleNumber(preview.durationValue, locale)}{" "}
                  {formatStatusLabel(preview.durationUnit, locale, "subscriptions.duration")}
                </div>
                <div>
                  <span className="text-muted-foreground">{t("subscriptions.wizard.basePrice")}</span>{" "}
                  <span dir="ltr" className="font-mono tabular-nums">
                    {formatLocaleCurrency(preview.originalPrice, preview.currencyCode, locale)}
                  </span>
                </div>
                <div>
                  <span className="text-muted-foreground">{t("subscriptions.wizard.discount")}</span>{" "}
                  <span dir="ltr" className="font-mono tabular-nums">
                    -{formatLocaleCurrency(preview.discountAmount, preview.currencyCode, locale)}
                  </span>
                </div>
                {preview.taxInclusive ? (
                  <div>
                    <span className="text-muted-foreground">{t("subscriptions.wizard.netExclTax")}</span>{" "}
                    <span dir="ltr" className="font-mono tabular-nums">
                      {formatLocaleCurrency(preview.netExclTax, preview.currencyCode, locale)}
                    </span>
                  </div>
                ) : null}
                <div>
                  <span className="text-muted-foreground">
                    {t("subscriptions.tax.labelWithRateAndMode", {
                      rate: formatLocaleNumber(preview.taxRatePercent, locale),
                      mode: preview.taxInclusive
                        ? t("subscriptions.tax.includedBadge")
                        : t("subscriptions.tax.addedBadge"),
                    })}
                  </span>{" "}
                  <span dir="ltr" className="font-mono tabular-nums">
                    {preview.taxInclusive ? "" : "+"}
                    {formatLocaleCurrency(preview.taxAmount, preview.currencyCode, locale)}
                  </span>
                </div>
                <div className="font-semibold text-base">
                  {t("subscriptions.wizard.totalDue")}{" "}
                  <span dir="ltr" className="font-mono tabular-nums">
                    {formatLocaleCurrency(preview.finalPrice, preview.currencyCode, locale)}
                  </span>
                </div>
              </div>
              {preview.requiresDiscountApproval ? (
                <p className="text-xs text-amber-600 font-medium">
                  {t("subscriptions.wizard.discountApprovalHint")}
                </p>
              ) : null}
              <div className="space-y-1.5">
                <p className="font-medium">
                  {t("subscriptions.wizard.snapshottedBenefits", {
                    count: formatLocaleNumber(preview.benefits.length, locale),
                  })}
                </p>
                <ul className="grid gap-1.5 sm:grid-cols-2">
                  {preview.benefits.map((b) => (
                    <li key={b.benefitCode} className="rounded border px-3 py-1.5 text-xs">
                      {b.benefitName}:{" "}
                      {b.isEnabled
                        ? String((b.configValue as { value?: unknown }).value ?? t("subscriptions.entitlements.included"))
                        : t("common.disabled")}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          ) : null}

          {step === 4 && preview ? (
            <div className="space-y-2 text-sm rounded-md border p-4 max-w-lg">
              <div><span className="text-muted-foreground">{t("subscriptions.col.member")}:</span> <span className="font-medium">{preview.memberName}</span></div>
              <div><span className="text-muted-foreground">{t("subscriptions.col.plan")}:</span> <span className="font-medium">{preview.planName}</span></div>
              <div><span className="text-muted-foreground">{t("subscriptions.col.branch")}:</span> {preview.branchName}</div>
              <div>
                <span className="text-muted-foreground">{t("subscriptions.col.dates")}:</span>{" "}
                {formatLocaleDate(preview.startDate, locale)} {arrow}{" "}
                {formatLocaleDate(preview.endDate, locale)}
              </div>
              <div className="pt-2 border-t font-semibold text-base">
                {t("subscriptions.wizard.fullPaymentRequired")}{" "}
                <span dir="ltr" className="font-mono">
                  {formatLocaleCurrency(preview.finalPrice, preview.currencyCode, locale)}
                </span>
              </div>
            </div>
          ) : null}

          {step === 5 ? (
            <div className="space-y-4">
              {!createdSub ? (
                <div className="space-y-3">
                  <p className="text-sm text-muted-foreground">
                    {t("subscriptions.wizard.confirmPendingBefore")}{" "}
                    <strong>{t("subscriptions.status.pending_payment")}</strong>{" "}
                    {t("subscriptions.wizard.confirmPendingAfter")}
                  </p>
                  <Button
                    disabled={createSubMutation.isPending}
                    onClick={() =>
                      createSubMutation.mutate({
                        data: {
                          memberId,
                          planId,
                          branchId: effectiveBranchId,
                          startDate,
                          discountAmount: Number(discountAmount) || 0,
                          idempotencyKey: subIdempotencyKey,
                        },
                      })
                    }
                  >
                    {createSubMutation.isPending ? t("common.creating") : t("subscriptions.new")}
                  </Button>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="rounded-md border border-emerald-500/40 bg-emerald-500/5 p-3 text-sm">
                    {t("subscriptions.wizard.createdBanner", { number: createdSub.subscriptionNumber })}{" "}
                    <strong dir="ltr" className="font-mono">
                      {formatLocaleCurrency(createdSub.finalPrice, createdSub.currencyCode, locale)}
                    </strong>
                  </div>

                  {auth.hasPermission("payments.create") && methodsQuery.data ? (
                    <div className="grid gap-3 sm:grid-cols-2 max-w-xl">
                      <div className="space-y-1.5">
                        <Label>{t("subscriptions.dialog.paymentMethod")}</Label>
                        <Select value={effectivePaymentMethodId} onValueChange={setPaymentMethodId}>
                          <SelectTrigger><SelectValue /></SelectTrigger>
                          <SelectContent>
                            {methodsQuery.data.map((m) => (
                              <SelectItem key={m.id} value={m.id}>
                                {m.name} {m.requiresVerification ? t("subscriptions.dialog.requiresVerification") : ""}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="wiz-txref">
                          {selectedMethod?.requiresReference
                            ? t("subscriptions.dialog.txRefRequired")
                            : t("subscriptions.dialog.txRefOptional")}
                        </Label>
                        <Input
                          id="wiz-txref"
                          dir="ltr"
                          value={txRef}
                          onChange={(e) => setTxRef(e.target.value)}
                          placeholder={t("subscriptions.wizard.txRefPlaceholder")}
                        />
                      </div>
                      <div className="sm:col-span-2 flex flex-wrap gap-2">
                        <Button
                          disabled={payMutation.isPending || !effectivePaymentMethodId}
                          onClick={() =>
                            payMutation.mutate({
                              data: {
                                subscriptionId: createdSub.id,
                                paymentMethodId: effectivePaymentMethodId,
                                amount: Number(createdSub.finalPrice),
                                currencyCode: createdSub.currencyCode,
                                transactionReference: txRef.trim() || null,
                                markCompleted: !selectedMethod?.requiresVerification && markCompleted,
                                idempotencyKey: payIdempotencyKey,
                              },
                            })
                          }
                        >
                          {payMutation.isPending
                            ? t("subscriptions.wizard.processing")
                            : selectedMethod?.requiresVerification
                              ? t("subscriptions.wizard.submitPendingPayment")
                              : t("subscriptions.wizard.recordAndActivate")}
                        </Button>
                        <Button
                          variant="outline"
                          onClick={() =>
                            void navigate({
                              to: "/subscriptions/$subscriptionId",
                              params: { subscriptionId: createdSub.id },
                            })
                          }
                        >
                          {t("subscriptions.wizard.payLater")}
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <Button
                      onClick={() =>
                        void navigate({
                          to: "/subscriptions/$subscriptionId",
                          params: { subscriptionId: createdSub.id },
                        })
                      }
                    >
                      {t("subscriptions.wizard.viewSubscription")}
                    </Button>
                  )}
                </div>
              )}
            </div>
          ) : null}
        </CardContent>
      </Card>

      {step < 5 ? (
        <div className="flex items-center justify-between">
          <Button
            type="button"
            variant="outline"
            disabled={step === 0}
            onClick={() => setStep((s) => Math.max(0, s - 1))}
          >
            <ChevronLeft className="size-4 rtl:rotate-180" aria-hidden="true" />
            {t("common.previous")}
          </Button>
          <Button
            type="button"
            disabled={!canProceed() || previewMutation.isPending}
            onClick={handleNext}
          >
            {previewMutation.isPending ? t("subscriptions.wizard.calculating") : t("common.next")}
            <ChevronRight className="size-4 rtl:rotate-180" aria-hidden="true" />
          </Button>
        </div>
      ) : null}
    </div>
  );
}
