import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { QRCodeSVG } from "qrcode.react";
import { RefreshCw, ShieldAlert, TicketPlus } from "lucide-react";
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
  guestPassesQueryOptions,
  subscriptionBranchAccessQueryOptions,
} from "@/features/subscriptions/queries";
import { getErrorMessage } from "@/lib/errors";
import { membershipKeys } from "@/lib/query-keys";
import { addDays } from "@/server/memberships/dates";
import {
  overrideSubscriptionBranchAccessFn,
  recalculateSubscriptionBranchAccessFn,
} from "@/server/functions/branch-access";
import { issueGuestPassFn, revokeGuestPassFn } from "@/server/functions/guest-passes";

export function SubscriptionBranchAccessTab({ subscriptionId }: { subscriptionId: string }) {
  const queryClient = useQueryClient();
  const query = useQuery(subscriptionBranchAccessQueryOptions(subscriptionId));
  const [overrideTarget, setOverrideTarget] = React.useState<{
    branchId: string;
    branchName: string;
    accessType: "allowed" | "denied";
  } | null>(null);
  const [reason, setReason] = React.useState("");
  const [recalcOpen, setRecalcOpen] = React.useState(false);
  const [recalcReason, setRecalcReason] = React.useState("");
  const [resetOverrides, setResetOverrides] = React.useState(false);

  const overrideMutation = useMutation({
    mutationFn: overrideSubscriptionBranchAccessFn,
    onSuccess: async () => {
      toast.success("Branch access override saved");
      setOverrideTarget(null);
      setReason("");
      await queryClient.invalidateQueries({ queryKey: membershipKeys.subscriptions.branchAccess(subscriptionId) });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const recalcMutation = useMutation({
    mutationFn: recalculateSubscriptionBranchAccessFn,
    onSuccess: async (res) => {
      toast.success(`Recalculated access across ${res.updatedBranches} branch(es)`);
      setRecalcOpen(false);
      setRecalcReason("");
      await queryClient.invalidateQueries({ queryKey: membershipKeys.subscriptions.branchAccess(subscriptionId) });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  if (query.isPending) return <Skeleton className="h-40 w-full" />;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <div>
          <CardTitle className="text-base">Materialized Branch Access</CardTitle>
          <CardDescription>Effective allowed and denied branches enforced at QR attendance entry.</CardDescription>
        </div>
        <PermissionGuard permission="subscription_branch_access.recalculate">
          <Button size="sm" variant="outline" onClick={() => setRecalcOpen(true)}>
            <RefreshCw className="size-3.5" aria-hidden="true" />
            Recalculate
          </Button>
        </PermissionGuard>
      </CardHeader>
      <CardContent>
        {query.data.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">No materialized branch access records yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-start text-xs text-muted-foreground">
                  <th className="py-2 pe-3">Branch</th>
                  <th className="py-2 pe-3">Access</th>
                  <th className="py-2 pe-3">Source</th>
                  <th className="py-2 pe-3">Valid Window</th>
                  <th className="py-2">Action</th>
                </tr>
              </thead>
              <tbody>
                {query.data.map((row) => (
                  <tr key={row.id} className="border-b last:border-0">
                    <td className="py-2 pe-3 font-medium">{row.branchName} ({row.branchCode})</td>
                    <td className="py-2 pe-3">
                      <Badge variant={row.accessType === "allowed" ? "default" : "destructive"} className="capitalize">
                        {row.accessType}
                      </Badge>
                    </td>
                    <td className="py-2 pe-3">
                      <Badge variant="outline" className="capitalize">{row.sourceType.replace(/_/g, " ")}</Badge>
                    </td>
                    <td className="py-2 pe-3 text-xs">{row.validFrom} → {row.validUntilExclusive}</td>
                    <td className="py-2">
                      <PermissionGuard permission="subscription_branch_access.override">
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            setOverrideTarget({
                              branchId: row.branchId,
                              branchName: row.branchName,
                              accessType: row.accessType === "allowed" ? "denied" : "allowed",
                            })
                          }
                        >
                          <ShieldAlert className="size-3.5" aria-hidden="true" />
                          Override
                        </Button>
                      </PermissionGuard>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>

      <Dialog open={Boolean(overrideTarget)} onOpenChange={(o) => !o && setOverrideTarget(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Override Branch Access — {overrideTarget?.branchName}</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label>Access Decision</Label>
              <Select
                value={overrideTarget?.accessType ?? "allowed"}
                onValueChange={(v) =>
                  setOverrideTarget((prev) => (prev ? { ...prev, accessType: v as "allowed" | "denied" } : null))
                }
              >
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="allowed">Allowed</SelectItem>
                  <SelectItem value="denied">Denied</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Reason</Label>
              <Textarea value={reason} onChange={(e) => setReason(e.target.value)} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOverrideTarget(null)}>Cancel</Button>
            <Button
              disabled={!overrideTarget || reason.trim().length < 3 || overrideMutation.isPending}
              onClick={() => {
                if (!overrideTarget) return;
                overrideMutation.mutate({
                  data: {
                    subscriptionId,
                    branchId: overrideTarget.branchId,
                    accessType: overrideTarget.accessType,
                    reason: reason.trim(),
                  },
                });
              }}
            >
              Save Override
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={recalcOpen} onOpenChange={setRecalcOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Recalculate Branch Access</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={resetOverrides}
                onChange={(e) => setResetOverrides(e.target.checked)}
              />
              Also reset manual branch overrides
            </label>
            <div className="space-y-1.5">
              <Label>Reason</Label>
              <Textarea value={recalcReason} onChange={(e) => setRecalcReason(e.target.value)} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRecalcOpen(false)}>Cancel</Button>
            <Button
              disabled={recalcReason.trim().length < 3 || recalcMutation.isPending}
              onClick={() =>
                recalcMutation.mutate({
                  data: { subscriptionId, resetOverrides, reason: recalcReason.trim() },
                })
              }
            >
              Recalculate Now
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

export function SubscriptionGuestPassesTab({
  subscriptionId,
  subscriptionStatus,
}: {
  subscriptionId: string;
  subscriptionStatus: string;
}) {
  const queryClient = useQueryClient();
  const query = useQuery(guestPassesQueryOptions({ subscriptionId }));
  const [issueOpen, setIssueOpen] = React.useState(false);
  const [guestName, setGuestName] = React.useState("");
  const [guestPhone, setGuestPhone] = React.useState("");
  const [validFrom, setValidFrom] = React.useState(() => new Date().toISOString().slice(0, 10));
  const [validUntil, setValidUntil] = React.useState(() => addDays(new Date().toISOString().slice(0, 10), 1));
  const [issuedSecret, setIssuedSecret] = React.useState<string | null>(null);

  const issueMutation = useMutation({
    mutationFn: issueGuestPassFn,
    onSuccess: async (res) => {
      setIssuedSecret(res.rawPassCode);
      setIssueOpen(false);
      setGuestName("");
      setGuestPhone("");
      toast.success("Guest pass issued — copy or share the code now (shown once)");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: membershipKeys.subscriptions.guestPasses(subscriptionId) }),
        queryClient.invalidateQueries({ queryKey: membershipKeys.subscriptions.entitlements(subscriptionId) }),
      ]);
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const revokeMutation = useMutation({
    mutationFn: revokeGuestPassFn,
    onSuccess: async () => {
      toast.success("Guest pass revoked and reservation released");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: membershipKeys.subscriptions.guestPasses(subscriptionId) }),
        queryClient.invalidateQueries({ queryKey: membershipKeys.subscriptions.entitlements(subscriptionId) }),
      ]);
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  if (query.isPending) return <Skeleton className="h-40 w-full" />;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <div>
          <CardTitle className="text-base">Guest Passes</CardTitle>
          <CardDescription>One-time hashed guest passes backed by the guest passes entitlement.</CardDescription>
        </div>
        {subscriptionStatus === "active" ? (
          <PermissionGuard permission="guest_passes.create">
            <Button size="sm" onClick={() => setIssueOpen(true)}>
              <TicketPlus className="size-3.5" aria-hidden="true" />
              Issue Guest Pass
            </Button>
          </PermissionGuard>
        ) : null}
      </CardHeader>
      <CardContent>
        {query.data.items.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">No guest passes issued yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-start text-xs text-muted-foreground">
                  <th className="py-2 pe-3">Guest</th>
                  <th className="py-2 pe-3">Prefix</th>
                  <th className="py-2 pe-3">Validity</th>
                  <th className="py-2 pe-3">Status</th>
                  <th className="py-2">Action</th>
                </tr>
              </thead>
              <tbody>
                {query.data.items.map((p) => (
                  <tr key={p.id} className="border-b last:border-0">
                    <td className="py-2 pe-3">
                      <div className="font-medium">{p.guestName}</div>
                      {p.guestPhone ? <div className="text-xs text-muted-foreground">{p.guestPhone}</div> : null}
                    </td>
                    <td className="py-2 pe-3 font-mono text-xs">{p.passCodePrefix}…</td>
                    <td className="py-2 pe-3 text-xs">{p.validFrom} → {p.validUntilExclusive}</td>
                    <td className="py-2 pe-3">
                      <Badge variant={p.status === "issued" ? "default" : "outline"} className="capitalize">{p.status}</Badge>
                    </td>
                    <td className="py-2">
                      {p.status === "issued" ? (
                        <PermissionGuard permission="guest_passes.revoke">
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={revokeMutation.isPending}
                            onClick={() => revokeMutation.mutate({ data: { guestPassId: p.id, reason: "Revoked by staff" } })}
                          >
                            Revoke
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

      <Dialog open={issueOpen} onOpenChange={setIssueOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Issue Guest Pass</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label>Guest Name</Label>
              <Input value={guestName} onChange={(e) => setGuestName(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Guest Phone (optional)</Label>
              <Input value={guestPhone} onChange={(e) => setGuestPhone(e.target.value)} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Valid From</Label>
                <Input type="date" value={validFrom} onChange={(e) => setValidFrom(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label>Valid Until (Exclusive)</Label>
                <Input type="date" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} />
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIssueOpen(false)}>Cancel</Button>
            <Button
              disabled={guestName.trim().length < 2 || issueMutation.isPending}
              onClick={() =>
                issueMutation.mutate({
                  data: {
                    subscriptionId,
                    guestName: guestName.trim(),
                    guestPhone: guestPhone.trim() || undefined,
                    validFrom,
                    validUntilExclusive: validUntil,
                    idempotencyKey: crypto.randomUUID(),
                  },
                })
              }
            >
              Issue Pass
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(issuedSecret)} onOpenChange={(o) => !o && setIssuedSecret(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Guest Pass Code (Shown Once)</DialogTitle></DialogHeader>
          <div className="flex flex-col items-center gap-4 py-2">
            {issuedSecret ? <QRCodeSVG value={issuedSecret} size={180} /> : null}
            <code className="break-all rounded-md border bg-muted px-3 py-2 text-xs">{issuedSecret}</code>
            <p className="text-center text-xs text-muted-foreground">
              Save or share this code now. Only a SHA-256 hash is stored in the database.
            </p>
          </div>
          <DialogFooter>
            <Button onClick={() => setIssuedSecret(null)}>Done</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
