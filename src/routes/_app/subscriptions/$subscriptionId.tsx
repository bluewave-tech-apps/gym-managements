import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, Snowflake, RotateCw } from "lucide-react";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { PermissionGuard, ProtectedRoute } from "@/components/auth/permission-guard";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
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
import { paymentMethodsQueryOptions } from "@/features/payments/queries";
import {
  FreezeSubscriptionDialog,
  RenewSubscriptionDialog,
} from "@/features/subscriptions/components/renew-freeze-dialogs";
import {
  SubscriptionBranchAccessTab,
  SubscriptionGuestPassesTab,
} from "@/features/subscriptions/components/subscription-access-guest-tabs";
import {
  SubscriptionEntitlementsTab,
  SubscriptionUsageTab,
} from "@/features/subscriptions/components/subscription-entitlements-tabs";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { requestCancellationFn } from "@/server/functions/cancellations";
import { subscriptionDetailsQueryOptions } from "@/features/subscriptions/queries";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useAuthorization } from "@/hooks/use-permission";
import { useI18n } from "@/lib/i18n";
import { formatStatusLabel } from "@/lib/i18n/index";
import {
  formatLocaleCurrency,
  formatLocaleDate,
  formatLocaleDateTime,
  formatLocaleNumber,
  getLocalizedErrorMessage,
} from "@/lib/i18n-utils";
import { membershipKeys } from "@/lib/query-keys";
import { addDays } from "@/server/memberships/dates";
import { recordPaymentFn } from "@/server/functions/payments";
import {
  cancelSubscriptionFn,
  resumeSubscriptionEarlyFn,
  suspendSubscriptionFn,
} from "@/server/functions/subscriptions";

export const Route = createFileRoute("/_app/subscriptions/$subscriptionId")({
  head: () => ({ meta: [{ title: `Subscription Details · ${APP_NAME}` }] }),
  component: SubscriptionDetailPage,
});

