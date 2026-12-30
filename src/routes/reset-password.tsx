import * as React from "react";
import { useMutation } from "@tanstack/react-query";
import { Link, createFileRoute } from "@tanstack/react-router";
import { AlertCircle, CheckCircle2, Loader2 } from "lucide-react";
import { APP_NAME } from "@/config/app";
import { AuthLayout } from "@/features/auth/components/auth-layout";
import { resetPasswordSchema } from "@/features/auth/schemas";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getErrorMessage } from "@/lib/errors";
import { useI18n } from "@/lib/i18n";
import { resetPasswordFn } from "@/server/functions/auth";

export const Route = createFileRoute("/reset-password")({
  head: () => ({
    meta: [{ title: `Set new password · ${APP_NAME}` }],
  }),
  component: ResetPasswordPage,
});

function ResetPasswordPage() {
  const { t } = useI18n();
  const [tokens] = React.useState<{ accessToken?: string; refreshToken?: string }>(() => {
    if (typeof window === "undefined") return {};
    const params = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    return {
      accessToken: params.get("access_token") ?? undefined,
      refreshToken: params.get("refresh_token") ?? undefined,
    };
  });
  const [password, setPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [done, setDone] = React.useState(false);

  React.useEffect(() => {
    if (window.location.hash) {
      // Scrub recovery tokens from address bar immediately
      window.history.replaceState(null, "", window.location.pathname);
    }
  }, []);

  const mutation = useMutation({
    mutationFn: resetPasswordFn,
    onSuccess: () => {
      setDone(true);
      setErrorMsg(null);
    },
    onError: (err) => setErrorMsg(getErrorMessage(err)),
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const parsed = resetPasswordSchema.safeParse({
      password,
      confirmPassword,
      ...tokens,
    });
    if (!parsed.success) {
      setErrorMsg(parsed.error.issues[0]?.message ?? "Check your password and try again.");
      return;
    }
    mutation.mutate({ data: parsed.data });
  };

  return (
    <AuthLayout
      title={t("auth.reset.title")}
      description={t("auth.reset.description")}
      footer={
        <Link to="/login" className="underline underline-offset-4 hover:text-foreground">
          {t("auth.forgot.backToLogin")}
        </Link>
      }
    >
      {errorMsg ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      ) : null}

      {done ? (
        <div className="space-y-4 text-center">
          <div className="flex items-start gap-2 rounded-md border border-emerald-500/40 bg-emerald-500/10 p-3 text-start text-sm text-emerald-700 dark:text-emerald-400">
            <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>{t("auth.reset.success")}</span>
          </div>
          <Button asChild className="w-full">
            <Link to="/login">{t("auth.login.submit")}</Link>
          </Button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="reset-password">{t("auth.reset.newPassword")}</Label>
            <Input
              id="reset-password"
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="reset-confirm">{t("auth.reset.confirmPassword")}</Label>
            <Input
              id="reset-confirm"
              type="password"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              required
            />
          </div>
          <Button type="submit" className="w-full" disabled={mutation.isPending}>
            {mutation.isPending ? (
              <>
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                {t("auth.reset.submitting")}
              </>
            ) : (
              t("auth.reset.submit")
            )}
          </Button>
        </form>
      )}
    </AuthLayout>
  );
}
