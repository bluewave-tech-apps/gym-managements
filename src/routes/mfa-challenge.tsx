import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { AlertCircle, Loader2, ShieldCheck } from "lucide-react";
import { APP_NAME } from "@/config/app";
import { AuthLayout } from "@/features/auth/components/auth-layout";
import { mfaFactorsQueryOptions } from "@/features/auth/queries";
import { totpCodeSchema } from "@/features/auth/schemas";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getErrorMessage } from "@/lib/errors";
import { useI18n } from "@/lib/i18n";
import { logoutFn, verifyMfaTotpFn } from "@/server/functions/auth";

export const Route = createFileRoute("/mfa-challenge")({
  head: () => ({
    meta: [{ title: `Two-factor verification · ${APP_NAME}` }],
  }),
  component: MfaChallengePage,
});

function MfaChallengePage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { data, isPending } = useQuery(mfaFactorsQueryOptions);
  const [code, setCode] = React.useState("");
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  const verifiedFactor = data?.factors.find((f) => f.status === "verified");

  const verify = useMutation({
    mutationFn: verifyMfaTotpFn,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["session"] });
      await navigate({ to: "/" });
    },
    onError: (err) => setErrorMsg(getErrorMessage(err)),
  });

  const logout = useMutation({
    mutationFn: () => logoutFn(),
    onSuccess: async () => {
      queryClient.clear();
      await navigate({ to: "/login" });
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!verifiedFactor) {
      setErrorMsg("No verified authenticator factor was found.");
      return;
    }
    const parsed = totpCodeSchema.safeParse({ factorId: verifiedFactor.id, code });
    if (!parsed.success) {
      setErrorMsg(parsed.error.issues[0]?.message ?? "Enter a 6-digit code.");
      return;
    }
    verify.mutate({ data: parsed.data });
  };

  return (
    <AuthLayout
      title={t("auth.mfa.title")}
      description={t("auth.mfa.description")}
      footer={
        <button
          type="button"
          className="underline underline-offset-4 hover:text-foreground"
          onClick={() => logout.mutate()}
        >
          {t("auth.mfa.signOut")}
        </button>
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

      <div className="flex justify-center py-1">
        <span className="flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary">
          <ShieldCheck className="size-6" aria-hidden="true" />
        </span>
      </div>

      {isPending ? (
        <div className="flex justify-center py-4">
          <Loader2 className="size-5 animate-spin text-muted-foreground" aria-hidden="true" />
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="mfa-code">{t("auth.mfa.code")}</Label>
            <Input
              id="mfa-code"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              placeholder="000000"
              dir="ltr"
              className="text-center font-mono text-lg tracking-widest"
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
              required
            />
          </div>
          <Button type="submit" className="w-full" disabled={verify.isPending || !verifiedFactor}>
            {verify.isPending ? (
              <>
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                {t("auth.mfa.submitting")}
              </>
            ) : (
              t("auth.mfa.submit")
            )}
          </Button>
        </form>
      )}
    </AuthLayout>
  );
}
