import { describe, expect, it } from "vitest";
import {
  membershipSettingsSchema,
  memberStatusSchema,
  registerMemberSchema,
} from "./schemas";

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
});
