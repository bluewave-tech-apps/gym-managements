import * as React from "react";
import { useMutation } from "@tanstack/react-query";
import { AlertTriangle, Check, Copy, KeyRound, ShieldAlert } from "lucide-react";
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
import { resetEmployeeMfaFn, resetEmployeePasswordFn } from "@/server/functions/employees";

export function OneTimeSecretModal({
  open,
  onClose,
  title,
  secretLabel,
  secretValue,
  warning,
  expiresAt,
}: {
  open: boolean;
  onClose: () => void;
  title?: string;
  secretLabel?: string;
  secretValue: string | null;
  warning?: string;
  expiresAt?: string | null;
}) {
  const { locale, t } = useI18n();
  const [copied, setCopied] = React.useState(false);

  const handleCopy = async () => {
    if (!secretValue) return;
    await navigator.clipboard.writeText(secretValue);
    setCopied(true);
    toast.success(locale === "ar" ? "تم النسخ" : "Copied to clipboard");
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <Dialog open={open && Boolean(secretValue)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <KeyRound className="size-5 text-amber-600" aria-hidden="true" />
            {title ?? t("emp.tempPw.title")}
          </DialogTitle>
          <DialogDescription>
            {warning ?? t("emp.tempPw.warning")}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-900 dark:text-amber-200">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>
              {expiresAt
                ? locale === "ar"
                  ? `ينتهي في: ${new Date(expiresAt).toUTCString()}`
                  : `Expires: ${new Date(expiresAt).toUTCString()}`
                : t("emp.tempPw.warning")}
            </span>
          </div>
          <div className="space-y-1.5">
            <Label>{secretLabel ?? (locale === "ar" ? "القيمة لمرة واحدة" : "One-time value")}</Label>
            <div className="flex gap-2">
              <Input
                readOnly
                dir="ltr"
                value={secretValue ?? ""}
                className="font-mono text-sm"
              />
              <Button type="button" variant="outline" onClick={handleCopy}>
                {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
              </Button>
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button type="button" onClick={onClose}>
            {t("emp.tempPw.done")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ResetEmployeePasswordDialog({
  open,
  onOpenChange,
  employeeId,
  employeeName,
  onCompleted,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  employeeId: string;
  employeeName: string;
  onCompleted: () => void;
}) {
  const { locale, t } = useI18n();
  const [mode, setMode] = React.useState<"email_link" | "temp_password">("email_link");
  const [reason, setReason] = React.useState("");
  const [secretModal, setSecretModal] = React.useState<{
    title: string;
    value: string;
    expiresAt?: string | null;
  } | null>(null);

  const mutation = useMutation({
    mutationFn: resetEmployeePasswordFn,
    onSuccess: (res) => {
      onOpenChange(false);
      setReason("");
      onCompleted();
      if (res.temporaryPassword) {
        setSecretModal({
          title: t("emp.tempPw.title"),
          value: res.temporaryPassword,
          expiresAt: res.tempPasswordExpiresAt,
        });
      } else if (res.resetLink) {
        setSecretModal({
          title: locale === "ar" ? "رابط إعادة تعيين كلمة المرور" : "Password Reset Link",
          value: res.resetLink,
        });
        toast.success(
          res.emailDelivered
            ? locale === "ar"
              ? "تم إرسال رابط إعادة التعيين بالبريد"
              : "Reset email delivered"
            : locale === "ar"
              ? "تعذر إرسال البريد — استخدم الرابط الاحتياطي"
              : "Email failed — use fallback link",
        );
      } else {
        toast.success(
          locale === "ar" ? "تم إرسال رابط إعادة التعيين" : "Password reset email sent",
        );
      }
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("emp.detail.resetPassword")}</DialogTitle>
            <DialogDescription>
              {locale === "ar"
                ? `فرض إعادة تعيين كلمة المرور للموظف ${employeeName}. سيُطلب منه تغييرها عند الدخول القادم.`
                : `Initiate a mandatory password reset for ${employeeName}. They will be forced to set a new password on next sign-in.`}
            </DialogDescription>
          </DialogHeader>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              mutation.mutate({ data: { employeeId, mode, reason } });
            }}
          >
            <div className="space-y-1.5">
              <Label>{locale === "ar" ? "الطريقة" : "Method"}</Label>
              <Select value={mode} onValueChange={(v) => setMode(v as typeof mode)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="email_link">
                    {locale === "ar" ? "إرسال رابط عبر البريد" : "Email one-time recovery link"}
                  </SelectItem>
                  <SelectItem value="temp_password">
                    {locale === "ar" ? "كلمة مرور مؤقتة لمرة واحدة" : "Generate one-time temp password"}
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="reset-pw-reason">
                {locale === "ar" ? "السبب (إلزامي للتدقيق)" : "Reason (audited)"}
              </Label>
              <Textarea
                id="reset-pw-reason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                minLength={5}
                required
                rows={3}
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                {t("common.cancel")}
              </Button>
              <Button type="submit" disabled={mutation.isPending || reason.trim().length < 5}>
                {mutation.isPending ? t("common.saving") : t("emp.detail.resetPassword")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <OneTimeSecretModal
        open={Boolean(secretModal)}
        onClose={() => setSecretModal(null)}
        title={secretModal?.title}
        secretValue={secretModal?.value ?? null}
        expiresAt={secretModal?.expiresAt}
      />
    </>
  );
}

export function ResetEmployeeMfaDialog({
  open,
  onOpenChange,
  employeeId,
  employeeName,
  onCompleted,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  employeeId: string;
  employeeName: string;
  onCompleted: () => void;
}) {
  const { locale, t } = useI18n();
  const [reason, setReason] = React.useState("");
  const [currentPassword, setCurrentPassword] = React.useState("");

  const mutation = useMutation({
    mutationFn: resetEmployeeMfaFn,
    onSuccess: (res) => {
      toast.success(
        locale === "ar"
          ? `تمت إزالة ${res.removedCount} أداة MFA. سيُطلب إعادة التسجيل عند الدخول.`
          : `Removed ${res.removedCount} MFA factor(s). Employee must re-enroll on next login.`,
      );
      setReason("");
      setCurrentPassword("");
      onOpenChange(false);
      onCompleted();
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-destructive">
            <ShieldAlert className="size-5" aria-hidden="true" />
            {t("emp.detail.resetMfa")}
          </DialogTitle>
          <DialogDescription>
            {locale === "ar"
              ? `إعادة تعيين MFA للموظف ${employeeName}. ${t("emp.detail.resetMfaHint")}`
              : `Remove all MFA factors for ${employeeName}. ${t("emp.detail.resetMfaHint")} The employee will be forced to re-enroll before accessing the app.`}
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            mutation.mutate({ data: { employeeId, reason, currentPassword } });
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="mfa-reset-reason">
              {locale === "ar" ? "سبب إعادة التعيين (10 أحرف على الأقل)" : "Reason (min 10 chars, audited)"}
            </Label>
            <Textarea
              id="mfa-reset-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              minLength={10}
              required
              rows={3}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="mfa-reset-admin-pw">
              {locale === "ar" ? "كلمة مرور المسؤول للتأكيد" : "Confirm your admin password"}
            </Label>
            <Input
              id="mfa-reset-admin-pw"
              type="password"
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              required
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t("common.cancel")}
            </Button>
            <Button
              type="submit"
              variant="destructive"
              disabled={mutation.isPending || reason.trim().length < 10 || !currentPassword}
            >
              {mutation.isPending ? t("common.saving") : t("emp.detail.resetMfa")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
