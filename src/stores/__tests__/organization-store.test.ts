import { beforeEach, describe, expect, it } from "vitest";
import type { SessionMembership } from "@/server/auth/types";
import { useOrganizationStore } from "@/stores/organization-store";

const orgAMembership: SessionMembership = {
  organizationId: "11111111-1111-4111-8111-111111111111",
  organizationName: "Downtown Gym",
  organizationSlug: "downtown-gym",
  organizationStatus: "active",
  membershipType: "employee",
  membershipStatus: "active",
  requireMfaForPrivileged: true,
  requireMfaForAllStaff: false,
  defaultLocale: "ar",
  currencyCode: "EGP",
  roles: [],
};

const orgBMembership: SessionMembership = {
  organizationId: "22222222-2222-4222-8222-222222222222",
  organizationName: "London Gym",
  organizationSlug: "london-gym",
  organizationStatus: "active",
  membershipType: "employee",
  membershipStatus: "active",
  requireMfaForPrivileged: false,
  requireMfaForAllStaff: true,
  defaultLocale: "en",
  currencyCode: "GBP",
  roles: [],
};

describe("useOrganizationStore", () => {
  beforeEach(() => {
    useOrganizationStore.getState().reset();
  });

  it("starts unhydrated with null fields", () => {
    const state = useOrganizationStore.getState();
    expect(state.isHydrated).toBe(false);
    expect(state.organizationId).toBeNull();
    expect(state.currencyCode).toBeNull();
  });

  it("hydrates core fields from session membership", () => {
    useOrganizationStore.getState().syncFromSession(orgAMembership);
    const state = useOrganizationStore.getState();

    expect(state.isHydrated).toBe(true);
    expect(state.organizationId).toBe(orgAMembership.organizationId);
    expect(state.name).toBe("Downtown Gym");
    expect(state.slug).toBe("downtown-gym");
    expect(state.currencyCode).toBe("EGP");
    expect(state.defaultLocale).toBe("ar");
    expect(state.requireMfaForPrivileged).toBe(true);
    expect(state.requireMfaForAllStaff).toBe(false);
    expect(state.timezone).toBeNull();
  });

  it("merges full details and preserves timezone on subsequent session sync for same org", () => {
    useOrganizationStore.getState().syncFromSession(orgAMembership);
    useOrganizationStore.getState().syncFromDetails({
      id: orgAMembership.organizationId,
      name: "Downtown Gym HQ",
      slug: "downtown-gym",
      timezone: "Africa/Cairo",
      currency_code: "EGP",
      organization_settings: {
        default_locale: "ar",
        require_mfa_for_privileged: true,
        require_mfa_for_all_staff: true,
      },
    });

    expect(useOrganizationStore.getState().timezone).toBe("Africa/Cairo");
    expect(useOrganizationStore.getState().name).toBe("Downtown Gym HQ");
    expect(useOrganizationStore.getState().requireMfaForAllStaff).toBe(true);

    // Re-syncing session for the same org must keep already-loaded timezone
    useOrganizationStore.getState().syncFromSession(orgAMembership);
    expect(useOrganizationStore.getState().timezone).toBe("Africa/Cairo");
  });

  it("clears previous org timezone when switching organizations", () => {
    useOrganizationStore.getState().syncFromDetails({
      id: orgAMembership.organizationId,
      name: "Downtown Gym",
      slug: "downtown-gym",
      timezone: "Africa/Cairo",
      currency_code: "EGP",
    });

    useOrganizationStore.getState().syncFromSession(orgBMembership);
    const state = useOrganizationStore.getState();

    expect(state.organizationId).toBe(orgBMembership.organizationId);
    expect(state.currencyCode).toBe("GBP");
    expect(state.defaultLocale).toBe("en");
    expect(state.timezone).toBeNull();
  });

  it("patches currency code synchronously without dropping other settings", () => {
    useOrganizationStore.getState().syncFromDetails({
      id: orgAMembership.organizationId,
      name: "Downtown Gym",
      slug: "downtown-gym",
      timezone: "Africa/Cairo",
      currency_code: "USD",
    });

    useOrganizationStore.getState().setCurrencyCode("SAR");
    const state = useOrganizationStore.getState();

    expect(state.currencyCode).toBe("SAR");
    expect(state.timezone).toBe("Africa/Cairo");
    expect(state.name).toBe("Downtown Gym");
  });

  it("resets completely on null membership or explicit reset()", () => {
    useOrganizationStore.getState().syncFromSession(orgAMembership);
    useOrganizationStore.getState().syncFromSession(null);

    expect(useOrganizationStore.getState().isHydrated).toBe(false);
    expect(useOrganizationStore.getState().organizationId).toBeNull();
    expect(useOrganizationStore.getState().currencyCode).toBeNull();

    useOrganizationStore.getState().syncFromSession(orgBMembership);
    useOrganizationStore.getState().reset();
    expect(useOrganizationStore.getState().isHydrated).toBe(false);
    expect(useOrganizationStore.getState().currencyCode).toBeNull();
  });
});
