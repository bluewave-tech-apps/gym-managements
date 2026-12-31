import * as React from "react";
import { useMutation } from "@tanstack/react-query";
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
import { Textarea } from "@/components/ui/textarea";
import { OneTimeSecretModal } from "@/features/employees/components/admin-security-action-dialogs";
import { useI18n } from "@/lib/i18n";
import { getLocalizedErrorMessage } from "@/lib/i18n-utils";
import { resendInvitationFn, revokeInvitationFn } from "@/server/functions/employees";

export function ResendInvitationDialog({
  invitation,
  onClose,
  onSuccess,
}: {
  invitation: { id: string; email: string } | null;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const { locale, t } = useI18n();
  const [message, setMessage] = React.useState("");
  const [fallbackUrl, setFallbackUrl] = React.useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: resendInvitationFn,
    onSuccess: (res) => {
      onClose();
      setMessage("");
      onSuccess();
      if (res.emailDelivered) {
        toast.success(
          locale === "ar" ? "تمت إعادة إرسال الدعوة بنجاح" : "Invitation resent via email",
        );
      } else {
        toast.warning(
          locale === "ar"
            ? "فشل تسليم البريد — تم توفير رابط احتياطي"
            : "Email delivery failed — fallback link ready",
        );
      }
      if (res.invitationPath && typeof window !== "undefined") {
        setFallbackUrl(`${window.location.origin}${res.invitationPath}`);
      }
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  return (
    <>
      <Dialog open={Boolean(invitation)} onOpenChange={(o) => !o && onClose()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("emp.invitations.resend")}</DialogTitle>
            <DialogDescription>
              {locale === "ar"
                ? `سيتم توليد رمز جديد وإلغاء الرابط السابق لـ ${invitation?.email ?? ""}.`
                : `A new token will be issued and the previous link invalidated for ${invitation?.email ?? ""}.`}
            </DialogDescription>
          </DialogHeader>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (!invitation) return;
              mutation.mutate({
                data: {
                  invitationId: invitation.id,
                  ...(message.trim() ? { message: message.trim() } : {}),
                },
              });
            }}
          >
            <div className="space-y-1.5">
              <Label htmlFor="resend-msg">{t("emp.wizard.inviteMessage")}</Label>
              <Textarea
                id="resend-msg"
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                maxLength={1000}
                rows={3}
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose}>
                {t("common.cancel")}
              </Button>
              <Button type="submit" disabled={mutation.isPending}>
                {mutation.isPending ? t("common.saving") : t("emp.invitations.resend")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <OneTimeSecretModal
        open={Boolean(fallbackUrl)}
        onClose={() => setFallbackUrl(null)}
        title={t("emp.invitations.copyLink")}
        secretLabel={locale === "ar" ? "رابط قبول الدعوة" : "Invitation Accept URL"}
        secretValue={fallbackUrl}
        warning={
          locale === "ar"
            ? "هذا الرابط للاستخدام لمرة واحدة ولا يُخزن نصياً في قاعدة البيانات."
            : "This link is single-use and only stored as a SHA-256 hash. Copy it now if email delivery failed."
        }
      />
    </>
  );
}

export function RevokeInvitationDialog({
  invitation,
  onClose,
  onSuccess,
}: {
  invitation: { id: string; email: string } | null;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const { locale, t } = useI18n();
  const mutation = useMutation({
    mutationFn: revokeInvitationFn,
    onSuccess: () => {
      toast.success(locale === "ar" ? "تم إلغاء الدعوة" : "Invitation revoked");
      onClose();
      onSuccess();
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  return (
    <Dialog open={Boolean(invitation)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("emp.invitations.revoke")}</DialogTitle>
          <DialogDescription>
            {locale === "ar"
              ? `هل أنت متأكد من إلغاء الدعوة المرسلة إلى ${invitation?.email ?? ""}؟ لن يعمل الرابط بعد الآن.`
              : `Revoke the pending invitation for ${invitation?.email ?? ""}? The link will immediately stop working.`}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={mutation.isPending || !invitation}
            onClick={() =>
              invitation && mutation.mutate({ data: { invitationId: invitation.id } })
            }
          >
            {mutation.isPending ? t("common.saving") : t("emp.invitations.revoke")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
