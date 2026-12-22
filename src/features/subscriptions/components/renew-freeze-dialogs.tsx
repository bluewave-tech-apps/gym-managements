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
import { getErrorMessage } from "@/lib/errors";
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
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [startDate, setStartDate] = React.useState(defaultStartDate);
  const [idempotencyKey] = React.useState(() => crypto.randomUUID());

  const mutation = useMutation({
    mutationFn: renewSubscriptionFn,
    onSuccess: async (res) => {
      await queryClient.invalidateQueries({ queryKey: membershipKeys.subscriptions.all() });
      toast.success(`Renewal ${res.subscriptionNumber} created (awaiting full payment)`);
      onOpenChange(false);
      await navigate({ to: "/subscriptions/$subscriptionId", params: { subscriptionId: res.id } });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Renew Subscription</DialogTitle>
          <DialogDescription>
            Creates a new linked subscription starting after the current period. Requires full payment to activate.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="rn-start">Start Date</Label>
            <Input id="rn-start" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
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
            {mutation.isPending ? "Creating…" : "Create Renewal"}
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
  const queryClient = useQueryClient();
  const today = new Date().toISOString().slice(0, 10);
  const [startDate, setStartDate] = React.useState(today);
  const [endDate, setEndDate] = React.useState(today);
  const [reason, setReason] = React.useState("");

  const mutation = useMutation({
    mutationFn: freezeSubscriptionFn,
    onSuccess: async (res) => {
      await queryClient.invalidateQueries({ queryKey: membershipKeys.subscriptions.all() });
      toast.success(`Frozen for ${res.daysUsed} day(s); new end date ${res.newEndDate}`);
      onOpenChange(false);
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Freeze Subscription</DialogTitle>
          <DialogDescription>
            Remaining allowance: <strong>{remainingDays} day(s)</strong> ·{" "}
            <strong>{remainingCount} freeze(s)</strong>.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="fr-start">Start Date</Label>
              <Input id="fr-start" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="fr-end">End Date</Label>
              <Input id="fr-end" type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="fr-reason">Reason *</Label>
            <Textarea id="fr-reason" value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button
            disabled={mutation.isPending || reason.trim().length < 3}
            onClick={() =>
              mutation.mutate({
                data: { subscriptionId, startDate, endDate, reason: reason.trim() },
              })
            }
          >
            {mutation.isPending ? "Freezing…" : "Confirm Freeze"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
