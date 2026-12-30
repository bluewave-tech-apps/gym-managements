import * as React from "react";
import { useMutation } from "@tanstack/react-query";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { AlertCircle, Loader2 } from "lucide-react";
import { AuthLayout } from "@/features/auth/components/auth-layout";
import { Button } from "@/components/ui/button";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import { getLocalizedErrorMessage } from "@/lib/i18n-utils";
import { exchangeAuthCodeFn } from "@/server/functions/auth";

export const Route = createFileRoute("/auth/callback")({
  component: AuthCallbackPage,
});

function AuthCallbackPage() {
  const { t, locale } = useI18n();
  useDocumentTitle("auth.callback.title", "Completing sign in");
  const navigate = useNavigate();
  const [errorMsg, setErrorMsg] = React.useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    const params = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    return params.get("access_token") ? null : "missing_token";
  });

  const exchange = useMutation({
    mutationFn: exchangeAuthCodeFn,
    onSuccess: async () => {
      await navigate({ to: "/" });
    },
    onError: (err) => setErrorMsg(getLocalizedErrorMessage(err, locale)),
  });

  React.useEffect(() => {
    const hash = window.location.hash.replace(/^#/, "");
    const params = new URLSearchParams(hash);
    const type = params.get("type");
    const accessToken = params.get("access_token");
    const refreshToken = params.get("refresh_token");

    if (type === "recovery" && accessToken) {
      void navigate({ to: "/reset-password", hash });
      return;
    }

    if (accessToken && refreshToken) {
      window.history.replaceState(null, "", window.location.pathname);
      exchange.mutate({ data: { accessToken, refreshToken } });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const displayError =
    errorMsg === "missing_token"
      ? t("auth.callback.missingToken", "No authentication token was found in this callback link.")
      : errorMsg;

  return (
    <AuthLayout
      title={t("auth.callback.title", "Completing sign in")}
      description={t("auth.callback.description", "Verifying your authentication link…")}
    >
      {displayError ? (
        <div className="space-y-4">
          <div
            role="alert"
            className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"
          >
            <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>{displayError}</span>
          </div>
          <Button asChild className="w-full">
            <Link to="/login">{t("auth.callback.goToLogin", "Go to sign in")}</Link>
          </Button>
        </div>
      ) : (
        <div className="flex justify-center py-6">
          <Loader2 className="size-6 animate-spin text-muted-foreground" aria-hidden="true" />
        </div>
      )}
    </AuthLayout>
  );
}
