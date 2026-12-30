import * as React from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { GitMerge, AlertTriangle } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useI18n } from "@/lib/i18n";
import { formatLocaleNumber, getLocalizedErrorMessage } from "@/lib/i18n-utils";
import { membershipKeys } from "@/lib/query-keys";
import { mergeMembersFn } from "@/server/functions/member-admin";

export interface MergeCandidateItem {
  id: string;
  memberNumber: string;
  fullName: string;
  phone: string | null;
  email: string | null;
  nationalId: string | null;
  status: string;
  subscriptionsCount: number;
  paymentsCount: number;
  attendanceCount: number;
}

export function MemberMergeDialog({
  open,
  onOpenChange,
  candidates,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  candidates: MergeCandidateItem[];
}) {
  const qc = useQueryClient();
  const { t, locale } = useI18n();
  const [targetId, setTargetId] = React.useState(candidates[0]?.id ?? "");
  const [sourceId, setSourceId] = React.useState(candidates[1]?.id ?? "");
  const [reason, setReason] = React.useState("");
  const [confirmed, setConfirmed] = React.useState(false);

  React.useEffect(() => {
    if (open && candidates.length >= 2) {
      setTargetId(candidates[0]!.id);
      setSourceId(candidates[1]!.id);
      setReason("");
      setConfirmed(false);
    }
  }, [open, candidates]);

  const mutation = useMutation({
    mutationFn: () =>
      mergeMembersFn({
        data: {
          sourceMemberId: sourceId,
          targetMemberId: targetId,
          reason: reason.trim(),
          confirmIrreversible: true,
        },
      }),
    onSuccess: async (res) => {
      toast.success(
        t("members.merge.successToast", {
          subs: formatLocaleNumber(res.summary.subscriptionsMoved, locale),
          payments: formatLocaleNumber(res.summary.paymentsMoved, locale),
        }),
      );
      await qc.invalidateQueries({ queryKey: membershipKeys.members.all() });
      onOpenChange(false);
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  const canSubmit =
    sourceId &&
    targetId &&
    sourceId !== targetId &&
    reason.trim().length >= 5 &&
    confirmed;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <GitMerge className="size-5" aria-hidden="true" />
            {t("members.merge.title")}
          </DialogTitle>
          <DialogDescription>{t("members.merge.description")}</DialogDescription>
        </DialogHeader>

        <div className="grid gap-3 sm:grid-cols-2">
          {candidates.map((m) => {
            const isTarget = m.id === targetId;
            const isSource = m.id === sourceId;
            return (
              <div
                key={m.id}
                className={`rounded-lg border p-3 text-sm ${
                  isTarget
                    ? "border-primary bg-primary/5"
                    : isSource
                      ? "border-amber-500/60 bg-amber-50/40 dark:bg-amber-950/20"
                      : ""
                }`}
              >
                <p className="font-semibold">{m.fullName}</p>
                <p className="font-mono text-xs text-muted-foreground" dir="ltr">
                  {m.memberNumber}
                </p>
                <p className="mt-1 text-xs">
                  {t("members.duplicates.counts", {
                    subs: formatLocaleNumber(m.subscriptionsCount, locale),
                    payments: formatLocaleNumber(m.paymentsCount, locale),
                    attendance: formatLocaleNumber(m.attendanceCount, locale),
                  })}
                </p>
                <div className="mt-2 flex gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant={isTarget ? "default" : "outline"}
                    onClick={() => {
                      setTargetId(m.id);
                      if (sourceId === m.id) {
                        const other = candidates.find((c) => c.id !== m.id);
                        if (other) setSourceId(other.id);
                      }
                    }}
                  >
                    {t("members.merge.keepTarget")}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={isSource ? "secondary" : "ghost"}
                    onClick={() => {
                      setSourceId(m.id);
                      if (targetId === m.id) {
                        const other = candidates.find((c) => c.id !== m.id);
                        if (other) setTargetId(other.id);
                      }
                    }}
                  >
                    {t("members.merge.archiveSource")}
                  </Button>
                </div>
              </div>
            );
          })}
        </div>

        <Alert variant="warning">
          <AlertTriangle className="size-4" aria-hidden="true" />
          <AlertTitle>{t("members.merge.irreversibleTitle")}</AlertTitle>
          <AlertDescription>{t("members.merge.irreversibleDescription")}</AlertDescription>
        </Alert>

        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="merge-reason">{t("members.merge.reasonLabel")}</Label>
            <Textarea
              id="merge-reason"
              rows={2}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={t("members.merge.reasonPlaceholder")}
            />
          </div>
          <div className="flex items-center gap-2">
            <Checkbox
              id="merge-confirm"
              checked={confirmed}
              onCheckedChange={(v) => setConfirmed(v === true)}
            />
            <Label htmlFor="merge-confirm" className="text-sm font-normal">
              {t("members.merge.confirmCheckbox")}
            </Label>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t("common.cancel")}
          </Button>
          <Button
            variant="destructive"
            disabled={!canSubmit || mutation.isPending}
            onClick={() => mutation.mutate()}
          >
            {mutation.isPending ? t("members.merge.merging") : t("members.merge.submit")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
