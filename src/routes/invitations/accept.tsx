import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { AlertCircle, CheckCircle2, Loader2 } from "lucide-react";
import { z } from "zod";
import { APP_NAME } from "@/config/app";
import { AuthLayout } from "@/features/auth/components/auth-layout";
import { invitationPreviewQueryOptions } from "@/features/auth/queries";
import { acceptInvitationSchema } from "@/features/auth/schemas";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import { formatStatusLabel, getLocalizedErrorMessage } from "@/lib/i18n-utils";
import { translateValidationError } from "@/lib/i18n/validation";
import { acceptInvitationFn } from "@/server/functions/auth";

export const Route = createFileRoute("/invitations/accept")({
  validateSearch: z.object({
    token: z.string().default(""),
  }),
  head: () => ({
    meta: [{ title: `Accept invitation · ${APP_NAME}` }],
  }),
  component: AcceptInvitationPage,
});

function AcceptInvitationPage() {
  const { t, locale } = useI18n();
  useDocumentTitle("auth.invite.pageTitle");
  const { token: urlToken } = Route.useSearch();
  const [token] = React.useState(urlToken);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const preview = useQuery(invitationPreviewQueryOptions(token));

  // Scrub invitation token from browser URL/history after capturing in memory
  React.useEffect(() => {
    if (typeof window !== "undefined" && window.location.search.includes("token=")) {
      window.history.replaceState(null, "", window.location.pathname);
    }
  }, []);

  const [fullName, setFullName] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  const accept = useMutation({
    mutationFn: acceptInvitationFn,
    onSuccess: async (res) => {
      await queryClient.invalidateQueries({ queryKey: ["session"] });
      await navigate({ to: res.redirectTo as "/" });
    },
    onError: (err) => setErrorMsg(getLocalizedErrorMessage(err, locale)),
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const parsed = acceptInvitationSchema.safeParse({
      token,
      ...(preview.data?.requiresAccountCreation ? { fullName, password } : {}),
    });
    if (!parsed.success) {
      setErrorMsg(
        translateValidationError(parsed.error, locale) || t("auth.invite.completeFields"),
      );
      return;
    }
    accept.mutate({ data: parsed.data });
  };

  if (!token || token.length < 20) {
    return (
      <AuthLayout title={t("auth.invite.title")} description={t("auth.invite.invalid")}>
        <Button asChild className="w-full">
          <Link to="/login">{t("auth.login.submit")}</Link>
        </Button>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title={t("auth.invite.title")}
      description={
        preview.data
          ? preview.data.organizationName
          : t("auth.invite.description")
      }
      footer={
        <Link to="/login" className="underline underline-offset-4 hover:text-foreground">
          {t("auth.forgot.backToLogin")}
        </Link>
      }
    >
      {preview.isPending ? (
        <div className="flex justify-center py-6">
          <Loader2 className="size-6 animate-spin text-muted-foreground" aria-hidden="true" />
        </div>
      ) : preview.isError ? (
        <div className="space-y-4">
          <div
            role="alert"
            className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"
          >
            <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>{getLocalizedErrorMessage(preview.error, locale)}</span>
          </div>
          <Button asChild variant="outline" className="w-full">
            <Link to="/login">{t("auth.forgot.backToLogin")}</Link>
          </Button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="rounded-md border bg-muted/40 p-3 text-sm">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium">{preview.data.organizationName}</span>
              <Badge variant="secondary" className="capitalize">
                {formatStatusLabel(preview.data.invitationType, locale)}
              </Badge>
            </div>
            <p className="mt-1 text-xs text-muted-foreground" dir="ltr">
              {preview.data.email}
            </p>
          </div>

          {errorMsg ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"
            >
              <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <span>{errorMsg}</span>
            </div>
          ) : null}

          {preview.data.requiresAccountCreation ? (
            <>
              <div className="space-y-1.5">
                <Label htmlFor="invite-name">{t("auth.invite.fullName")}</Label>
                <Input
                  id="invite-name"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder={t("auth.invite.fullName")}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="invite-password">{t("auth.invite.password")}</Label>
                <Input
                  id="invite-password"
                  type="password"
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
              </div>
            </>
          ) : (
            <div className="flex items-start gap-2 rounded-md border border-emerald-500/40 bg-emerald-500/10 p-3 text-sm text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <span>{t("auth.invite.signedInConfirm")}</span>
            </div>
          )}

          <Button type="submit" className="w-full" disabled={accept.isPending}>
            {accept.isPending ? (
              <>
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                {t("auth.invite.submitting")}
              </>
            ) : (
              t("auth.invite.submit")
            )}
          </Button>
        </form>
      )}
    </AuthLayout>
  );
}
