import { Outlet, createFileRoute } from "@tanstack/react-router";
import { AppShell } from "@/components/layout/app-shell";
import { clientSessionQueryOptions } from "@/features/auth/queries";

/**
 * Pathless authenticated layout.
 *
 * `beforeLoad` is the route-protection boundary. In this foundation phase
 * authentication is deferred: `AUTH_DEV_MODE=true` resolves a dev session
 * and there is no provider to redirect to yet, so the check below is a
 * documented no-op. When auth lands, enable:
 *
 *   const session = await context.queryClient.ensureQueryData(clientSessionQueryOptions);
 *   if (!session.user) throw redirect({ to: "/login", search: { redirect: location.href } });
 *
 * Route guards are UX/navigation aids only — every server function still
 * enforces authentication + permissions independently.
 */
export const Route = createFileRoute("/_app")({
  beforeLoad: async ({ context }) => {
    const session = await context.queryClient.ensureQueryData(clientSessionQueryOptions);
    return { session };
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
