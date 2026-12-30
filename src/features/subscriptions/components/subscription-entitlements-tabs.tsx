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
import { useI18n } from "@/lib/i18n";
import { formatStatusLabel } from "@/lib/i18n/index";
import {
  formatLocaleDate,
  formatLocaleDateTime,
  formatLocaleNumber,
  getLocalizedErrorMessage,
} from "@/lib/i18n-utils";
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
  const { t, locale, dir } = useI18n();
  const arrow = dir === "rtl" ? "←" : "→";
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
          ? t("subscriptions.toast.adjustmentPending")
          : t("subscriptions.toast.balanceAdjusted", {
              available:
                res.availableAfter === null || res.availableAfter === undefined
                  ? t("subscriptions.entitlements.unlimited")
                  : formatLocaleNumber(res.availableAfter, locale),
            }),
      );
      setAdjustTarget(null);
      setReason("");
      setRef("");
      setQuantity(1);
      await queryClient.invalidateQueries({ queryKey: membershipKeys.subscriptions.entitlements(subscriptionId) });
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  if (query.isPending) return <Skeleton className="h-40 w-full" />;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  const items = query.data;
  if (items.length === 0) {
    return (
      <Card>
        <CardContent className="py-8 text-center text-sm text-muted-foreground">
          {t("subscriptions.entitlements.empty")}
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
                  <CardDescription dir="ltr" className="inline-block font-mono text-xs">{ent.code}</CardDescription>
                </div>
                <Badge variant={ent.status === "active" ? "default" : "outline"}>
                  {formatStatusLabel(ent.status, locale, "subscriptions.status")}
                </Badge>
              </div>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
                <Badge variant="secondary">
                  {formatStatusLabel(ent.limitType, locale, "subscriptions.limitType")}
                </Badge>
                <Badge variant="outline">
                  {t("subscriptions.entitlements.resetBadge", {
                    policy: formatStatusLabel(ent.resetPolicy, locale, "subscriptions.reset"),
                    anchor: ent.resetAnchor,
                  })}
                </Badge>
                <Badge variant="outline">
                  {t("subscriptions.entitlements.freezeBadge", {
                    behavior: formatStatusLabel(ent.freezeBehavior, locale, "subscriptions.freezeBehavior"),
                  })}
                </Badge>
              </div>
              <div className="grid grid-cols-2 gap-2 rounded-md border p-2 text-xs">
                <div>
                  <span className="text-muted-foreground">{t("subscriptions.entitlements.validity")} </span>
                  <span className="font-medium whitespace-nowrap">
                    {formatLocaleDate(ent.validFrom, locale)} {arrow}{" "}
                    {formatLocaleDate(ent.validUntilExclusive, locale)}
                  </span>
                </div>
                <div>
                  <span className="text-muted-foreground">{t("subscriptions.entitlements.available")} </span>
                  <span className="font-semibold">
                    {ent.limitType === "unlimited"
                      ? t("subscriptions.entitlements.unlimited")
                      : ent.limitType === "boolean"
                        ? t("subscriptions.entitlements.included")
                        : `${formatLocaleNumber(ent.currentBalance?.available ?? 0, locale)} ${ent.unitLabel ?? ""}`.trim()}
                  </span>
                </div>
                {ent.currentBalance ? (
                  <>
                    <div>
                      {t("subscriptions.entitlements.grantedAdj", {
                        granted: formatLocaleNumber(ent.currentBalance.granted, locale),
                        adjusted: formatLocaleNumber(ent.currentBalance.adjusted, locale),
                      })}
                    </div>
                    <div>
                      {t("subscriptions.entitlements.reservedUsed", {
                        reserved: formatLocaleNumber(ent.currentBalance.reserved, locale),
                        consumed: formatLocaleNumber(ent.currentBalance.consumed, locale),
                      })}
                    </div>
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
                    {t("subscriptions.entitlements.adjustBalance")}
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
            <DialogTitle>
              {t("subscriptions.entitlements.adjustTitle", { name: adjustTarget?.name ?? "" })}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>{t("subscriptions.entitlements.direction")}</Label>
                <Select value={direction} onValueChange={(v) => setDirection(v as "credit" | "debit")}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="credit">{t("subscriptions.entitlements.credit")}</SelectItem>
                    <SelectItem value="debit">{t("subscriptions.entitlements.debit")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>{t("subscriptions.entitlements.quantity")}</Label>
                <Input
                  type="number"
                  dir="ltr"
                  min={1}
                  value={quantity}
                  onChange={(e) => setQuantity(Math.max(1, Number(e.target.value) || 1))}
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>{t("subscriptions.entitlements.refOptional")}</Label>
              <Input
                value={ref}
                onChange={(e) => setRef(e.target.value)}
                placeholder={t("subscriptions.entitlements.refPlaceholder")}
              />
            </div>
            <div className="space-y-1.5">
              <Label>{t("subscriptions.entitlements.mandatoryReason")}</Label>
              <Textarea
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={t("subscriptions.entitlements.reasonPlaceholder")}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAdjustTarget(null)}>{t("common.cancel")}</Button>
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
              {t("subscriptions.entitlements.submitAdjustment")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function SubscriptionUsageTab({ subscriptionId }: { subscriptionId: string }) {
  const { t, locale } = useI18n();
  const queryClient = useQueryClient();
  const query = useQuery(entitlementUsageQueryOptions(subscriptionId));
  const [reverseTarget, setReverseTarget] = React.useState<string | null>(null);
  const [reverseReason, setReverseReason] = React.useState("");

  const reverseMutation = useMutation({
    mutationFn: reverseEntitlementUsageFn,
    onSuccess: async () => {
      toast.success(t("subscriptions.toast.usageReversed"));
      setReverseTarget(null);
      setReverseReason("");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: membershipKeys.subscriptions.entitlements(subscriptionId) }),
        queryClient.invalidateQueries({ queryKey: ["subscriptions", "detail", subscriptionId, "usage"] }),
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
          <CardTitle className="text-base">{t("subscriptions.usage.title")}</CardTitle>
          <CardDescription>{t("subscriptions.usage.description")}</CardDescription>
        </div>
        <Button size="sm" variant="outline" onClick={() => void query.refetch()}>
          <RefreshCw className="size-3.5" aria-hidden="true" />
          {t("common.refresh")}
        </Button>
      </CardHeader>
      <CardContent>
        {query.data.items.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">{t("subscriptions.usage.empty")}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-start text-xs text-muted-foreground">
                  <th className="py-2 pe-3 text-start">{t("subscriptions.col.when")}</th>
                  <th className="py-2 pe-3 text-start">{t("subscriptions.col.entitlement")}</th>
                  <th className="py-2 pe-3 text-start">{t("subscriptions.col.operation")}</th>
                  <th className="py-2 pe-3 text-start">{t("subscriptions.col.delta")}</th>
                  <th className="py-2 pe-3 text-start">{t("subscriptions.col.branch")}</th>
                  <th className="py-2 pe-3 text-start">{t("subscriptions.col.actor")}</th>
                  <th className="py-2 pe-3 text-start">{t("subscriptions.col.reason")}</th>
                  <th className="py-2 text-start">{t("subscriptions.col.action")}</th>
                </tr>
              </thead>
              <tbody>
                {query.data.items.map((row) => (
                  <tr key={row.id} className="border-b last:border-0">
                    <td className="py-2 pe-3 whitespace-nowrap text-xs">
                      {formatLocaleDateTime(row.createdAt, locale)}
                    </td>
                    <td className="py-2 pe-3">
                      <span dir="ltr" className="inline-block font-mono text-xs">{row.benefitCode}</span>
                    </td>
                    <td className="py-2 pe-3">
                      <Badge variant="outline">
                        {row.operationType
                          ? formatStatusLabel(row.operationType, locale, "subscriptions.operation")
                          : formatStatusLabel(row.sourceType, locale, "subscriptions.source")}
                      </Badge>
                    </td>
                    <td className="py-2 pe-3">
                      <span dir="ltr" className="inline-block font-mono text-xs">
                        {row.delta > 0 ? `+${row.delta}` : row.delta}
                      </span>
                    </td>
                    <td className="py-2 pe-3 text-xs">{row.branchName}</td>
                    <td className="py-2 pe-3 text-xs">{row.actorName}</td>
                    <td className="py-2 pe-3 text-xs text-muted-foreground">{row.reason ?? "—"}</td>
                    <td className="py-2">
                      {row.operationType === "consume" ? (
                        <PermissionGuard permission="entitlements.reverse_usage">
                          <Button size="sm" variant="ghost" onClick={() => setReverseTarget(row.id)}>
                            <Undo2 className="size-3.5" aria-hidden="true" />
                            {t("subscriptions.usage.reverse")}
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
          <DialogHeader><DialogTitle>{t("subscriptions.usage.reverseTitle")}</DialogTitle></DialogHeader>
          <div className="space-y-2">
            <Label>{t("subscriptions.usage.reverseReason")}</Label>
            <Textarea value={reverseReason} onChange={(e) => setReverseReason(e.target.value)} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setReverseTarget(null)}>{t("common.cancel")}</Button>
            <Button
              disabled={!reverseTarget || reverseReason.trim().length < 3 || reverseMutation.isPending}
              onClick={() => {
                if (!reverseTarget) return;
                reverseMutation.mutate({
                  data: { ledgerEntryId: reverseTarget, reason: reverseReason.trim(), idempotencyKey: crypto.randomUUID() },
                });
              }}
            >
              {t("subscriptions.usage.confirmReversal")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
