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
import { useAuthorization } from "@/hooks/use-permission";
import { useI18n } from "@/lib/i18n";
import { getErrorMessage } from "@/lib/errors";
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
  const { t } = useI18n();
  const { subscriptionId } = Route.useParams();
  const auth = useAuthorization();
  const queryClient = useQueryClient();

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
          ? `Payment completed — subscription is now ${res.subscriptionStatus}`
          : "Pending payment recorded for verification",
      );
      setPayOpen(false);
      await invalidate();
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const resumeMutation = useMutation({
    mutationFn: resumeSubscriptionEarlyFn,
    onSuccess: async (res) => {
      toast.success(`Resumed early (${res.actualDays} day(s) used; new end date ${res.newEndDate})`);
      await invalidate();
    },
    onError: (err) => toast.error(getErrorMessage(err)),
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
      toast.success("Subscription status updated");
      setReasonDialog(null);
      setActionReason("");
      await invalidate();
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  if (subQuery.isPending) return <Skeleton className="h-64 w-full" />;
  if (subQuery.isError) return <ErrorState error={subQuery.error} onRetry={() => void subQuery.refetch()} />;

  const sub = subQuery.data;
  const activeFreeze = sub.freezes.find((f) => f.status === "active");
  const selectedMethod = methodsQuery.data?.find((m) => m.id === effectivePayMethodId);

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
                      Record Full Payment
                    </Link>
                  </Button>
                </PermissionGuard>
              ) : null}
              {sub.status === "active" || sub.status === "expired" ? (
                <PermissionGuard permission="subscriptions.renew">
                  <Button size="sm" variant="outline" onClick={() => setRenewOpen(true)}>
                    <RotateCw className="size-4" aria-hidden="true" />
                    Renew
                  </Button>
                </PermissionGuard>
              ) : null}
              {sub.status === "active" ? (
                <PermissionGuard permission="subscriptions.freeze">
                  <Button size="sm" variant="outline" onClick={() => setFreezeOpen(true)}>
                    <Snowflake className="size-4" aria-hidden="true" />
                    Freeze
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
                    Resume Early
                  </Button>
                </PermissionGuard>
              ) : null}
              {sub.status === "active" || sub.status === "scheduled" ? (
                <PermissionGuard permission="subscriptions.suspend">
                  <Button size="sm" variant="outline" onClick={() => setReasonDialog("suspend")}>
                    Suspend
                  </Button>
                </PermissionGuard>
              ) : null}
              {sub.status !== "cancelled" && sub.status !== "expired" ? (
                ["scheduled", "active", "frozen", "suspended"].includes(sub.status) ? (
                  <PermissionGuard permission="subscription_cancellations.request">
                    <Button size="sm" variant="destructive" onClick={() => setReasonDialog("request_cancel")}>
                      Request Cancellation
                    </Button>
                  </PermissionGuard>
                ) : (
                  <PermissionGuard permission="subscriptions.cancel">
                    <Button size="sm" variant="destructive" onClick={() => setReasonDialog("cancel")}>
                      Cancel
                    </Button>
                  </PermissionGuard>
                )
              ) : null}
            </div>
          }
        />

        <Tabs defaultValue="overview" className="space-y-4">
          <TabsList className="flex flex-wrap">
            <TabsTrigger value="overview">Overview</TabsTrigger>
            <TabsTrigger value="entitlements">Entitlements</TabsTrigger>
            <TabsTrigger value="usage">Usage Ledger</TabsTrigger>
            <TabsTrigger value="branch-access">Branch Access</TabsTrigger>
            <TabsTrigger value="guest-passes">Guest Passes</TabsTrigger>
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
              <CardTitle className="text-base">Lifecycle Status</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              <div className="flex items-center gap-2">
                <Badge className="capitalize">{sub.status.replace(/_/g, " ")}</Badge>
                <Badge variant="outline" className="capitalize">Payment: {sub.paymentStatus}</Badge>
              </div>
              <div>Start: {sub.startDate}</div>
              <div>End: {sub.endDate} (orig: {sub.originalEndDate})</div>
              {sub.statusReason ? (
                <p className="text-xs text-muted-foreground">{sub.statusReason}</p>
              ) : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Freeze Allowance</CardTitle>
              <CardDescription>From immutable snapshot</CardDescription>
            </CardHeader>
            <CardContent className="space-y-1 text-sm">
              <div>Days: {sub.freezeAllowance.usedDays} / {sub.freezeAllowance.maxDays} used</div>
              <div>Freezes: {sub.freezeAllowance.usedCount} / {sub.freezeAllowance.maxCount} used</div>
            </CardContent>
          </Card>

          {sub.canViewPayments && sub.pricing ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Pricing Snapshot</CardTitle>
              </CardHeader>
              <CardContent className="space-y-1 text-sm font-mono">
                <div>Base: {sub.pricing.originalPrice} {sub.pricing.currencyCode}</div>
                <div>Discount: -{sub.pricing.discountAmount}</div>
                <div>Tax: +{sub.pricing.taxAmount}</div>
                <div className="font-semibold border-t pt-1">
                  Final: {sub.pricing.finalPrice} {sub.pricing.currencyCode}
                </div>
              </CardContent>
            </Card>
          ) : null}
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Immutable Benefit Snapshots</CardTitle>
            <CardDescription>Preserved even if the source membership plan changes later.</CardDescription>
          </CardHeader>
          <CardContent>
            {sub.benefitSnapshots.length === 0 ? (
              <p className="text-sm text-muted-foreground">No benefit snapshots.</p>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {sub.benefitSnapshots.map((b) => (
                  <div key={b.id} className="rounded-md border p-3 text-sm">
                    <div className="font-medium">{b.benefitName}</div>
                    <div className="text-xs text-muted-foreground">
                      {b.isEnabled
                        ? String((b.configValue as { value?: unknown }).value ?? "Enabled")
                        : "Disabled"}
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
              <CardTitle className="text-base">Payments</CardTitle>
            </CardHeader>
            <CardContent>
              {sub.payments.length === 0 ? (
                <p className="text-sm text-muted-foreground">No payment records yet.</p>
              ) : (
                <div className="space-y-2">
                  {sub.payments.map((p) => (
                    <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-sm">
                      <div>
                        <Link
                          to="/payments/$paymentId"
                          params={{ paymentId: p.id }}
                          className="font-mono text-xs font-medium text-primary hover:underline"
                        >
                          {p.paymentNumber}
                        </Link>
                        <p className="text-xs text-muted-foreground">{p.methodName}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs">{p.amount} {p.currencyCode}</span>
                        <Badge variant="outline" className="capitalize">{p.status}</Badge>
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
            <CardTitle className="text-base">Status History (Append-Only)</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              {sub.statusHistory.map((h) => (
                <div key={h.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-sm">
                  <div>
                    <span className="font-mono text-xs">
                      {h.fromStatus ?? "new"} → {h.toStatus}
                    </span>
                    {h.reason ? <p className="text-xs text-muted-foreground">{h.reason}</p> : null}
                  </div>
                  <span className="text-xs text-muted-foreground">
                    {h.source} · {h.actorName} · {new Date(h.createdAt).toLocaleString()}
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
              <DialogTitle className="capitalize">{reasonDialog} Subscription</DialogTitle>
            </DialogHeader>
            <div className="space-y-2">
              <Label htmlFor="sub-reason">Reason *</Label>
              <Textarea id="sub-reason" value={actionReason} onChange={(e) => setActionReason(e.target.value)} />
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setReasonDialog(null)}>Cancel</Button>
              <Button
                variant={reasonDialog === "cancel" || reasonDialog === "request_cancel" ? "destructive" : "default"}
                disabled={statusMutation.isPending || actionReason.trim().length < 3}
                onClick={() =>
                  reasonDialog && statusMutation.mutate({ type: reasonDialog, reason: actionReason.trim() })
                }
              >
                Confirm
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {sub.pricing ? (
          <Dialog open={payOpen} onOpenChange={setPayOpen}>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Record Full Payment</DialogTitle>
              </DialogHeader>
              <div className="space-y-3">
                <div className="text-sm">
                  Full amount due: <strong className="font-mono">{sub.pricing.finalPrice} {sub.pricing.currencyCode}</strong>
                </div>
                <div className="space-y-1.5">
                  <Label>Payment Method</Label>
                  <Select value={effectivePayMethodId} onValueChange={setPayMethodId}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {(methodsQuery.data ?? []).map((m) => (
                        <SelectItem key={m.id} value={m.id}>
                          {m.name} {m.requiresVerification ? "(Requires verification)" : ""}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="pay-ref">
                    Transaction Reference {selectedMethod?.requiresReference ? "*" : "(optional)"}
                  </Label>
                  <Input id="pay-ref" value={payRef} onChange={(e) => setPayRef(e.target.value)} />
                </div>
              </div>
              <DialogFooter>
                <Button variant="outline" onClick={() => setPayOpen(false)}>Cancel</Button>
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
                  {selectedMethod?.requiresVerification ? "Submit Pending Payment" : "Complete Payment"}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        ) : null}
      </div>
    </ProtectedRoute>
  );
}
