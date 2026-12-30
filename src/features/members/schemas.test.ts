import { describe, expect, it } from "vitest";
import {
  membershipSettingsSchema,
  memberStatusSchema,
  registerMemberSchema,
} from "./schemas";
import {
  extendedMembershipSettingsSchema,
  updateMembershipSettingsSchema,
} from "./schemas-extended";

const BRANCH_ID = "11111111-1111-4111-8111-111111111111";
const MEMBER_ID = "22222222-2222-4222-8222-222222222222";

describe("members schemas", () => {
  it("allows walk-in member registration without email or auth account", () => {
    const parsed = registerMemberSchema.safeParse({
      registrationBranchId: BRANCH_ID,
      firstName: "Ahmed",
      lastName: "Hassan",
      primaryPhone: "+201001234567",
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.sendInvitation).toBe(false);
      expect(parsed.data.confirmDuplicateOverride).toBe(false);
    }
  });

  it("rejects unknown fields via .strict()", () => {
    const parsed = registerMemberSchema.safeParse({
      registrationBranchId: BRANCH_ID,
      firstName: "Ahmed",
      isAdmin: true,
    });
    expect(parsed.success).toBe(false);
  });

  it("accepts decoupled member statuses and rejects 'frozen' (subscription-only)", () => {
    expect(
      memberStatusSchema.safeParse({ memberId: MEMBER_ID, status: "blocked", reason: "Conduct violation" })
        .success,
    ).toBe(true);
    expect(
      memberStatusSchema.safeParse({ memberId: MEMBER_ID, status: "archived", reason: "Member relocated" })
        .success,
    ).toBe(true);
    expect(
      memberStatusSchema.safeParse({ memberId: MEMBER_ID, status: "frozen", reason: "Travel" }).success,
    ).toBe(false);
  });

  it("validates membership settings prefixes and percentages", () => {
    const valid = membershipSettingsSchema.safeParse({
      requireNationalId: false,
      requireVerifiedAccountForActiveMember: false,
      duplicatePhonePolicy: "block",
      duplicateNationalIdPolicy: "warn",
      multiBranchAccessMode: "all_branches",
      defaultTaxRatePercent: 14,
      maxAutoDiscountPercent: 10,
      expiringSoonDays: 7,
      qrAutoIssueOnMemberCreate: true,
      memberCodePrefix: "MEM",
      subscriptionCodePrefix: "SUB",
      paymentCodePrefix: "PAY",
      refundCodePrefix: "REF",
    });
    expect(valid.success).toBe(true);

    const bad = membershipSettingsSchema.safeParse({
      requireNationalId: false,
      requireVerifiedAccountForActiveMember: false,
      duplicatePhonePolicy: "block",
      duplicateNationalIdPolicy: "warn",
      multiBranchAccessMode: "all_branches",
      defaultTaxRatePercent: 150,
      maxAutoDiscountPercent: 10,
      expiringSoonDays: 7,
      qrAutoIssueOnMemberCreate: true,
      memberCodePrefix: "MEM",
      subscriptionCodePrefix: "SUB",
      paymentCodePrefix: "PAY",
      refundCodePrefix: "REF",
    });
    expect(bad.success).toBe(false);
  });

  it("extends membershipSettingsSchema with all extended policy fields", () => {
    const core = {
      requireNationalId: false,
      requireVerifiedAccountForActiveMember: false,
      duplicatePhonePolicy: "block" as const,
      duplicateNationalIdPolicy: "warn" as const,
      multiBranchAccessMode: "all_branches" as const,
      defaultTaxRatePercent: 14,
      maxAutoDiscountPercent: 10,
      expiringSoonDays: 7,
      qrAutoIssueOnMemberCreate: true,
      memberCodePrefix: "MEM",
      subscriptionCodePrefix: "SUB",
      paymentCodePrefix: "PAY",
      refundCodePrefix: "REF",
    };
    const extended = {
      autoGenerateMemberCode: true,
      memberCodeFormat: "{PREFIX}-{SEQ:6}",
      requireDateOfBirth: false,
      requireProfilePhoto: false,
      duplicateDetectionEnabled: true,
      allowSharedPhones: true,
      guardianRequiredForMinors: true,
      minorAgeThreshold: 18,
      medicalProfileEnabled: false,
      memberAgreementRequired: true,
      privacyConsentRequired: true,
      enableMemberTags: true,
      enableMemberNotes: true,
      enableImport: true,
      enableExport: true,
      enableMemberMerge: true,
      defaultCountryCode: "EG",
    };

    expect(extendedMembershipSettingsSchema.safeParse({ ...core, ...extended }).success).toBe(true);
    expect(extendedMembershipSettingsSchema.safeParse(core).success).toBe(false);
  });

  it("supports partial updates via updateMembershipSettingsSchema while guarding empty/invalid patches", () => {
    const orgCorePayload = {
      requireNationalId: true,
      requireVerifiedAccountForActiveMember: false,
      duplicatePhonePolicy: "warn" as const,
      duplicateNationalIdPolicy: "block" as const,
      multiBranchAccessMode: "home_branch_only" as const,
      defaultTaxRatePercent: 14,
      maxAutoDiscountPercent: 15,
      expiringSoonDays: 10,
      qrAutoIssueOnMemberCreate: true,
      memberCodePrefix: "MEM",
      subscriptionCodePrefix: "SUB",
      paymentCodePrefix: "PAY",
      refundCodePrefix: "REF",
    };
    const membersPagePayload = {
      autoGenerateMemberCode: true,
      memberCodePrefix: "GYM",
      memberCodeFormat: "{PREFIX}-{YYYY}-{SEQ:5}",
      minorAgeThreshold: 18,
      defaultCountryCode: "eg",
      requireNationalId: false,
      requireDateOfBirth: true,
      requireProfilePhoto: false,
      duplicateDetectionEnabled: true,
      allowSharedPhones: false,
      guardianRequiredForMinors: true,
      medicalProfileEnabled: true,
      memberAgreementRequired: true,
      privacyConsentRequired: true,
      enableMemberTags: true,
      enableMemberNotes: true,
      enableImport: true,
      enableExport: true,
      enableMemberMerge: false,
    };

    expect(updateMembershipSettingsSchema.safeParse(orgCorePayload).success).toBe(true);
    const parsedMembers = updateMembershipSettingsSchema.safeParse(membersPagePayload);
    expect(parsedMembers.success).toBe(true);
    if (parsedMembers.success) {
      expect(parsedMembers.data.defaultCountryCode).toBe("EG");
    }

    expect(updateMembershipSettingsSchema.safeParse({}).success).toBe(false);
    expect(
      updateMembershipSettingsSchema.safeParse({
        organizationId: BRANCH_ID,
      }).success,
    ).toBe(false);
    expect(
      updateMembershipSettingsSchema.safeParse({
        requireNationalId: true,
        unknownFlag: true,
      }).success,
    ).toBe(false);
    expect(
      updateMembershipSettingsSchema.safeParse({
        memberCodeFormat: "{PREFIX}-0001",
      }).success,
    ).toBe(false);
    expect(
      updateMembershipSettingsSchema.safeParse({
        minorAgeThreshold: 10,
      }).success,
    ).toBe(false);
    expect(
      updateMembershipSettingsSchema.safeParse({
        defaultCountryCode: "EGY",
      }).success,
    ).toBe(false);
  });
});
