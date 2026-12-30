import * as React from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useI18n } from "@/lib/i18n";
import {
  formatLocaleDate,
  formatLocaleNumber,
  getLocalizedErrorMessage,
} from "@/lib/i18n-utils";
import { membershipKeys } from "@/lib/query-keys";
import { freezeSubscriptionFn, renewSubscriptionFn } from "@/server/functions/subscriptions";

export function RenewSubscriptionDialog({
  open,
  onOpenChange,
  subscriptionId,
  defaultStartDate,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  subscriptionId: string;
  defaultStartDate: string;
}) {
  const { t, locale } = useI18n();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [startDate, setStartDate] = React.useState(defaultStartDate);
  const [idempotencyKey] = React.useState(() => crypto.randomUUID());

  const mutation = useMutation({
    mutationFn: renewSubscriptionFn,
    onSuccess: async (res) => {
      await queryClient.invalidateQueries({ queryKey: membershipKeys.subscriptions.all() });
      toast.success(
        t("subscriptions.toast.renewalCreated", { number: res.subscriptionNumber }),
      );
      onOpenChange(false);
      await navigate({ to: "/subscriptions/$subscriptionId", params: { subscriptionId: res.id } });
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("subscriptions.renew.title")}</DialogTitle>
          <DialogDescription>{t("subscriptions.renew.description")}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="rn-start">{t("subscriptions.renew.startDate")}</Label>
            <Input id="rn-start" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>{t("common.cancel")}</Button>
          <Button
            disabled={mutation.isPending}
            onClick={() =>
              mutation.mutate({
                data: {
                  previousSubscriptionId: subscriptionId,
                  startDate,
                  discountAmount: 0,
                  idempotencyKey,
                },
              })
            }
          >
            {mutation.isPending ? t("common.creating") : t("subscriptions.renew.createRenewal")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function FreezeSubscriptionDialog({
  open,
  onOpenChange,
  subscriptionId,
  remainingDays,
  remainingCount,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  subscriptionId: string;
  remainingDays: number;
  remainingCount: number;
}) {
  const { t, locale } = useI18n();
  const queryClient = useQueryClient();
  const today = new Date().toISOString().slice(0, 10);
  const [startDate, setStartDate] = React.useState(today);
  const [endDate, setEndDate] = React.useState(today);
  const [reason, setReason] = React.useState("");

  const mutation = useMutation({
    mutationFn: freezeSubscriptionFn,
    onSuccess: async (res) => {
      await queryClient.invalidateQueries({ queryKey: membershipKeys.subscriptions.all() });
      toast.success(
        t("subscriptions.toast.frozen", {
          days: formatLocaleNumber(res.daysUsed, locale),
          date: formatLocaleDate(res.newEndDate, locale),
        }),
      );
      onOpenChange(false);
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("subscriptions.freeze.title")}</DialogTitle>
          <DialogDescription>
            {t("subscriptions.freeze.remainingPrefix")}{" "}
            <strong>
              {t("subscriptions.freeze.remainingDays", {
                count: formatLocaleNumber(remainingDays, locale),
              })}
            </strong>{" "}
            ·{" "}
            <strong>
              {t("subscriptions.freeze.remainingFreezes", {
                count: formatLocaleNumber(remainingCount, locale),
              })}
            </strong>
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="fr-start">{t("subscriptions.renew.startDate")}</Label>
              <Input id="fr-start" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="fr-end">{t("subscriptions.freeze.endDate")}</Label>
              <Input id="fr-end" type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="fr-reason">{t("subscriptions.dialog.reasonRequired")}</Label>
            <Textarea id="fr-reason" value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>{t("common.cancel")}</Button>
          <Button
            disabled={mutation.isPending || reason.trim().length < 3}
            onClick={() =>
              mutation.mutate({
                data: { subscriptionId, startDate, endDate, reason: reason.trim() },
              })
            }
          >
            {mutation.isPending ? t("subscriptions.freeze.freezing") : t("subscriptions.freeze.confirmFreeze")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
