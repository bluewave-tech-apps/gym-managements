import * as React from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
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
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { getErrorMessage } from "@/lib/errors";
import { membershipKeys } from "@/lib/query-keys";
import { setMemberStatusFn } from "@/server/functions/members";

const ALLOWED_BY_STATUS: Record<string, Array<{ to: "active" | "inactive" | "suspended" | "blocked" | "archived"; label: string; requiresReason: boolean }>> = {
  pending: [
    { to: "active", label: "Activate", requiresReason: false },
    { to: "inactive", label: "Deactivate", requiresReason: false },
    { to: "archived", label: "Archive", requiresReason: true },
  ],
  active: [
    { to: "inactive", label: "Deactivate", requiresReason: false },
    { to: "suspended", label: "Suspend", requiresReason: true },
    { to: "blocked", label: "Block", requiresReason: true },
    { to: "archived", label: "Archive", requiresReason: true },
  ],
  inactive: [
    { to: "active", label: "Reactivate", requiresReason: false },
    { to: "suspended", label: "Suspend", requiresReason: true },
    { to: "archived", label: "Archive", requiresReason: true },
  ],
  suspended: [
    { to: "active", label: "Reactivate", requiresReason: true },
    { to: "inactive", label: "Deactivate", requiresReason: false },
    { to: "blocked", label: "Block", requiresReason: true },
    { to: "archived", label: "Archive", requiresReason: true },
  ],
  blocked: [
    { to: "active", label: "Unblock & Reactivate", requiresReason: true },
    { to: "suspended", label: "Suspend", requiresReason: true },
    { to: "archived", label: "Archive", requiresReason: true },
  ],
  archived: [{ to: "active", label: "Restore", requiresReason: true }],
};

export function MemberStatusDialog({
  open,
  onOpenChange,
  memberId,
  currentStatus,
  memberName,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  memberId: string;
  currentStatus: string;
  memberName: string;
}) {
  const qc = useQueryClient();
  const options = ALLOWED_BY_STATUS[currentStatus] ?? [];
  const [target, setTarget] = React.useState(options[0]?.to ?? "active");
  const [reason, setReason] = React.useState("");

  React.useEffect(() => {
    if (open) {
      setTarget((ALLOWED_BY_STATUS[currentStatus] ?? [])[0]?.to ?? "active");
      setReason("");
    }
  }, [open, currentStatus]);

  const selected = options.find((o) => o.to === target);

  const mutation = useMutation({
    mutationFn: () =>
      setMemberStatusFn({
        data: {
          memberId,
          status: target,
          reason: reason.trim() || `Changed status to ${target}`,
        },
      }),
    onSuccess: async () => {
      toast.success(`Member status updated to ${target}`);
      await qc.invalidateQueries({ queryKey: membershipKeys.members.all() });
      onOpenChange(false);
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const canSubmit =
    options.length > 0 && (!selected?.requiresReason || reason.trim().length >= 3);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Change Member Status</DialogTitle>
          <DialogDescription>
            Update profile status for <strong>{memberName}</strong>. This does not alter or delete subscriptions or payments.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div className="space-y-1.5">
            <Label htmlFor="status-target">New status</Label>
            <Select value={target} onValueChange={(v) => setTarget(v as typeof target)}>
              <SelectTrigger id="status-target">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {options.map((opt) => (
                  <SelectItem key={opt.to} value={opt.to}>
                    {opt.label} ({opt.to})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="status-reason">
              Reason {selected?.requiresReason ? "(required, min 3 chars)" : "(optional)"}
            </Label>
            <Textarea
              id="status-reason"
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Explain why the member status is changing…"
            />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            variant={target === "blocked" || target === "archived" ? "destructive" : "default"}
            disabled={!canSubmit || mutation.isPending}
            onClick={() => mutation.mutate()}
          >
            {mutation.isPending ? "Updating…" : "Confirm Change"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
