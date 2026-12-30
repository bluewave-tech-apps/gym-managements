import { create } from "zustand";
import { useShallow } from "zustand/react/shallow";
import type { SessionMembership } from "@/server/auth/types";

export interface OrganizationStoreState {
  organizationId: string | null;
  name: string | null;
  slug: string | null;
  timezone: string | null;
  currencyCode: string | null;
  defaultLocale: "en" | "ar" | null;
  requireMfaForPrivileged: boolean | null;
  requireMfaForAllStaff: boolean | null;
  isHydrated: boolean;
}

export interface OrganizationDetailsSnapshot {
  id: string;
  name: string;
  slug: string;
  timezone: string;
  currency_code: string;
  organization_settings?: {
    default_locale?: string | null;
    require_mfa_for_privileged?: boolean | null;
    require_mfa_for_all_staff?: boolean | null;
  } | null;
}

export interface OrganizationStoreActions {
  syncFromSession: (membership: SessionMembership | null) => void;
  syncFromDetails: (org: OrganizationDetailsSnapshot) => void;
  setCurrencyCode: (currencyCode: string) => void;
  reset: () => void;
}

export type OrganizationStore = OrganizationStoreState & OrganizationStoreActions;

const INITIAL_STATE: OrganizationStoreState = {
  organizationId: null,
  name: null,
  slug: null,
  timezone: null,
  currencyCode: null,
  defaultLocale: null,
  requireMfaForPrivileged: null,
  requireMfaForAllStaff: null,
  isHydrated: false,
};

/**
 * Zustand store caching the active organization's profile and core settings.
 *
 * Synced from TanStack Query (`sessionQueryOptions` and `organizationDetailsQueryOptions`),
 * eagerly patched on mutations for zero-flicker UI updates, and cleared on logout or
 * organization switch.
 */
export const useOrganizationStore = create<OrganizationStore>()((set, _get, store) => ({
  ...INITIAL_STATE,

  syncFromSession: (membership) => {
    if (!membership) {
      set(store.getInitialState());
      return;
    }
    set((state) => {
      const orgChanged = state.organizationId !== membership.organizationId;
      return {
        organizationId: membership.organizationId,
        name: membership.organizationName,
        slug: membership.organizationSlug,
        // Preserve fetched timezone for the same org; clear on org switch until details load.
        timezone: orgChanged ? null : state.timezone,
        currencyCode: membership.currencyCode,
        defaultLocale: membership.defaultLocale,
        requireMfaForPrivileged: membership.requireMfaForPrivileged,
        requireMfaForAllStaff: membership.requireMfaForAllStaff,
        isHydrated: true,
      };
    });
  },

  syncFromDetails: (org) => {
    set((state) => {
      const orgChanged = state.organizationId !== org.id;
      const settings = org.organization_settings;
      const normalizedLocale =
        settings?.default_locale === "ar"
          ? "ar"
          : settings?.default_locale === "en"
            ? "en"
            : orgChanged
              ? null
              : state.defaultLocale;

      return {
        organizationId: org.id,
        name: org.name,
        slug: org.slug,
        timezone: org.timezone,
        currencyCode: org.currency_code,
        defaultLocale: normalizedLocale,
        requireMfaForPrivileged:
          settings?.require_mfa_for_privileged ??
          (orgChanged ? null : state.requireMfaForPrivileged),
        requireMfaForAllStaff:
          settings?.require_mfa_for_all_staff ??
          (orgChanged ? null : state.requireMfaForAllStaff),
        isHydrated: true,
      };
    });
  },

  setCurrencyCode: (currencyCode) => {
    set((state) =>
      state.currencyCode === currencyCode ? state : { currencyCode },
    );
  },

  reset: () => {
    set(store.getInitialState());
  },
}));

/** Subscribe to the active organization's core settings slice with shallow equality. */
export function useActiveOrganization() {
  return useOrganizationStore(
    useShallow((state) => ({
      organizationId: state.organizationId,
      name: state.name,
      slug: state.slug,
      timezone: state.timezone,
      currencyCode: state.currencyCode,
      defaultLocale: state.defaultLocale,
      requireMfaForPrivileged: state.requireMfaForPrivileged,
      requireMfaForAllStaff: state.requireMfaForAllStaff,
      isHydrated: state.isHydrated,
    })),
  );
}
