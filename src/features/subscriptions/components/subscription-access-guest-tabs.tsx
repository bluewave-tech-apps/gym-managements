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
import { useI18n } from "@/lib/i18n";
import { formatStatusLabel } from "@/lib/i18n/index";
import {
  formatLocaleDate,
  formatLocaleNumber,
  getLocalizedErrorMessage,
} from "@/lib/i18n-utils";
import { membershipKeys } from "@/lib/query-keys";
import { addDays } from "@/server/memberships/dates";
import {
  overrideSubscriptionBranchAccessFn,
  recalculateSubscriptionBranchAccessFn,
} from "@/server/functions/branch-access";
import { issueGuestPassFn, revokeGuestPassFn } from "@/server/functions/guest-passes";

export function SubscriptionBranchAccessTab({ subscriptionId }: { subscriptionId: string }) {
  const { t, locale, dir } = useI18n();
  const arrow = dir === "rtl" ? "←" : "→";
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
      toast.success(t("subscriptions.toast.overrideSaved"));
      setOverrideTarget(null);
      setReason("");
      await queryClient.invalidateQueries({ queryKey: membershipKeys.subscriptions.branchAccess(subscriptionId) });
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  const recalcMutation = useMutation({
    mutationFn: recalculateSubscriptionBranchAccessFn,
    onSuccess: async (res) => {
      toast.success(
        t("subscriptions.toast.accessRecalculated", {
          count: formatLocaleNumber(res.updatedBranches, locale),
        }),
      );
      setRecalcOpen(false);
      setRecalcReason("");
      await queryClient.invalidateQueries({ queryKey: membershipKeys.subscriptions.branchAccess(subscriptionId) });
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  if (query.isPending) return <Skeleton className="h-40 w-full" />;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <div>
          <CardTitle className="text-base">{t("subscriptions.access.title")}</CardTitle>
          <CardDescription>{t("subscriptions.access.description")}</CardDescription>
        </div>
        <PermissionGuard permission="subscription_branch_access.recalculate">
          <Button size="sm" variant="outline" onClick={() => setRecalcOpen(true)}>
            <RefreshCw className="size-3.5" aria-hidden="true" />
            {t("subscriptions.access.recalculate")}
          </Button>
        </PermissionGuard>
      </CardHeader>
      <CardContent>
        {query.data.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">{t("subscriptions.access.empty")}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-start text-xs text-muted-foreground">
                  <th className="py-2 pe-3 text-start">{t("subscriptions.col.branch")}</th>
                  <th className="py-2 pe-3 text-start">{t("subscriptions.col.access")}</th>
                  <th className="py-2 pe-3 text-start">{t("subscriptions.col.source")}</th>
                  <th className="py-2 pe-3 text-start">{t("subscriptions.col.validWindow")}</th>
                  <th className="py-2 text-start">{t("subscriptions.col.action")}</th>
                </tr>
              </thead>
              <tbody>
                {query.data.map((row) => (
                  <tr key={row.id} className="border-b last:border-0">
                    <td className="py-2 pe-3 font-medium">
                      {row.branchName}{" "}
                      <span dir="ltr" className="inline-block font-mono text-xs text-muted-foreground">
                        ({row.branchCode})
                      </span>
                    </td>
                    <td className="py-2 pe-3">
                      <Badge variant={row.accessType === "allowed" ? "default" : "destructive"}>
                        {formatStatusLabel(row.accessType, locale, "subscriptions.status")}
                      </Badge>
                    </td>
                    <td className="py-2 pe-3">
                      <Badge variant="outline">
                        {formatStatusLabel(row.sourceType, locale, "subscriptions.source")}
                      </Badge>
                    </td>
                    <td className="py-2 pe-3 whitespace-nowrap text-xs">
                      {formatLocaleDate(row.validFrom, locale)} {arrow}{" "}
                      {formatLocaleDate(row.validUntilExclusive, locale)}
                    </td>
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
                          {t("subscriptions.access.override")}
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
          <DialogHeader>
            <DialogTitle>
              {t("subscriptions.access.overrideTitle", { branch: overrideTarget?.branchName ?? "" })}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label>{t("subscriptions.access.accessDecision")}</Label>
              <Select
                value={overrideTarget?.accessType ?? "allowed"}
                onValueChange={(v) =>
                  setOverrideTarget((prev) => (prev ? { ...prev, accessType: v as "allowed" | "denied" } : null))
                }
              >
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="allowed">{t("subscriptions.status.allowed")}</SelectItem>
                  <SelectItem value="denied">{t("subscriptions.status.denied")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>{t("subscriptions.col.reason")}</Label>
              <Textarea value={reason} onChange={(e) => setReason(e.target.value)} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOverrideTarget(null)}>{t("common.cancel")}</Button>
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
              {t("subscriptions.access.saveOverride")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={recalcOpen} onOpenChange={setRecalcOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>{t("subscriptions.access.recalcTitle")}</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={resetOverrides}
                onChange={(e) => setResetOverrides(e.target.checked)}
              />
              {t("subscriptions.access.resetOverrides")}
            </label>
            <div className="space-y-1.5">
              <Label>{t("subscriptions.col.reason")}</Label>
              <Textarea value={recalcReason} onChange={(e) => setRecalcReason(e.target.value)} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRecalcOpen(false)}>{t("common.cancel")}</Button>
            <Button
              disabled={recalcReason.trim().length < 3 || recalcMutation.isPending}
              onClick={() =>
                recalcMutation.mutate({
                  data: { subscriptionId, resetOverrides, reason: recalcReason.trim() },
                })
              }
            >
              {t("subscriptions.access.recalcNow")}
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
  const { t, locale, dir } = useI18n();
  const arrow = dir === "rtl" ? "←" : "→";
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
      toast.success(t("subscriptions.toast.guestPassIssued"));
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: membershipKeys.subscriptions.guestPasses(subscriptionId) }),
        queryClient.invalidateQueries({ queryKey: membershipKeys.subscriptions.entitlements(subscriptionId) }),
      ]);
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  const revokeMutation = useMutation({
    mutationFn: revokeGuestPassFn,
    onSuccess: async () => {
      toast.success(t("subscriptions.toast.guestPassRevoked"));
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: membershipKeys.subscriptions.guestPasses(subscriptionId) }),
        queryClient.invalidateQueries({ queryKey: membershipKeys.subscriptions.entitlements(subscriptionId) }),
      ]);
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  if (query.isPending) return <Skeleton className="h-40 w-full" />;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <div>
          <CardTitle className="text-base">{t("subscriptions.guestPasses.title")}</CardTitle>
          <CardDescription>{t("subscriptions.guestPasses.tabDesc")}</CardDescription>
        </div>
        {subscriptionStatus === "active" ? (
          <PermissionGuard permission="guest_passes.create">
            <Button size="sm" onClick={() => setIssueOpen(true)}>
              <TicketPlus className="size-3.5" aria-hidden="true" />
              {t("subscriptions.guestPasses.issue")}
            </Button>
          </PermissionGuard>
        ) : null}
      </CardHeader>
      <CardContent>
        {query.data.items.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">{t("subscriptions.guestPasses.tabEmpty")}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-start text-xs text-muted-foreground">
                  <th className="py-2 pe-3 text-start">{t("subscriptions.col.guest")}</th>
                  <th className="py-2 pe-3 text-start">{t("subscriptions.guestPasses.col.prefix")}</th>
                  <th className="py-2 pe-3 text-start">{t("subscriptions.guestPasses.col.validity")}</th>
                  <th className="py-2 pe-3 text-start">{t("subscriptions.col.status")}</th>
                  <th className="py-2 text-start">{t("subscriptions.col.action")}</th>
                </tr>
              </thead>
              <tbody>
                {query.data.items.map((p) => (
                  <tr key={p.id} className="border-b last:border-0">
                    <td className="py-2 pe-3">
                      <div className="font-medium">{p.guestName}</div>
                      {p.guestPhone ? (
                        <div dir="ltr" className="inline-block text-xs text-muted-foreground">
                          {p.guestPhone}
                        </div>
                      ) : null}
                    </td>
                    <td className="py-2 pe-3">
                      <span dir="ltr" className="inline-block font-mono text-xs">{p.passCodePrefix}…</span>
                    </td>
                    <td className="py-2 pe-3 whitespace-nowrap text-xs">
                      {formatLocaleDate(p.validFrom, locale)} {arrow}{" "}
                      {formatLocaleDate(p.validUntilExclusive, locale)}
                    </td>
                    <td className="py-2 pe-3">
                      <Badge variant={p.status === "issued" ? "default" : "outline"}>
                        {formatStatusLabel(p.status, locale, "subscriptions.status")}
                      </Badge>
                    </td>
                    <td className="py-2">
                      {p.status === "issued" ? (
                        <PermissionGuard permission="guest_passes.revoke">
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={revokeMutation.isPending}
                            onClick={() =>
                              revokeMutation.mutate({
                                data: {
                                  guestPassId: p.id,
                                  reason: t("subscriptions.guestPasses.revokedByStaff"),
                                },
                              })
                            }
                          >
                            {t("common.revoke")}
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
          <DialogHeader><DialogTitle>{t("subscriptions.guestPasses.issueTitle")}</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label>{t("subscriptions.guestPasses.guestName")}</Label>
              <Input value={guestName} onChange={(e) => setGuestName(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>{t("subscriptions.guestPasses.guestPhoneOptional")}</Label>
              <Input dir="ltr" value={guestPhone} onChange={(e) => setGuestPhone(e.target.value)} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>{t("subscriptions.guestPasses.validFrom")}</Label>
                <Input type="date" value={validFrom} onChange={(e) => setValidFrom(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label>{t("subscriptions.guestPasses.validUntil")}</Label>
                <Input type="date" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} />
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIssueOpen(false)}>{t("common.cancel")}</Button>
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
              {t("subscriptions.guestPasses.issuePass")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(issuedSecret)} onOpenChange={(o) => !o && setIssuedSecret(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>{t("subscriptions.guestPasses.codeShownOnceTitle")}</DialogTitle></DialogHeader>
          <div className="flex flex-col items-center gap-4 py-2">
            {issuedSecret ? <QRCodeSVG value={issuedSecret} size={180} /> : null}
            <code dir="ltr" className="break-all rounded-md border bg-muted px-3 py-2 text-xs">{issuedSecret}</code>
            <p className="text-center text-xs text-muted-foreground">
              {t("subscriptions.guestPasses.codeShownOnceDesc")}
            </p>
          </div>
          <DialogFooter>
            <Button onClick={() => setIssuedSecret(null)}>{t("subscriptions.guestPasses.done")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
