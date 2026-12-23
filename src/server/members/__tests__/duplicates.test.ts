import { describe, expect, it } from "vitest";
import { evaluateDuplicates, type DuplicateCandidate } from "../duplicates";

const baseCandidates: DuplicateCandidate[] = [
  {
    id: "m1",
    memberNumber: "MEM-000001",
    firstName: "Ahmed",
    lastName: "Ali",
    primaryPhone: "+201001234567",
    email: "ahmed@example.com",
    nationalId: "29001011234567",
    dateOfBirth: "1990-01-01",
    status: "active",
  },
];

describe("Duplicate member detection", () => {
  it("detects exact blocking match on national ID", () => {
    const res = evaluateDuplicates(
      { firstName: "Other", lastName: "Name", nationalId: "2900101-1234567" },
      baseCandidates,
      {
        duplicateDetectionEnabled: true,
        allowSharedPhones: true,
        duplicatePhonePolicy: "block",
        duplicateNationalIdPolicy: "block",
      },
    );
    expect(res.outcome).toBe("exact");
    expect(res.hasBlockingMatch).toBe(true);
    expect(res.matches[0]?.matchedFields).toContain("national_id");
  });

  it("treats shared phone as possible warning (not blocking) when allowSharedPhones is true", () => {
    const res = evaluateDuplicates(
      { firstName: "Mona", lastName: "Ali", primaryPhone: "+20 100 123 4567" },
      baseCandidates,
      {
        duplicateDetectionEnabled: true,
        allowSharedPhones: true,
        duplicatePhonePolicy: "block",
        duplicateNationalIdPolicy: "block",
      },
    );
    expect(res.outcome).toBe("possible");
    expect(res.hasBlockingMatch).toBe(false);
    expect(res.matches[0]?.matchedFields).toContain("primary_phone");
  });

  it("blocks duplicate phone when allowSharedPhones is false and policy is block", () => {
    const res = evaluateDuplicates(
      { firstName: "Mona", lastName: "Ali", primaryPhone: "+201001234567" },
      baseCandidates,
      {
        duplicateDetectionEnabled: true,
        allowSharedPhones: false,
        duplicatePhonePolicy: "block",
        duplicateNationalIdPolicy: "block",
      },
    );
    expect(res.outcome).toBe("exact");
    expect(res.hasBlockingMatch).toBe(true);
  });

  it("never treats matching name alone as a duplicate", () => {
    const res = evaluateDuplicates(
      { firstName: "Ahmed", lastName: "Ali" },
      baseCandidates,
      {
        duplicateDetectionEnabled: true,
        allowSharedPhones: true,
        duplicatePhonePolicy: "warn",
        duplicateNationalIdPolicy: "block",
      },
    );
    expect(res.outcome).toBe("none");
    expect(res.matches).toHaveLength(0);
  });

  it("detects possible match on matching name + date of birth", () => {
    const res = evaluateDuplicates(
      { firstName: "ahmed", lastName: "ali", dateOfBirth: "1990-01-01" },
      baseCandidates,
      {
        duplicateDetectionEnabled: true,
        allowSharedPhones: true,
        duplicatePhonePolicy: "warn",
        duplicateNationalIdPolicy: "block",
      },
    );
    expect(res.outcome).toBe("possible");
    expect(res.hasBlockingMatch).toBe(false);
    expect(res.matches[0]?.matchedFields).toEqual(["name_dob"]);
  });

  it("excludes self and archived members", () => {
    const res = evaluateDuplicates(
      { excludeMemberId: "m1", firstName: "Ahmed", lastName: "Ali", nationalId: "29001011234567" },
      baseCandidates,
      {
        duplicateDetectionEnabled: true,
        allowSharedPhones: false,
        duplicatePhonePolicy: "block",
        duplicateNationalIdPolicy: "block",
      },
    );
    expect(res.outcome).toBe("none");
  });
});
