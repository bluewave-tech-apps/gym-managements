import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { Check, ChevronLeft, ChevronRight } from "lucide-react";
import { toast } from "sonner";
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
import { getErrorMessage } from "@/lib/errors";
import { membershipKeys } from "@/lib/query-keys";
import { recordPaymentFn } from "@/server/functions/payments";
import { createSubscriptionFn, previewSubscriptionFn } from "@/server/functions/subscriptions";

const STEPS = [
  "Select Member",
  "Select Plan",
  "Duration & Dates",
  "Benefits & Pricing",
  "Summary",
  "Confirm & Pay",
] as const;

export function SubscriptionWizard({ defaultMemberId }: { defaultMemberId?: string }) {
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
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const createSubMutation = useMutation({
    mutationFn: createSubscriptionFn,
    onSuccess: async (res) => {
      setCreatedSub(res);
      await queryClient.invalidateQueries({ queryKey: membershipKeys.subscriptions.all() });
      toast.success(`Subscription ${res.subscriptionNumber} created`);
    },
    onError: (err) => toast.error(getErrorMessage(err)),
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
          ? `Payment completed — subscription is now ${res.subscriptionStatus}`
          : `Payment ${res.paymentNumber} recorded (pending verification)`,
      );
      if (createdSub) {
        await navigate({
          to: "/subscriptions/$subscriptionId",
          params: { subscriptionId: createdSub.id },
        });
      }
    },
    onError: (err) => toast.error(getErrorMessage(err)),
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
    setStep((s) => Math.min(STEPS.length - 1, s + 1));
  };

  const selectedMethod = methodsQuery.data?.find((m) => m.id === effectivePaymentMethodId);
  const preview = previewMutation.data;

  return (
    <div className="space-y-6">
      {/* Stepper */}
      <ol className="flex flex-wrap gap-2">
        {STEPS.map((label, idx) => (
          <li
            key={label}
            className={`flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium ${
              idx === step
                ? "border-primary bg-primary text-primary-foreground"
                : idx < step
                  ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                  : "text-muted-foreground"
            }`}
          >
            {idx < step ? <Check className="size-3.5" aria-hidden="true" /> : <span>{idx + 1}.</span>}
            {label}
          </li>
        ))}
      </ol>

      <Card>
        <CardHeader>
          <CardTitle>{STEPS[step]}</CardTitle>
          <CardDescription>
            Idempotent wizard — navigating steps never creates duplicate subscriptions.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {step === 0 ? (
            <div className="space-y-2 max-w-md">
              <Label>Member *</Label>
              <Select value={memberId} onValueChange={setMemberId}>
                <SelectTrigger><SelectValue placeholder="Select member" /></SelectTrigger>
                <SelectContent>
                  {(membersQuery.data?.items ?? []).map((m) => (
                    <SelectItem key={m.id} value={m.id}>
                      {m.fullName} ({m.memberNumber}) — {m.status}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}

          {step === 1 ? (
            <div className="grid gap-4 sm:grid-cols-2 max-w-xl">
              <div className="space-y-1.5">
                <Label>Sales Branch *</Label>
                <Select value={effectiveBranchId} onValueChange={setBranchId}>
                  <SelectTrigger><SelectValue placeholder="Select branch" /></SelectTrigger>
                  <SelectContent>
                    {auth.accessibleBranches.map((b) => (
                      <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Membership Plan *</Label>
                <Select value={planId} onValueChange={setPlanId}>
                  <SelectTrigger><SelectValue placeholder="Select plan" /></SelectTrigger>
                  <SelectContent>
                    {(plansQuery.data?.items ?? []).map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.name} — {p.basePrice} {p.currencyCode} ({p.durationValue} {p.durationUnit})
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
                <Label htmlFor="wiz-start">Start Date *</Label>
                <Input
                  id="wiz-start"
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                />
              </div>
              {auth.hasPermission("subscriptions.discount") ? (
                <div className="space-y-1.5">
                  <Label htmlFor="wiz-disc">Manual Discount</Label>
                  <Input
                    id="wiz-disc"
                    type="number"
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
                <div><span className="text-muted-foreground">Period:</span> {preview.startDate} → {preview.endDate}</div>
                <div><span className="text-muted-foreground">Duration:</span> {preview.durationValue} {preview.durationUnit}</div>
                <div><span className="text-muted-foreground">Base Price:</span> {preview.originalPrice} {preview.currencyCode}</div>
                <div><span className="text-muted-foreground">Discount:</span> -{preview.discountAmount} {preview.currencyCode}</div>
                <div><span className="text-muted-foreground">Tax:</span> +{preview.taxAmount} {preview.currencyCode}</div>
                <div className="font-semibold text-base">
                  Total Due: {preview.finalPrice} {preview.currencyCode}
                </div>
              </div>
              {preview.requiresDiscountApproval ? (
                <p className="text-xs text-amber-600 font-medium">
                  Discount exceeds auto-approval threshold and will open a maker-checker approval request.
                </p>
              ) : null}
              <div className="space-y-1.5">
                <p className="font-medium">Snapshotted Benefits ({preview.benefits.length})</p>
                <ul className="grid gap-1.5 sm:grid-cols-2">
                  {preview.benefits.map((b) => (
                    <li key={b.benefitCode} className="rounded border px-3 py-1.5 text-xs">
                      {b.benefitName}: {b.isEnabled ? String((b.configValue as { value?: unknown }).value ?? "Included") : "Disabled"}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          ) : null}

          {step === 4 && preview ? (
            <div className="space-y-2 text-sm rounded-md border p-4 max-w-lg">
              <div><span className="text-muted-foreground">Member:</span> <span className="font-medium">{preview.memberName}</span></div>
              <div><span className="text-muted-foreground">Plan:</span> <span className="font-medium">{preview.planName}</span></div>
              <div><span className="text-muted-foreground">Sales Branch:</span> {preview.branchName}</div>
              <div><span className="text-muted-foreground">Dates:</span> {preview.startDate} → {preview.endDate}</div>
              <div className="pt-2 border-t font-semibold text-base">
                Full Payment Required: {preview.finalPrice} {preview.currencyCode}
              </div>
            </div>
          ) : null}

          {step === 5 ? (
            <div className="space-y-4">
              {!createdSub ? (
                <div className="space-y-3">
                  <p className="text-sm text-muted-foreground">
                    Confirm to create the subscription in <strong>pending_payment</strong> status with immutable plan & benefit snapshots.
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
                    {createSubMutation.isPending ? "Creating…" : "Create Subscription"}
                  </Button>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="rounded-md border border-emerald-500/40 bg-emerald-500/5 p-3 text-sm">
                    Created <strong>{createdSub.subscriptionNumber}</strong> — Amount due:{" "}
                    <strong className="font-mono">{createdSub.finalPrice} {createdSub.currencyCode}</strong>
                  </div>

                  {auth.hasPermission("payments.create") && methodsQuery.data ? (
                    <div className="grid gap-3 sm:grid-cols-2 max-w-xl">
                      <div className="space-y-1.5">
                        <Label>Payment Method</Label>
                        <Select value={effectivePaymentMethodId} onValueChange={setPaymentMethodId}>
                          <SelectTrigger><SelectValue /></SelectTrigger>
                          <SelectContent>
                            {methodsQuery.data.map((m) => (
                              <SelectItem key={m.id} value={m.id}>
                                {m.name} {m.requiresVerification ? "(Requires verification)" : ""}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="wiz-txref">
                          Transaction Reference {selectedMethod?.requiresReference ? "*" : "(optional)"}
                        </Label>
                        <Input
                          id="wiz-txref"
                          value={txRef}
                          onChange={(e) => setTxRef(e.target.value)}
                          placeholder="Receipt / InstaPay ref"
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
                            ? "Processing…"
                            : selectedMethod?.requiresVerification
                              ? "Submit Pending Payment for Verification"
                              : "Record Full Payment & Activate"}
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
                          Pay Later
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
                      View Subscription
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
            <ChevronLeft className="size-4" aria-hidden="true" />
            Previous
          </Button>
          <Button
            type="button"
            disabled={!canProceed() || previewMutation.isPending}
            onClick={handleNext}
          >
            {previewMutation.isPending ? "Calculating…" : "Next"}
            <ChevronRight className="size-4" aria-hidden="true" />
          </Button>
        </div>
      ) : null}
    </div>
  );
}
