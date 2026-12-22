import { Outlet, createFileRoute, redirect } from "@tanstack/react-router";
import { AppShell } from "@/components/layout/app-shell";
import { sessionQueryOptions } from "@/features/auth/queries";

/**
 * Pathless authenticated layout for all application screens.
 * Enforces verified session, active account status, and MFA assurance level
 * before rendering protected pages.
 */
export const Route = createFileRoute("/_app")({
  beforeLoad: async ({ context, location }) => {
    const session = await context.queryClient.ensureQueryData(sessionQueryOptions);
    if (!session) {
      throw redirect({
        to: "/login",
        search: { returnTo: location.href },
      });
    }
    if (session.accountStatus === "suspended" || session.accountStatus === "deactivated") {
      throw redirect({ to: "/account-suspended" });
    }
    if (
      session.mfaRequired &&
      !location.pathname.startsWith("/account/mfa") &&
      !location.pathname.startsWith("/mfa-challenge")
    ) {
      throw redirect({ to: "/mfa-challenge" });
    }
  },
  component: AppLayout,
});

function AppLayout() {
  return (
    <AppShell>
      <Outlet />
    </AppShell>
  );
}
