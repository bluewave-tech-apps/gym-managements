import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { Dumbbell } from "lucide-react";
import { APP_NAME } from "@/config/app";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { LocaleToggle } from "@/components/layout/locale-toggle";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { MemberAuthForm } from "@/components/portal/member-auth-form";
import { useI18n } from "@/lib/i18n";
import { getAuthPublicCapabilitiesFn } from "@/server/functions/auth";

export const Route = createFileRoute("/portal/login")({
  validateSearch: z.object({
    returnTo: z.string().optional(),
  }),
  head: () => ({ meta: [{ title: `Member Login · ${APP_NAME}` }] }),
  component: PortalLoginPage,
});

function PortalLoginPage() {
  const { returnTo } = Route.useSearch();
  const navigate = useNavigate();
  const { t } = useI18n();
  const caps = useQuery({
    queryKey: ["auth", "capabilities"],
    queryFn: () => getAuthPublicCapabilitiesFn(),
    staleTime: 60_000,
  });

  return (
    <div className="flex min-h-dvh flex-col bg-gradient-to-b from-brand/5 via-background to-background px-4 py-6">
      <div className="mx-auto flex w-full max-w-md items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="flex size-9 items-center justify-center rounded-xl bg-brand text-brand-foreground shadow-sm">
            <Dumbbell className="size-4" aria-hidden="true" />
          </div>
          <span className="text-sm font-semibold">{APP_NAME}</span>
        </div>
        <div className="flex items-center gap-1">
          <LocaleToggle />
          <ThemeToggle />
        </div>
      </div>

      <div className="mx-auto my-auto w-full max-w-md py-8">
        <Card className="border-border/60 shadow-lg">
          <CardHeader className="text-center">
            <CardTitle className="text-xl">{t("portal.auth.title")}</CardTitle>
            <CardDescription>{t("portal.auth.subtitle")}</CardDescription>
          </CardHeader>
          <CardContent>
            <MemberAuthForm
              returnTo={returnTo}
              phoneOtpEnabled={caps.data?.phoneOtpEnabled ?? false}
              onAuthenticated={(redirectTo) => {
                void navigate({ to: redirectTo as "/portal" });
              }}
            />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
