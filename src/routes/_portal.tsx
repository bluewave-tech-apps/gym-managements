import { Outlet, createFileRoute, redirect } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { PortalShell } from "@/components/portal/portal-shell";
import { sessionQueryOptions } from "@/features/auth/queries";

/**
 * Authenticated mobile-first layout for the Member Digital Gym Portal (`/portal/*`).
 * Keeps staff/admin MFA enforcement intact while giving member-only accounts a
 * streamlined fitness-app experience.
 */
export const Route = createFileRoute("/_portal")({
  beforeLoad: async ({ context, location }) => {
    const session = await context.queryClient.ensureQueryData(sessionQueryOptions);
    if (!session) {
      throw redirect({
        to: "/portal/login",
        search: { returnTo: location.href },
      });
    }
    if (session.accountStatus === "suspended" || session.accountStatus === "deactivated") {
      throw redirect({ to: "/account-suspended" });
    }
    if (session.mustChangePassword) {
      throw redirect({ to: "/account/change-password" });
    }
    if (session.mfaRequired) {
      throw redirect({ to: "/mfa-challenge" });
    }
    if (session.mfaEnrollmentRequired) {
      throw redirect({ to: "/account/mfa/setup" });
    }
  },
  component: PortalLayout,
});

function PortalLayout() {
  const { data: session } = useQuery(sessionQueryOptions);
  const showStaffLink = Boolean(
    session?.isPlatformAdmin ||
      session?.memberships.some(
        (m) => m.membershipType === "employee" || m.membershipType === "both",
      ),
  );

  return (
    <PortalShell showStaffLink={showStaffLink}>
      <Outlet />
    </PortalShell>
  );
}