function SubscriptionDetailPage() {
  const { t, locale, dir } = useI18n();
  useDocumentTitle("subscriptions.detail.title");
  const { subscriptionId } = Route.useParams();
  const auth = useAuthorization();
  const queryClient = useQueryClient();
  const arrow = dir === "rtl" ? "←" : "→";

  const [renewOpen, setRenewOpen] = React.useState(false);
  const [freezeOpen, setFreezeOpen] = React.useState(false);
  const [reasonDialog, setReasonDialog] = React.useState<"cancel" | "suspend" | "request_cancel" | null>(null);
  const [actionReason, setActionReason] = React.useState("");
  const [payOpen, setPayOpen] = React.useState(false);
  const [payMethodId, setPayMethodId] = React.useState("");
  const [payRef, setPayRef] = React.useState("");
  const [payKey] = React.useState(() => crypto.randomUUID());

  const subQuery = useQuery(subscriptionDetailsQueryOptions(subscriptionId));
  const methodsQuery = useQuery({
    ...paymentMethodsQueryOptions,
    enabled: auth.hasAnyPermission(["payments.view", "payments.create"]),
  });

  const effectivePayMethodId = payMethodId || methodsQuery.data?.[0]?.id || "";

  const invalidate = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: membershipKeys.subscriptions.all() }),
      queryClient.invalidateQueries({ queryKey: membershipKeys.payments.all() }),
    ]);
  };

  const payMutation = useMutation({
    mutationFn: recordPaymentFn,
    onSuccess: async (res) => {
      toast.success(
        res.status === "completed"
          ? t("subscriptions.toast.paymentCompleted", {
              status: formatStatusLabel(res.subscriptionStatus, locale, "subscriptions.status"),
            })
          : t("subscriptions.toast.paymentPending"),
      );
      setPayOpen(false);
      await invalidate();
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  const resumeMutation = useMutation({
    mutationFn: resumeSubscriptionEarlyFn,
    onSuccess: async (res) => {
      toast.success(
        t("subscriptions.toast.resumedEarly", {
          days: formatLocaleNumber(res.actualDays, locale),
          date: formatLocaleDate(res.newEndDate, locale),
        }),
      );
      await invalidate();
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  const statusMutation = useMutation({
    mutationFn: async (vars: { type: "cancel" | "suspend" | "request_cancel"; reason: string }) => {
      if (vars.type === "request_cancel") {
        return requestCancellationFn({
          data: { subscriptionId, reason: vars.reason, idempotencyKey: crypto.randomUUID() },
        });
      }
      if (vars.type === "cancel") {
        return cancelSubscriptionFn({ data: { subscriptionId, reason: vars.reason } });
      }
      return suspendSubscriptionFn({ data: { subscriptionId, reason: vars.reason } });
    },
    onSuccess: async () => {
      toast.success(t("subscriptions.toast.statusUpdated"));
      setReasonDialog(null);
      setActionReason("");
      await invalidate();
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  if (subQuery.isPending) return <Skeleton className="h-64 w-full" />;
  if (subQuery.isError) return <ErrorState error={subQuery.error} onRetry={() => void subQuery.refetch()} />;

  const sub = subQuery.data;
  const activeFreeze = sub.freezes.find((f) => f.status === "active");
  const selectedMethod = methodsQuery.data?.find((m) => m.id === effectivePayMethodId);

  const reasonDialogTitle =
    reasonDialog === "cancel"
      ? t("subscriptions.dialog.cancelTitle")
      : reasonDialog === "suspend"
        ? t("subscriptions.dialog.suspendTitle")
        : t("subscriptions.dialog.requestCancelTitle");

  return (
    <ProtectedRoute permission="subscriptions.view" screenCode="SCR-SUB-03">
      <div className="space-y-6">
        <PageHeader
          title={`${sub.subscriptionNumber} — ${sub.plan.name}`}
          description={`${sub.member.fullName} (${sub.member.memberNumber}) · ${sub.branch.name}`}
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <Button asChild variant="outline" size="sm">
                <Link to="/subscriptions">
                  <ArrowLeft className="size-4 rtl:rotate-180" aria-hidden="true" />
                  {t("subscriptions.title")}
                </Link>
              </Button>
              {sub.status === "pending_payment" && sub.pricing ? (
                <PermissionGuard permission="payments.create">
                  <Button asChild size="sm">
                    <Link to="/payments/new" search={{ subscriptionId: sub.id }}>
                      {t("subscriptions.action.recordFullPayment")}
                    </Link>
                  </Button>
                </PermissionGuard>
              ) : null}
              {sub.status === "active" || sub.status === "expired" ? (
                <PermissionGuard permission="subscriptions.renew">
                  <Button size="sm" variant="outline" onClick={() => setRenewOpen(true)}>
                    <RotateCw className="size-4" aria-hidden="true" />
                    {t("subscriptions.action.renew")}
                  </Button>
                </PermissionGuard>
              ) : null}
              {sub.status === "active" ? (
                <PermissionGuard permission="subscriptions.freeze">
                  <Button size="sm" variant="outline" onClick={() => setFreezeOpen(true)}>
                    <Snowflake className="size-4" aria-hidden="true" />
                    {t("subscriptions.action.freezeShort")}
                  </Button>
                </PermissionGuard>
              ) : null}
              {sub.status === "frozen" && activeFreeze ? (
                <PermissionGuard permission="subscriptions.freeze">
                  <Button
                    size="sm"
                    disabled={resumeMutation.isPending}
                    onClick={() =>
                      resumeMutation.mutate({
                        data: { subscriptionId: sub.id, freezeId: activeFreeze.id },
                      })
                    }
                  >
                    {t("subscriptions.action.resumeEarly")}
                  </Button>
                </PermissionGuard>
              ) : null}
              {sub.status === "active" || sub.status === "scheduled" ? (
                <PermissionGuard permission="subscriptions.suspend">
                  <Button size="sm" variant="outline" onClick={() => setReasonDialog("suspend")}>
                    {t("subscriptions.action.suspend")}
                  </Button>
                </PermissionGuard>
              ) : null}
              {sub.status !== "cancelled" && sub.status !== "expired" ? (
                ["scheduled", "active", "frozen", "suspended"].includes(sub.status) ? (
                  <PermissionGuard permission="subscription_cancellations.request">
                    <Button size="sm" variant="destructive" onClick={() => setReasonDialog("request_cancel")}>
                      {t("subscriptions.action.requestCancellation")}
                    </Button>
                  </PermissionGuard>
                ) : (
                  <PermissionGuard permission="subscriptions.cancel">
                    <Button size="sm" variant="destructive" onClick={() => setReasonDialog("cancel")}>
                      {t("common.cancel")}
                    </Button>
                  </PermissionGuard>
                )
              ) : null}
            </div>
          }
        />

        <Tabs defaultValue="overview" className="space-y-4">
          <TabsList className="flex flex-wrap">
            <TabsTrigger value="overview">{t("subscriptions.tab.overview")}</TabsTrigger>
            <TabsTrigger value="entitlements">{t("subscriptions.tab.entitlements")}</TabsTrigger>
            <TabsTrigger value="usage">{t("subscriptions.tab.usageLedger")}</TabsTrigger>
            <TabsTrigger value="branch-access">{t("subscriptions.tab.branchAccess")}</TabsTrigger>
            <TabsTrigger value="guest-passes">{t("subscriptions.tab.guestPasses")}</TabsTrigger>
          </TabsList>

          <TabsContent value="entitlements">
            <SubscriptionEntitlementsTab subscriptionId={sub.id} branchId={sub.branch.id} />
          </TabsContent>

          <TabsContent value="usage">
            <SubscriptionUsageTab subscriptionId={sub.id} />
          </TabsContent>

          <TabsContent value="branch-access">
            <SubscriptionBranchAccessTab subscriptionId={sub.id} />
          </TabsContent>

          <TabsContent value="guest-passes">
            <SubscriptionGuestPassesTab subscriptionId={sub.id} subscriptionStatus={sub.status} />
          </TabsContent>

          <TabsContent value="overview" className="space-y-4">
            <div className="grid gap-4 md:grid-cols-3">
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">{t("subscriptions.detail.lifecycleStatus")}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge>{formatStatusLabel(sub.status, locale, "subscriptions.status")}</Badge>
                    <Badge variant="outline">
                      {t("subscriptions.detail.paymentBadge", {
                        status: formatStatusLabel(sub.paymentStatus, locale, "subscriptions.status"),
                      })}
                    </Badge>
                  </div>
                  <div>{t("subscriptions.detail.start")} {formatLocaleDate(sub.startDate, locale)}</div>
                  <div>
                    {t("subscriptions.detail.end")} {formatLocaleDate(sub.endDate, locale)}{" "}
                    {t("subscriptions.detail.origEnd", {
                      date: formatLocaleDate(sub.originalEndDate, locale),
                    })}
                  </div>
                  {sub.statusReason ? (
                    <p className="text-xs text-muted-foreground">{sub.statusReason}</p>
                  ) : null}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-base">{t("subscriptions.detail.freezeAllowance")}</CardTitle>
                  <CardDescription>{t("subscriptions.detail.fromImmutableSnapshot")}</CardDescription>
                </CardHeader>
                <CardContent className="space-y-1 text-sm">
                  <div>
                    {t("subscriptions.detail.daysUsed", {
                      used: formatLocaleNumber(sub.freezeAllowance.usedDays, locale),
                      max: formatLocaleNumber(sub.freezeAllowance.maxDays, locale),
                    })}
                  </div>
                  <div>
                    {t("subscriptions.detail.freezesUsed", {
                      used: formatLocaleNumber(sub.freezeAllowance.usedCount, locale),
                      max: formatLocaleNumber(sub.freezeAllowance.maxCount, locale),
                    })}
                  </div>
                </CardContent>
              </Card>

              {sub.canViewPayments && sub.pricing ? (
                <Card>
                  <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
                    <CardTitle className="text-base">{t("subscriptions.detail.pricingSnapshot")}</CardTitle>
                    <Badge variant={sub.pricing.taxInclusive ? "secondary" : "outline"}>
                      {sub.pricing.taxInclusive
                        ? t("subscriptions.tax.inclusive")
                        : t("subscriptions.tax.exclusive")}
                    </Badge>
                  </CardHeader>
                  <CardContent className="space-y-1 text-sm">
                    <div className="flex items-center justify-between gap-2">
                      <span>{t("subscriptions.detail.base")}</span>
                      <span dir="ltr" className="font-mono tabular-nums">
                        {formatLocaleCurrency(sub.pricing.originalPrice, sub.pricing.currencyCode, locale)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span>{t("subscriptions.detail.discount")}</span>
                      <span dir="ltr" className="font-mono tabular-nums">
                        -{formatLocaleCurrency(sub.pricing.discountAmount, sub.pricing.currencyCode, locale)}
                      </span>
                    </div>
                    {sub.pricing.taxInclusive ? (
                      <div className="flex items-center justify-between gap-2 text-muted-foreground">
                        <span>{t("subscriptions.detail.netExclTax")}</span>
                        <span dir="ltr" className="font-mono tabular-nums">
                          {formatLocaleCurrency(sub.pricing.netExclTax, sub.pricing.currencyCode, locale)}
                        </span>
                      </div>
                    ) : null}
                    <div className="flex items-center justify-between gap-2">
                      <span>
                        {t("subscriptions.tax.labelWithRateAndMode", {
                          rate: formatLocaleNumber(sub.pricing.taxRatePercent, locale),
                          mode: sub.pricing.taxInclusive
                            ? t("subscriptions.tax.includedBadge")
                            : t("subscriptions.tax.addedBadge"),
                        })}
                      </span>
                      <span dir="ltr" className="font-mono tabular-nums">
                        {sub.pricing.taxInclusive ? "" : "+"}
                        {formatLocaleCurrency(sub.pricing.taxAmount, sub.pricing.currencyCode, locale)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 border-t pt-1 font-semibold">
                      <span>{t("subscriptions.detail.final")}</span>
                      <span dir="ltr" className="font-mono tabular-nums">
                        {formatLocaleCurrency(sub.pricing.finalPrice, sub.pricing.currencyCode, locale)}
                      </span>
                    </div>
                  </CardContent>
                </Card>
              ) : null}
            </div>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">{t("subscriptions.detail.benefitSnapshots")}</CardTitle>
                <CardDescription>{t("subscriptions.detail.benefitSnapshotsDesc")}</CardDescription>
              </CardHeader>
              <CardContent>
                {sub.benefitSnapshots.length === 0 ? (
                  <p className="text-sm text-muted-foreground">{t("subscriptions.detail.noBenefitSnapshots")}</p>
                ) : (
                  <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {sub.benefitSnapshots.map((b) => (
                      <div key={b.id} className="rounded-md border p-3 text-sm">
                        <div className="font-medium">{b.benefitName}</div>
                        <div className="text-xs text-muted-foreground">
                          {b.isEnabled
                            ? String((b.configValue as { value?: unknown }).value ?? t("common.enabled"))
                            : t("common.disabled")}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>

            {sub.canViewPayments ? (
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">{t("subscriptions.detail.payments")}</CardTitle>
                </CardHeader>
                <CardContent>
                  {sub.payments.length === 0 ? (
                    <p className="text-sm text-muted-foreground">{t("subscriptions.detail.noPayments")}</p>
                  ) : (
                    <div className="space-y-2">
                      {sub.payments.map((p) => (
                        <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-sm">
                          <div>
                            <Link
                              to="/payments/$paymentId"
                              params={{ paymentId: p.id }}
                              dir="ltr"
                              className="inline-block font-mono text-xs font-medium text-primary hover:underline"
                            >
                              {p.paymentNumber}
                            </Link>
                            <p className="text-xs text-muted-foreground">{p.methodName}</p>
                          </div>
                          <div className="flex items-center gap-2">
                            <span dir="ltr" className="font-mono text-xs">
                              {formatLocaleCurrency(p.amount, p.currencyCode, locale)}
                            </span>
                            <Badge variant="outline">
                              {formatStatusLabel(p.status, locale, "subscriptions.status")}
                            </Badge>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            ) : null}

            <Card>
              <CardHeader>
                <CardTitle className="text-base">{t("subscriptions.detail.statusHistory")}</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="space-y-2">
                  {sub.statusHistory.map((h) => (
                    <div key={h.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-sm">
                      <div>
                        <span className="text-xs font-medium">
                          {formatStatusLabel(h.fromStatus ?? "new", locale, "subscriptions.status")}{" "}
                          {arrow}{" "}
                          {formatStatusLabel(h.toStatus, locale, "subscriptions.status")}
                        </span>
                        {h.reason ? <p className="text-xs text-muted-foreground">{h.reason}</p> : null}
                      </div>
                      <span className="text-xs text-muted-foreground">
                        {formatStatusLabel(h.source, locale, "subscriptions.source")} · {h.actorName} ·{" "}
                        {formatLocaleDateTime(h.createdAt, locale)}
                      </span>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>

        <RenewSubscriptionDialog
          open={renewOpen}
          onOpenChange={setRenewOpen}
          subscriptionId={sub.id}
          defaultStartDate={addDays(sub.endDate, 1)}
        />

        <FreezeSubscriptionDialog
          open={freezeOpen}
          onOpenChange={setFreezeOpen}
          subscriptionId={sub.id}
          remainingDays={sub.freezeAllowance.remainingDays}
          remainingCount={sub.freezeAllowance.remainingCount}
        />

        <Dialog open={reasonDialog !== null} onOpenChange={(o) => !o && setReasonDialog(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{reasonDialogTitle}</DialogTitle>
            </DialogHeader>
            <div className="space-y-2">
              <Label htmlFor="sub-reason">{t("subscriptions.dialog.reasonRequired")}</Label>
              <Textarea id="sub-reason" value={actionReason} onChange={(e) => setActionReason(e.target.value)} />
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setReasonDialog(null)}>{t("common.cancel")}</Button>
              <Button
                variant={reasonDialog === "cancel" || reasonDialog === "request_cancel" ? "destructive" : "default"}
                disabled={statusMutation.isPending || actionReason.trim().length < 3}
                onClick={() =>
                  reasonDialog && statusMutation.mutate({ type: reasonDialog, reason: actionReason.trim() })
                }
              >
                {t("common.confirm")}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {sub.pricing ? (
          <Dialog open={payOpen} onOpenChange={setPayOpen}>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>{t("subscriptions.action.recordFullPayment")}</DialogTitle>
              </DialogHeader>
              <div className="space-y-3">
                <div className="text-sm">
                  {t("subscriptions.dialog.fullAmountDue")}{" "}
                  <strong dir="ltr" className="font-mono">
                    {formatLocaleCurrency(sub.pricing.finalPrice, sub.pricing.currencyCode, locale)}
                  </strong>
                </div>
                <div className="space-y-1.5">
                  <Label>{t("subscriptions.dialog.paymentMethod")}</Label>
                  <Select value={effectivePayMethodId} onValueChange={setPayMethodId}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {(methodsQuery.data ?? []).map((m) => (
                        <SelectItem key={m.id} value={m.id}>
                          {m.name} {m.requiresVerification ? t("subscriptions.dialog.requiresVerification") : ""}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="pay-ref">
                    {selectedMethod?.requiresReference
                      ? t("subscriptions.dialog.txRefRequired")
                      : t("subscriptions.dialog.txRefOptional")}
                  </Label>
                  <Input id="pay-ref" dir="ltr" value={payRef} onChange={(e) => setPayRef(e.target.value)} />
                </div>
              </div>
              <DialogFooter>
                <Button variant="outline" onClick={() => setPayOpen(false)}>{t("common.cancel")}</Button>
                <Button
                  disabled={payMutation.isPending || !effectivePayMethodId}
                  onClick={() =>
                    payMutation.mutate({
                      data: {
                        subscriptionId: sub.id,
                        paymentMethodId: effectivePayMethodId,
                        amount: Number(sub.pricing!.finalPrice),
                        currencyCode: sub.pricing!.currencyCode,
                        transactionReference: payRef.trim() || null,
                        markCompleted: !selectedMethod?.requiresVerification,
                        idempotencyKey: payKey,
                      },
                    })
                  }
                >
                  {selectedMethod?.requiresVerification
                    ? t("subscriptions.dialog.submitPendingPayment")
                    : t("subscriptions.dialog.completePayment")}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        ) : null}
      </div>
    </ProtectedRoute>
  );
}
