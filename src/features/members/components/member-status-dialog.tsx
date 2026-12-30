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
import { useI18n } from "@/lib/i18n";
import { getLocalizedErrorMessage } from "@/lib/i18n-utils";
import { formatStatusLabel } from "@/lib/i18n/index";
import { membershipKeys } from "@/lib/query-keys";
import { setMemberStatusFn } from "@/server/functions/members";

const ALLOWED_BY_STATUS: Record<
  string,
  Array<{
    to: "active" | "inactive" | "suspended" | "blocked" | "archived";
    actionKey: string;
    requiresReason: boolean;
  }>
> = {
  pending: [
    { to: "active", actionKey: "members.statusAction.activate", requiresReason: false },
    { to: "inactive", actionKey: "members.statusAction.deactivate", requiresReason: false },
    { to: "archived", actionKey: "members.statusAction.archive", requiresReason: true },
  ],
  active: [
    { to: "inactive", actionKey: "members.statusAction.deactivate", requiresReason: false },
    { to: "suspended", actionKey: "members.statusAction.suspend", requiresReason: true },
    { to: "blocked", actionKey: "members.statusAction.block", requiresReason: true },
    { to: "archived", actionKey: "members.statusAction.archive", requiresReason: true },
  ],
  inactive: [
    { to: "active", actionKey: "members.statusAction.reactivate", requiresReason: false },
    { to: "suspended", actionKey: "members.statusAction.suspend", requiresReason: true },
    { to: "archived", actionKey: "members.statusAction.archive", requiresReason: true },
  ],
  suspended: [
    { to: "active", actionKey: "members.statusAction.reactivate", requiresReason: true },
    { to: "inactive", actionKey: "members.statusAction.deactivate", requiresReason: false },
    { to: "blocked", actionKey: "members.statusAction.block", requiresReason: true },
    { to: "archived", actionKey: "members.statusAction.archive", requiresReason: true },
  ],
  blocked: [
    { to: "active", actionKey: "members.statusAction.unblockReactivate", requiresReason: true },
    { to: "suspended", actionKey: "members.statusAction.suspend", requiresReason: true },
    { to: "archived", actionKey: "members.statusAction.archive", requiresReason: true },
  ],
  archived: [{ to: "active", actionKey: "members.statusAction.restore", requiresReason: true }],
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
  const { t, locale } = useI18n();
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
          reason:
            reason.trim() ||
            t("members.statusDialog.defaultReason", {
              status: formatStatusLabel(target, locale, "members.status"),
            }),
        },
      }),
    onSuccess: async () => {
      toast.success(
        t("members.statusDialog.updatedToast", {
          status: formatStatusLabel(target, locale, "members.status"),
        }),
      );
      await qc.invalidateQueries({ queryKey: membershipKeys.members.all() });
      onOpenChange(false);
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  const canSubmit =
    options.length > 0 && (!selected?.requiresReason || reason.trim().length >= 3);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("members.statusDialog.title")}</DialogTitle>
          <DialogDescription>
            {t("members.statusDialog.description", { name: memberName })}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div className="space-y-1.5">
            <Label htmlFor="status-target">{t("members.statusDialog.newStatus")}</Label>
            <Select value={target} onValueChange={(v) => setTarget(v as typeof target)}>
              <SelectTrigger id="status-target">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {options.map((opt) => (
                  <SelectItem key={opt.to} value={opt.to}>
                    {t("members.statusDialog.optionLabel", {
                      action: t(opt.actionKey),
                      status: formatStatusLabel(opt.to, locale, "members.status"),
                    })}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="status-reason">
              {selected?.requiresReason
                ? t("members.statusDialog.reasonRequired")
                : t("members.statusDialog.reasonOptional")}
            </Label>
            <Textarea
              id="status-reason"
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={t("members.statusDialog.reasonPlaceholder")}
            />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t("common.cancel")}
          </Button>
          <Button
            variant={target === "blocked" || target === "archived" ? "destructive" : "default"}
            disabled={!canSubmit || mutation.isPending}
            onClick={() => mutation.mutate()}
          >
            {mutation.isPending
              ? t("members.statusDialog.updating")
              : t("members.statusDialog.confirm")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
