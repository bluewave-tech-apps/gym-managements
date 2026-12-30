import { Link, createFileRoute } from "@tanstack/react-router";
import { ShieldAlert } from "lucide-react";
import { APP_NAME } from "@/config/app";
import { AuthLayout } from "@/features/auth/components/auth-layout";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n";

export const Route = createFileRoute("/unauthorized")({
  head: () => ({
    meta: [{ title: `Access denied · ${APP_NAME}` }],
  }),
  component: UnauthorizedPage,
});

function UnauthorizedPage() {
  const { t } = useI18n();
  return (
    <AuthLayout
      title={t("auth.unauthorized.title")}
      description={t("auth.unauthorized.description")}
    >
      <div className="flex justify-center py-2">
        <span className="flex size-12 items-center justify-center rounded-full bg-destructive/10 text-destructive">
          <ShieldAlert className="size-6" aria-hidden="true" />
        </span>
      </div>
      <div className="flex flex-col gap-2">
        <Button asChild className="w-full">
          <Link to="/">{t("auth.unauthorized.home")}</Link>
        </Button>
        <Button asChild variant="outline" className="w-full">
          <Link to="/login">{t("userMenu.signIn")}</Link>
        </Button>
      </div>
    </AuthLayout>
  );
}
