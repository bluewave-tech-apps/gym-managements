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
import { MoneyDisplay } from "@/features/finance/components/money-display";
import { ProofUploader, type ProofFilePayload } from "@/features/finance/components/proof-uploader";
import { myActiveShiftQueryOptions } from "@/features/finance/queries";
import { paymentMethodsQueryOptions } from "@/features/payments/queries";
import { subscriptionDetailsQueryOptions, subscriptionsListQueryOptions } from "@/features/subscriptions/queries";
import { getErrorMessage } from "@/lib/errors";
import { useI18n } from "@/lib/i18n";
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
  const { t } = useI18n();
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

  const submitMutation = useMutation({
    mutationFn: async () => {
      if (!sub?.pricing || !selectedMethod) throw new Error("Select a pending subscription and payment method.");
      if (isOffline) {
        if (!syncState.activeUserId || !syncState.activeOrgId) {
          throw new Error("Offline session is unavailable. Please reconnect and sign in.");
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
          ? `Payment ${res.paymentNumber} completed — Invoice ${res.invoiceNumber ?? ""} & Receipt ${res.receiptNumber ?? ""} issued`
          : `Bank transfer ${res.paymentNumber} submitted for verification`,
      );
      await navigate({ to: "/payments/$paymentId", params: { paymentId: res.id } });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const canSubmit = isOffline
    ? Boolean(sub?.pricing && selectedMethod && sub.status === "pending_payment")
    : Boolean(sub?.pricing && selectedMethod && sub.status === "pending_payment") &&
      (!isCash || Boolean(shift)) &&
      (!isTransfer || transferRef.trim().length >= 3);

  return (
    <ProtectedRoute permission="payments.create" screenCode="SCR-PAY-03">
      <div className="space-y-6 max-w-3xl">
        <PageHeader
          title="Record Payment"
          description="Authoritative full-amount checkout for pending membership subscriptions (V1: Cash & Bank Transfer only)."
          actions={
            <Button asChild variant="outline" size="sm">
              <Link to="/payments">
                <ArrowLeft className="size-4" aria-hidden="true" />
                Back to Payments
              </Link>
            </Button>
          }
        />

        <Card>
          <CardHeader>
            <CardTitle className="text-base">1. Subscription & Member</CardTitle>
            <CardDescription>Select a subscription awaiting payment. Prices are enforced server-side.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="sub-select">Pending Subscription *</Label>
              <Select value={subscriptionId} onValueChange={setSubscriptionId}>
                <SelectTrigger id="sub-select"><SelectValue placeholder="Choose a pending subscription…" /></SelectTrigger>
                <SelectContent>
                  {(pendingSubsQuery.data?.items ?? []).map((item) => (
                    <SelectItem key={item.id} value={item.id}>
                      {item.subscriptionNumber} · {item.memberName} · {item.planName} ({item.finalPrice} {item.currencyCode})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {sub && sub.pricing ? (
              <div className="rounded-md border bg-muted/40 p-4 grid gap-2 sm:grid-cols-2 text-sm">
                <div><span className="text-muted-foreground">Member:</span> <strong>{sub.member.fullName}</strong> ({sub.member.memberNumber})</div>
                <div><span className="text-muted-foreground">Branch:</span> {sub.branch.name}</div>
                <div><span className="text-muted-foreground">Plan:</span> {sub.plan.name}</div>
                <div><span className="text-muted-foreground">Period:</span> {sub.startDate} → {sub.endDate}</div>
                <div className="sm:col-span-2 border-t pt-2 mt-1 flex flex-wrap justify-between gap-2">
                  <div className="text-xs text-muted-foreground space-x-3">
                    <span>Base: {sub.pricing.originalPrice}</span>
                    <span>Discount: -{sub.pricing.discountAmount}</span>
                    <span>Tax: +{sub.pricing.taxAmount}</span>
                  </div>
                  <div className="text-base font-semibold">
                    Amount Due: <MoneyDisplay amount={sub.pricing.finalPrice} currencyCode={sub.pricing.currencyCode} />
                  </div>
                </div>
              </div>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">2. Payment Method & Details</CardTitle>
            <CardDescription>Full payment only. Partial payments are not supported in V1.</CardDescription>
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
                      <p className="font-medium text-sm">{m.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {m.requiresVerification ? "Requires manager verification" : "Immediate atomic confirmation"}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>

            {isCash ? (
              shift ? (
                <Alert>
                  <CheckCircle2 className="size-4" />
                  <AlertTitle>Active Cash Shift Ready</AlertTitle>
                  <AlertDescription>
                    Shift <span className="font-mono">{shift.shiftNumber}</span> · {shift.registerName} ({shift.registerCode}) · Expected drawer: <MoneyDisplay amount={shift.expectedClosingBalance} currencyCode={shift.currencyCode} />
                  </AlertDescription>
                </Alert>
              ) : (
                <Alert variant="destructive">
                  <AlertCircle className="size-4" />
                  <AlertTitle>No Open Cash Shift</AlertTitle>
                  <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
                    <span>Cash payments require an active cash register shift assigned to you for this branch.</span>
                    <Button asChild size="sm" variant="outline">
                      <Link to="/cash/shifts">Open Cash Shift</Link>
                    </Button>
                  </AlertDescription>
                </Alert>
              )
            ) : null}

            {isTransfer ? (
              <div className="space-y-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="tx-ref">Transfer Reference *</Label>
                    <Input id="tx-ref" value={transferRef} onChange={(e) => setTransferRef(e.target.value)} placeholder="e.g. TRX-987654321" />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="tx-bank">Bank Name</Label>
                    <Input id="tx-bank" value={bankName} onChange={(e) => setBankName(e.target.value)} placeholder="e.g. CIB, NBE, Banque Misr" />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="tx-date">Transfer Date</Label>
                    <Input id="tx-date" type="date" value={transferDate} onChange={(e) => setTransferDate(e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="tx-last4">Sender Account Last 4 Digits</Label>
                    <Input id="tx-last4" maxLength={4} value={last4} onChange={(e) => setLast4(e.target.value.replace(/\D/g, ""))} placeholder="1234" />
                  </div>
                </div>
                <ProofUploader value={proof} onChange={setProof} required />
                <p className="text-xs text-muted-foreground">
                  Bank transfers enter <strong>Awaiting Verification</strong>. An authorized manager or accountant (different from you) must verify receipt before the subscription activates or invoice/receipt are issued.
                </p>
              </div>
            ) : null}

            <div className="space-y-1.5">
              <Label htmlFor="pay-notes">Notes (optional)</Label>
              <Textarea id="pay-notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} />
            </div>

            {isOffline ? (
              <Alert className="border-amber-500/40 bg-amber-500/10 text-amber-900 dark:text-amber-200">
                <AlertCircle className="size-4" />
                <AlertTitle>Offline Mode — Provisional Intent Only</AlertTitle>
                <AlertDescription>{t("sync.paymentNotice")}</AlertDescription>
              </Alert>
            ) : null}

            <div className="flex justify-end gap-2 pt-2">
              <Button asChild variant="outline"><Link to="/payments">Cancel</Link></Button>
              <Button disabled={!canSubmit || submitMutation.isPending} onClick={() => submitMutation.mutate()}>
                {submitMutation.isPending
                  ? "Submitting…"
                  : isOffline
                    ? "Save Provisional Payment Intent"
                    : isTransfer
                      ? "Submit for Verification"
                      : "Confirm Cash Payment & Issue Docs"}
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    </ProtectedRoute>
  );
}
