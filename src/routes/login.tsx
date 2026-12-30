import * as React from "react";
import { useForm } from "@tanstack/react-form";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { AlertCircle, Loader2 } from "lucide-react";
import { z } from "zod";
import { APP_NAME } from "@/config/app";
import { AuthLayout } from "@/features/auth/components/auth-layout";
import { loginSchema } from "@/features/auth/schemas";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useI18n } from "@/lib/i18n";
import { getLocalizedErrorMessage } from "@/lib/i18n/index";
import { loginFn } from "@/server/functions/auth";

export const Route = createFileRoute("/login")({
  validateSearch: z.object({
    returnTo: z.string().optional(),
  }),
  head: () => ({
    meta: [{ title: `Sign in · ${APP_NAME}` }],
  }),
  component: LoginPage,
});

function LoginPage() {
  const { returnTo } = Route.useSearch();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { t, locale } = useI18n();
  const [serverError, setServerError] = React.useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: loginFn,
    onSuccess: async (res) => {
      await queryClient.invalidateQueries({ queryKey: ["session"] });
      await navigate({ to: res.redirectTo as "/" });
    },
    onError: (err) => {
      setServerError(getLocalizedErrorMessage(err, locale) || t("auth.login.errorDefault"));
    },
  });

  const form = useForm({
    defaultValues: { email: "", password: "" },
    onSubmit: async ({ value }) => {
      setServerError(null);
      const parsed = loginSchema.safeParse({ ...value, returnTo });
      if (!parsed.success) {
        setServerError(parsed.error.issues[0]?.message ?? t("auth.login.checkInput"));
        return;
      }
      await mutation.mutateAsync({ data: parsed.data });
    },
  });

  return (
    <AuthLayout
      title={t("auth.login.title")}
      description={t("auth.login.description")}
      footer={
        <div className="flex flex-col gap-2">
          <Link to="/forgot-password" className="underline underline-offset-4 hover:text-foreground">
            {t("auth.login.forgotPassword")}
          </Link>
          <p>
            {t("auth.login.needAccess")}{" "}
            <Link to="/register-request" className="underline underline-offset-4 hover:text-foreground">
              {t("auth.login.requestJoin")}
            </Link>
          </p>
        </div>
      }
    >
      {serverError ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>{serverError}</span>
        </div>
      ) : null}

      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void form.handleSubmit();
        }}
      >
        <form.Field name="email">
          {(field) => (
            <div className="space-y-1.5">
              <Label htmlFor="login-email">{t("auth.login.email")}</Label>
              <Input
                id="login-email"
                type="email"
                autoComplete="email"
                placeholder="you@gym.com"
                value={field.state.value}
                onBlur={field.handleBlur}
                onChange={(e) => field.handleChange(e.target.value)}
                required
              />
            </div>
          )}
        </form.Field>

        <form.Field name="password">
          {(field) => (
            <div className="space-y-1.5">
              <Label htmlFor="login-password">{t("auth.login.password")}</Label>
              <Input
                id="login-password"
                type="password"
                autoComplete="current-password"
                placeholder="••••••••••"
                value={field.state.value}
                onBlur={field.handleBlur}
                onChange={(e) => field.handleChange(e.target.value)}
                required
              />
            </div>
          )}
        </form.Field>

        <Button type="submit" className="w-full" disabled={mutation.isPending}>
          {mutation.isPending ? (
            <>
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              {t("auth.login.submitting")}
            </>
          ) : (
            t("auth.login.submit")
          )}
        </Button>
      </form>
    </AuthLayout>
  );
}
