import * as React from "react";
import { useMutation } from "@tanstack/react-query";
import { Link, createFileRoute } from "@tanstack/react-router";
import { AlertCircle, CheckCircle2, Loader2 } from "lucide-react";
import { APP_NAME } from "@/config/app";
import { AuthLayout } from "@/features/auth/components/auth-layout";
import { forgotPasswordSchema } from "@/features/auth/schemas";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getErrorMessage } from "@/lib/errors";
import { useI18n } from "@/lib/i18n";
import { forgotPasswordFn } from "@/server/functions/auth";

export const Route = createFileRoute("/forgot-password")({
  head: () => ({
    meta: [{ title: `Forgot password · ${APP_NAME}` }],
  }),
  component: ForgotPasswordPage,
});

function ForgotPasswordPage() {
  const { t } = useI18n();
  const [email, setEmail] = React.useState("");
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [successMsg, setSuccessMsg] = React.useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: forgotPasswordFn,
    onSuccess: (res) => {
      setSuccessMsg(res.message);
      setErrorMsg(null);
    },
    onError: (err) => {
      setErrorMsg(getErrorMessage(err));
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const parsed = forgotPasswordSchema.safeParse({ email });
    if (!parsed.success) {
      setErrorMsg(parsed.error.issues[0]?.message ?? "Enter a valid email address.");
      return;
    }
    mutation.mutate({ data: parsed.data });
  };

  return (
    <AuthLayout
      title={t("auth.forgot.title")}
      description={t("auth.forgot.description")}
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

      {successMsg ? (
        <div className="flex items-start gap-2 rounded-md border border-emerald-500/40 bg-emerald-500/10 p-3 text-sm text-emerald-700 dark:text-emerald-400">
          <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>{successMsg}</span>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="forgot-email">{t("auth.forgot.email")}</Label>
            <Input
              id="forgot-email"
              type="email"
              autoComplete="email"
              placeholder="you@gym.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </div>
          <Button type="submit" className="w-full" disabled={mutation.isPending}>
            {mutation.isPending ? (
              <>
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                {t("auth.forgot.submitting")}
              </>
            ) : (
              t("auth.forgot.submit")
            )}
          </Button>
        </form>
      )}
    </AuthLayout>
  );
}
