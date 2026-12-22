import { useMutation, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Ban } from "lucide-react";
import { APP_NAME } from "@/config/app";
import { AuthLayout } from "@/features/auth/components/auth-layout";
import { Button } from "@/components/ui/button";
import { logoutFn } from "@/server/functions/auth";

export const Route = createFileRoute("/account-suspended")({
  head: () => ({
    meta: [{ title: `Account suspended · ${APP_NAME}` }],
  }),
  component: AccountSuspendedPage,
});

function AccountSuspendedPage() {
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
      title="Account suspended"
      description="Your account is currently suspended and cannot access organization resources. Please contact your administrator."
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
        Sign out
      </Button>
    </AuthLayout>
  );
}
