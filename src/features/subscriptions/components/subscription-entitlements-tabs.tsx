import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { RefreshCw, SlidersHorizontal, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { PermissionGuard } from "@/components/auth/permission-guard";
import { ErrorState } from "@/components/shared/error-state";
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
import {
  entitlementUsageQueryOptions,
  subscriptionEntitlementsQueryOptions,
} from "@/features/subscriptions/queries";
import { getErrorMessage } from "@/lib/errors";
import { membershipKeys } from "@/lib/query-keys";
import {
  adjustEntitlementBalanceFn,
  reverseEntitlementUsageFn,
} from "@/server/functions/entitlements";

export function SubscriptionEntitlementsTab({
  subscriptionId,
  branchId,
}: {
  subscriptionId: string;
  branchId: string;
}) {
  const queryClient = useQueryClient();
  const query = useQuery(subscriptionEntitlementsQueryOptions(subscriptionId));
  const [adjustTarget, setAdjustTarget] = React.useState<{ id: string; name: string } | null>(null);
  const [direction, setDirection] = React.useState<"credit" | "debit">("credit");
  const [quantity, setQuantity] = React.useState(1);
  const [reason, setReason] = React.useState("");
  const [ref, setRef] = React.useState("");

  const adjustMutation = useMutation({
    mutationFn: adjustEntitlementBalanceFn,
    onSuccess: async (res) => {
      toast.success(
        res.status === "approval_requested"
          ? "Adjustment submitted for manager approval"
          : `Balance adjusted (available: ${res.availableAfter ?? "unlimited"})`,
      );
      setAdjustTarget(null);
      setReason("");
      setRef("");
      setQuantity(1);
      await queryClient.invalidateQueries({ queryKey: membershipKeys.subscriptions.entitlements(subscriptionId) });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  if (query.isPending) return <Skeleton className="h-40 w-full" />;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  const items = query.data;
  if (items.length === 0) {
    return (
      <Card>
        <CardContent className="py-8 text-center text-sm text-muted-foreground">
          No operational entitlements materialized yet. Entitlements are generated automatically when full payment is confirmed.
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-4 md:grid-cols-2">
        {items.map((ent) => (
          <Card key={ent.id}>
            <CardHeader className="pb-2">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <CardTitle className="text-base">{ent.name}</CardTitle>
                  <CardDescription className="font-mono text-xs">{ent.code}</CardDescription>
                </div>
                <Badge variant={ent.status === "active" ? "default" : "outline"} className="capitalize">
                  {ent.status}
                </Badge>
              </div>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
                <Badge variant="secondary" className="capitalize">{ent.limitType}</Badge>
                <Badge variant="outline">Reset: {ent.resetPolicy} ({ent.resetAnchor})</Badge>
                <Badge variant="outline">Freeze: {ent.freezeBehavior.replace(/_/g, " ")}</Badge>
              </div>
              <div className="grid grid-cols-2 gap-2 rounded-md border p-2 text-xs">
                <div>
                  <span className="text-muted-foreground">Validity: </span>
                  <span className="font-medium">{ent.validFrom} → {ent.validUntilExclusive}</span>
                </div>
                <div>
                  <span className="text-muted-foreground">Available: </span>
                  <span className="font-semibold">
                    {ent.limitType === "unlimited"
                      ? "Unlimited"
                      : ent.limitType === "boolean"
                        ? "Included"
                        : `${ent.currentBalance?.available ?? 0} ${ent.unitLabel ?? ""}`}
                  </span>
                </div>
                {ent.currentBalance ? (
                  <>
                    <div>Granted: {ent.currentBalance.granted} | Adj: {ent.currentBalance.adjusted}</div>
                    <div>Reserved: {ent.currentBalance.reserved} | Used: {ent.currentBalance.consumed}</div>
                  </>
                ) : null}
              </div>
              {ent.limitType === "limited" ? (
                <PermissionGuard permission="entitlements.adjust">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setAdjustTarget({ id: ent.id, name: ent.name })}
                  >
                    <SlidersHorizontal className="size-3.5" aria-hidden="true" />
                    Adjust Balance
                  </Button>
                </PermissionGuard>
              ) : null}
            </CardContent>
          </Card>
        ))}
      </div>

      <Dialog open={Boolean(adjustTarget)} onOpenChange={(open) => !open && setAdjustTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Adjust Balance — {adjustTarget?.name}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Direction</Label>
                <Select value={direction} onValueChange={(v) => setDirection(v as "credit" | "debit")}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="credit">Credit (+)</SelectItem>
                    <SelectItem value="debit">Debit (-)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Quantity</Label>
                <Input
                  type="number"
                  min={1}
                  value={quantity}
                  onChange={(e) => setQuantity(Math.max(1, Number(e.target.value) || 1))}
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Reference (optional)</Label>
              <Input value={ref} onChange={(e) => setRef(e.target.value)} placeholder="Ticket or approval ref" />
            </div>
            <div className="space-y-1.5">
              <Label>Mandatory Reason</Label>
              <Textarea value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Explain why this adjustment is required..." />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAdjustTarget(null)}>Cancel</Button>
            <Button
              disabled={!adjustTarget || reason.trim().length < 3 || adjustMutation.isPending}
              onClick={() => {
                if (!adjustTarget) return;
                adjustMutation.mutate({
                  data: {
                    entitlementId: adjustTarget.id,
                    branchId,
                    direction,
                    quantity,
                    reason: reason.trim(),
                    adjustmentReference: ref.trim() || undefined,
                    idempotencyKey: crypto.randomUUID(),
                  },
                });
              }}
            >
              Submit Adjustment
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function SubscriptionUsageTab({ subscriptionId }: { subscriptionId: string }) {
  const queryClient = useQueryClient();
  const query = useQuery(entitlementUsageQueryOptions(subscriptionId));
  const [reverseTarget, setReverseTarget] = React.useState<string | null>(null);
  const [reverseReason, setReverseReason] = React.useState("");

  const reverseMutation = useMutation({
    mutationFn: reverseEntitlementUsageFn,
    onSuccess: async () => {
      toast.success("Ledger entry reversed via compensating entry");
      setReverseTarget(null);
      setReverseReason("");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: membershipKeys.subscriptions.entitlements(subscriptionId) }),
        queryClient.invalidateQueries({ queryKey: ["subscriptions", "detail", subscriptionId, "usage"] }),
      ]);
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  if (query.isPending) return <Skeleton className="h-40 w-full" />;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <div>
          <CardTitle className="text-base">Entitlement Usage Ledger</CardTitle>
          <CardDescription>Immutable append-only usage, reservation, grant, adjustment, and reversal log.</CardDescription>
        </div>
        <Button size="sm" variant="outline" onClick={() => void query.refetch()}>
          <RefreshCw className="size-3.5" aria-hidden="true" />
          Refresh
        </Button>
      </CardHeader>
      <CardContent>
        {query.data.items.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">No usage ledger entries yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-start text-xs text-muted-foreground">
                  <th className="py-2 pe-3">When</th>
                  <th className="py-2 pe-3">Entitlement</th>
                  <th className="py-2 pe-3">Operation</th>
                  <th className="py-2 pe-3">Delta</th>
                  <th className="py-2 pe-3">Branch</th>
                  <th className="py-2 pe-3">Actor</th>
                  <th className="py-2 pe-3">Reason</th>
                  <th className="py-2">Action</th>
                </tr>
              </thead>
              <tbody>
                {query.data.items.map((row) => (
                  <tr key={row.id} className="border-b last:border-0">
                    <td className="py-2 pe-3 text-xs">{new Date(row.createdAt).toLocaleString()}</td>
                    <td className="py-2 pe-3 font-mono text-xs">{row.benefitCode}</td>
                    <td className="py-2 pe-3">
                      <Badge variant="outline" className="capitalize">{row.operationType ?? row.sourceType}</Badge>
                    </td>
                    <td className="py-2 pe-3 font-mono text-xs">{row.delta > 0 ? `+${row.delta}` : row.delta}</td>
                    <td className="py-2 pe-3 text-xs">{row.branchName}</td>
                    <td className="py-2 pe-3 text-xs">{row.actorName}</td>
                    <td className="py-2 pe-3 text-xs text-muted-foreground">{row.reason ?? "—"}</td>
                    <td className="py-2">
                      {row.operationType === "consume" ? (
                        <PermissionGuard permission="entitlements.reverse_usage">
                          <Button size="sm" variant="ghost" onClick={() => setReverseTarget(row.id)}>
                            <Undo2 className="size-3.5" aria-hidden="true" />
                            Reverse
                          </Button>
                        </PermissionGuard>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>

      <Dialog open={Boolean(reverseTarget)} onOpenChange={(open) => !open && setReverseTarget(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Reverse Usage Entry</DialogTitle></DialogHeader>
          <div className="space-y-2">
            <Label>Reason for reversal</Label>
            <Textarea value={reverseReason} onChange={(e) => setReverseReason(e.target.value)} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setReverseTarget(null)}>Cancel</Button>
            <Button
              disabled={!reverseTarget || reverseReason.trim().length < 3 || reverseMutation.isPending}
              onClick={() => {
                if (!reverseTarget) return;
                reverseMutation.mutate({
                  data: { ledgerEntryId: reverseTarget, reason: reverseReason.trim(), idempotencyKey: crypto.randomUUID() },
                });
              }}
            >
              Confirm Reversal
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
