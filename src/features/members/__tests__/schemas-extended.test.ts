import { describe, expect, it } from "vitest";
import {
  memberTagUpsertSchema,
  mergeMembersSchema,
  wizardRegisterMemberSchema,
} from "../schemas-extended";

describe("Extended member Zod schemas", () => {
  it("rejects future date of birth in wizard registration", () => {
    const result = wizardRegisterMemberSchema.safeParse({
      registrationBranchId: "00000000-0000-4000-8000-000000000001",
      firstName: "Ali",
      lastName: "Hassan",
      primaryPhone: "+201001234567",
      dateOfBirth: "2999-01-01",
    });
    expect(result.success).toBe(false);
  });

  it("accepts valid minimal wizard registration without subscription", () => {
    const result = wizardRegisterMemberSchema.safeParse({
      registrationBranchId: "00000000-0000-4000-8000-000000000001",
      firstName: "Ali",
      lastName: "Hassan",
      primaryPhone: "+201001234567",
      consents: {
        privacyAccepted: true,
        memberAgreementAccepted: true,
      },
    });
    expect(result.success).toBe(true);
  });

  it("validates merge requires explicit irreversible confirmation and reason", () => {
    expect(
      mergeMembersSchema.safeParse({
        sourceMemberId: "00000000-0000-4000-8000-000000000001",
        targetMemberId: "00000000-0000-4000-8000-000000000002",
        reason: "ok",
        confirmIrreversible: false,
      }).success,
    ).toBe(false);

    expect(
      mergeMembersSchema.safeParse({
        sourceMemberId: "00000000-0000-4000-8000-000000000001",
        targetMemberId: "00000000-0000-4000-8000-000000000002",
        reason: "Verified same national ID",
        confirmIrreversible: true,
      }).success,
    ).toBe(true);
  });

  it("validates tag code & hex color", () => {
    expect(
      memberTagUpsertSchema.safeParse({
        code: "INVALID CODE",
        nameEn: "Bad",
        nameAr: "سيء",
        color: "blue",
      }).success,
    ).toBe(false);
    expect(
      memberTagUpsertSchema.safeParse({
        code: "vip_gold",
        nameEn: "VIP Gold",
        nameAr: "عضو ذهبي",
        color: "#d97706",
      }).success,
    ).toBe(true);
  });
});
