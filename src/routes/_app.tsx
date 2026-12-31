import * as React from "react";
import { Outlet, createFileRoute, redirect } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AppShell } from "@/components/layout/app-shell";
import { authorizationQueryOptions, sessionQueryOptions } from "@/features/auth/queries";
import {
  getValidOfflineSessionEnvelope,
  saveOfflineSessionEnvelope,
} from "@/lib/offline/offline-session";
import { syncEngine } from "@/lib/offline/sync-engine";
import { useOrganizationStore } from "@/stores/organization-store";
import { patchSyncState } from "@/stores/sync-store";

/**
 * Pathless authenticated layout for all application screens.
 * Enforces verified session, active account status, MFA assurance level,
 * and batched startup authorization resolution before rendering outlets.
 * When offline, allows startup strictly from a non-secret cached session
 * envelope within the 24-hour grace window (preserving all queued outbox ops).
 */
export const Route = createFileRoute("/_app")({
  beforeLoad: async ({ context, location }) => {
    let session = null;
    let offlineMode = false;

    try {
      session = await context.queryClient.ensureQueryData(sessionQueryOptions);
    } catch (err) {
      if (typeof window !== "undefined" && !navigator.onLine) {
        const envelope = await getValidOfflineSessionEnvelope();
        if (envelope) {
          offlineMode = true;
          patchSyncState({
            connectivity: "offline",
            activeUserId: envelope.userId,
            activeOrgId: envelope.orgId,
            activeBranchId: envelope.activeBranchId,
          });
          return { offlineEnvelope: envelope };
        }
      }
      throw err;
    }

    if (!session) {
      if (typeof window !== "undefined" && !navigator.onLine) {
        const envelope = await getValidOfflineSessionEnvelope();
        if (envelope) {
          offlineMode = true;
          patchSyncState({
            connectivity: "offline",
            activeUserId: envelope.userId,
            activeOrgId: envelope.orgId,
            activeBranchId: envelope.activeBranchId,
          });
          return { offlineEnvelope: envelope };
        }
      }
      throw redirect({
        to: "/login",
        search: { returnTo: location.href },
      });
    }

    if (session.accountStatus === "suspended" || session.accountStatus === "deactivated") {
      throw redirect({ to: "/account-suspended" });
    }
    if (session.mustChangePassword) {
      if (!location.pathname.startsWith("/account/change-password")) {
        throw redirect({ to: "/account/change-password" });
      }
    } else if (session.mfaRequired) {
      if (
        !location.pathname.startsWith("/account/mfa") &&
        !location.pathname.startsWith("/mfa-challenge")
      ) {
        throw redirect({ to: "/mfa-challenge" });
      }
    } else if (session.mfaEnrollmentRequired) {
      if (
        !location.pathname.startsWith("/account/mfa") &&
        !location.pathname.startsWith("/mfa-challenge")
      ) {
        throw redirect({ to: "/account/mfa/setup" });
      }
    }

    if (
      !offlineMode &&
      !session.mustChangePassword &&
      !session.mfaEnrollmentRequired &&
      !session.mfaRequired
    ) {
      // Preload batched effective permissions, screens, and accessible branches once.
      const authCtx = await context.queryClient.ensureQueryData(authorizationQueryOptions(null));
      if (typeof window !== "undefined" && session.activeOrganizationId) {
        const activeOrg = session.memberships.find(
          (m) => m.organizationId === session.activeOrganizationId,
        );
        void saveOfflineSessionEnvelope({
          userId: session.userId,
          email: session.email,
          fullName: session.fullName,
          orgId: session.activeOrganizationId,
          orgName: activeOrg?.organizationName ?? "",
          activeBranchId: authCtx.accessibleBranches[0]?.id ?? null,
          accountStatus: session.accountStatus,
          mfaRequired: session.mfaRequired,
          permissions: authCtx.permissions,
          screens: authCtx.screens,
          branches: authCtx.accessibleBranches.map((b) => ({
            id: b.id,
            name: b.name,
            code: null,
            timezone: "UTC",
          })),
          isPlatformAdmin: authCtx.isPlatformAdmin,
        }).catch(() => {});
      }
    }
    return { offlineEnvelope: null };
  },
  component: AppLayout,
});

function AppLayout() {
  const queryClient = useQueryClient();
  const { data: session } = useQuery(sessionQueryOptions);
  const { data: authCtx } = useQuery(authorizationQueryOptions(null));

  const activeMembership = React.useMemo(
    () =>
      session?.memberships.find((m) => m.organizationId === session.activeOrganizationId) ?? null,
    [session],
  );

  React.useEffect(() => {
    useOrganizationStore.getState().syncFromSession(activeMembership);
  }, [activeMembership]);

  React.useEffect(() => {
    const userId = session?.userId;
    const orgId = session?.activeOrganizationId;
    if (!userId || !orgId) return;
    const branchId = authCtx?.accessibleBranches[0]?.id ?? null;

    return syncEngine.start({
      userId,
      orgId,
      branchId,
      onDataSynced: () => {
        void queryClient.invalidateQueries({ queryKey: ["members"] });
        void queryClient.invalidateQueries({ queryKey: ["attendance"] });
        void queryClient.invalidateQueries({ queryKey: ["scheduling"] });
        void queryClient.invalidateQueries({ queryKey: ["sync"] });
      },
    });
  }, [session?.userId, session?.activeOrganizationId, authCtx?.accessibleBranches, queryClient]);

  return (
    <AppShell>
      <Outlet />
    </AppShell>
  );
}
