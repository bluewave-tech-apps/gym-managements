import { useMutation, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Ban } from "lucide-react";
import { APP_NAME } from "@/config/app";
import { AuthLayout } from "@/features/auth/components/auth-layout";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n";
import { logoutFn } from "@/server/functions/auth";

export const Route = createFileRoute("/account-suspended")({
  head: () => ({
    meta: [{ title: `Account suspended · ${APP_NAME}` }],
  }),
  component: AccountSuspendedPage,
});

function AccountSuspendedPage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const logout = useMutation({
    mutationFn: () => logoutFn(),
    onSuccess: async () => {
      queryClient.clear();
      await navigate({ to: "/login" });
    },
  });

  return (
    <AuthLayout
      title={t("auth.suspended.title")}
      description={t("auth.suspended.description")}
    >
      <div className="flex justify-center py-2">
        <span className="flex size-12 items-center justify-center rounded-full bg-destructive/10 text-destructive">
          <Ban className="size-6" aria-hidden="true" />
        </span>
      </div>
      <Button
        variant="outline"
        className="w-full"
        onClick={() => logout.mutate()}
        disabled={logout.isPending}
      >
        {t("auth.suspended.signOut")}
      </Button>
    </AuthLayout>
  );
}
