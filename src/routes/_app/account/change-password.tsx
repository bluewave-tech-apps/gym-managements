import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { AlertCircle, CheckCircle2, Loader2, ShieldAlert } from "lucide-react";
import { APP_NAME } from "@/config/app";
import { sessionQueryOptions } from "@/features/auth/queries";
import { changePasswordSchema } from "@/features/auth/schemas";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import { getLocalizedErrorMessage } from "@/lib/i18n-utils";
import { translateValidationError } from "@/lib/i18n/validation";
import { changePasswordFn } from "@/server/functions/auth";

export const Route = createFileRoute("/_app/account/change-password")({
  head: () => ({
    meta: [{ title: `Change password · ${APP_NAME}` }],
  }),
  component: ChangePasswordPage,
});

function ChangePasswordPage() {
  useDocumentTitle("account.password.title");
  const { locale, t } = useI18n();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const sessionQuery = useQuery(sessionQueryOptions);
  const mustChange = Boolean(sessionQuery.data?.mustChangePassword);
  const [currentPassword, setCurrentPassword] = React.useState("");
  const [newPassword, setNewPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [success, setSuccess] = React.useState(false);

  const mutation = useMutation({
    mutationFn: changePasswordFn,
    onSuccess: async (res) => {
      setSuccess(true);
      setErrorMsg(null);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      await queryClient.invalidateQueries({ queryKey: sessionQueryOptions.queryKey });
      if (mustChange || (res.redirectTo && res.redirectTo !== "/")) {
        await navigate({ to: res.redirectTo });
      }
    },
    onError: (err) => {
      setSuccess(false);
      setErrorMsg(getLocalizedErrorMessage(err, locale));
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccess(false);
    const parsed = changePasswordSchema.safeParse({
      currentPassword,
      newPassword,
      confirmPassword,
    });
    if (!parsed.success) {
      setErrorMsg(
        parsed.error.issues[0]
          ? translateValidationError(parsed.error.issues[0], locale)
          : t("account.password.invalidFields"),
      );
      return;
    }
    mutation.mutate({ data: parsed.data });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("account.password.title")}
        description={t("account.password.subtitle")}
      />
      {mustChange ? (
        <div
          role="status"
          className="flex max-w-lg items-start gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-amber-900 dark:text-amber-200"
        >
          <ShieldAlert className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
          <div className="space-y-1">
            <p className="font-semibold">
              {locale === "ar"
                ? "الخطوة 1 من 2: تغيير كلمة المرور المؤقتة إلزامي"
                : "Step 1 of 2: Password change required"}
            </p>
            <p className="text-xs opacity-90">
              {locale === "ar"
                ? "يجب تعيين كلمة مرور جديدة خاصة بك قبل إعداد المصادقة الثنائية (MFA) والوصول إلى التطبيق."
                : "You must replace your temporary password with a personal password before enrolling MFA and accessing the application."}
            </p>
          </div>
        </div>
      ) : null}
      <Card className="max-w-lg">
        <CardHeader>
          <CardTitle>{t("account.password.cardTitle")}</CardTitle>
          <CardDescription>
            {t("account.password.cardDescription")}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {errorMsg ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"
            >
              <AlertCircle
                className="mt-0.5 size-4 shrink-0"
                aria-hidden="true"
              />
              <span>{errorMsg}</span>
            </div>
          ) : null}
          {success ? (
            <div className="flex items-start gap-2 rounded-md border border-emerald-500/40 bg-emerald-500/10 p-3 text-sm text-emerald-700 dark:text-emerald-400">
              <CheckCircle2
                className="mt-0.5 size-4 shrink-0"
                aria-hidden="true"
              />
              <span>{t("account.password.successMessage")}</span>
            </div>
          ) : null}
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="cp-current">
                {t("account.password.currentLabel")}
              </Label>
              <Input
                id="cp-current"
                type="password"
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cp-new">{t("account.password.newLabel")}</Label>
              <Input
                id="cp-new"
                type="password"
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cp-confirm">
                {t("account.password.confirmLabel")}
              </Label>
              <Input
                id="cp-confirm"
                type="password"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
              />
            </div>
            <Button type="submit" disabled={mutation.isPending}>
              {mutation.isPending ? (
                <>
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  {t("account.password.submitting")}
                </>
              ) : (
                t("account.password.submitButton")
              )}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
