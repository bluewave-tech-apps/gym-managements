import * as React from "react";
import { useMutation } from "@tanstack/react-query";
import { Link, createFileRoute } from "@tanstack/react-router";
import { AlertCircle, CheckCircle2, Loader2, Mail } from "lucide-react";
import { APP_NAME } from "@/config/app";
import { AuthLayout } from "@/features/auth/components/auth-layout";
import { resendVerificationSchema } from "@/features/auth/schemas";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getErrorMessage } from "@/lib/errors";
import { exchangeAuthCodeFn, resendVerificationFn } from "@/server/functions/auth";

export const Route = createFileRoute("/verify-email")({
  head: () => ({
    meta: [{ title: `Verify email · ${APP_NAME}` }],
  }),
  component: VerifyEmailPage,
});

function VerifyEmailPage() {
  const [email, setEmail] = React.useState("");
  const [verified, setVerified] = React.useState(false);
  const [statusMsg, setStatusMsg] = React.useState<string | null>(null);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  const exchange = useMutation({
    mutationFn: exchangeAuthCodeFn,
    onSuccess: () => {
      setVerified(true);
      setStatusMsg("Your email address has been verified.");
    },
    onError: (err) => setErrorMsg(getErrorMessage(err)),
  });

  const resend = useMutation({
    mutationFn: resendVerificationFn,
    onSuccess: (res) => {
      setStatusMsg(res.message);
      setErrorMsg(null);
    },
    onError: (err) => setErrorMsg(getErrorMessage(err)),
  });

  React.useEffect(() => {
    const hash = window.location.hash.replace(/^#/, "");
    if (!hash) return;
    const params = new URLSearchParams(hash);
    const accessToken = params.get("access_token");
    const refreshToken = params.get("refresh_token");
    if (accessToken && refreshToken) {
      window.history.replaceState(null, "", window.location.pathname);
      exchange.mutate({ data: { accessToken, refreshToken } });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleResend = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const parsed = resendVerificationSchema.safeParse({ email });
    if (!parsed.success) {
      setErrorMsg(parsed.error.issues[0]?.message ?? "Enter a valid email address.");
      return;
    }
    resend.mutate({ data: parsed.data });
  };

  return (
    <AuthLayout
      title={verified ? "Email verified" : "Verify your email"}
      description={
        verified
          ? "Your account is verified and ready to use."
          : "Check your inbox for a verification link, or request a fresh one below."
      }
      footer={
        <Link to="/login" className="underline underline-offset-4 hover:text-foreground">
          Back to sign in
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

      {statusMsg ? (
        <div className="flex items-start gap-2 rounded-md border border-emerald-500/40 bg-emerald-500/10 p-3 text-sm text-emerald-700 dark:text-emerald-400">
          <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>{statusMsg}</span>
        </div>
      ) : null}

      {verified ? (
        <Button asChild className="w-full">
          <Link to="/">Continue to dashboard</Link>
        </Button>
      ) : (
        <form onSubmit={handleResend} className="space-y-4">
          <div className="flex justify-center py-2">
            <span className="flex size-12 items-center justify-center rounded-full bg-muted">
              <Mail className="size-6 text-muted-foreground" aria-hidden="true" />
            </span>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="verify-email-input">Email</Label>
            <Input
              id="verify-email-input"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@gym.com"
              required
            />
          </div>
          <Button type="submit" className="w-full" disabled={resend.isPending || exchange.isPending}>
            {resend.isPending || exchange.isPending ? (
              <>
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                Please wait…
              </>
            ) : (
              "Resend verification email"
            )}
          </Button>
        </form>
      )}
    </AuthLayout>
  );
}
