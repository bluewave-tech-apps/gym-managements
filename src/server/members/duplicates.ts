import { normalizeNationalId, normalizePhone } from "@/server/memberships/codes";

export type DuplicateMatchKind = "exact" | "possible";
export type DuplicateField = "national_id" | "primary_phone" | "email" | "name_dob";

export interface DuplicateCandidate {
  id: string;
  memberNumber: string;
  firstName: string;
  lastName: string;
  primaryPhone: string | null;
  email: string | null;
  nationalId: string | null;
  dateOfBirth: string | null;
  status: string;
}

export interface DuplicateMatchResult {
  memberId: string;
  memberNumber: string;
  fullName: string;
  status: string;
  matchKind: DuplicateMatchKind;
  matchedFields: DuplicateField[];
  message: string;
}

export interface DuplicateDetectionPolicy {
  duplicateDetectionEnabled: boolean;
  allowSharedPhones: boolean;
  duplicatePhonePolicy: "allow" | "warn" | "block";
  duplicateNationalIdPolicy: "allow" | "warn" | "block";
}

export interface DuplicateInput {
  excludeMemberId?: string;
  firstName: string;
  lastName: string;
  dateOfBirth?: string | null;
  primaryPhone?: string | null;
  email?: string | null;
  nationalId?: string | null;
}

export interface DuplicateEvaluation {
  outcome: "none" | "possible" | "exact";
  hasBlockingMatch: boolean;
  matches: DuplicateMatchResult[];
}

export function evaluateDuplicates(
  input: DuplicateInput,
  candidates: DuplicateCandidate[],
  policy: DuplicateDetectionPolicy,
): DuplicateEvaluation {
  if (!policy.duplicateDetectionEnabled) {
    return { outcome: "none", hasBlockingMatch: false, matches: [] };
  }

  const normPhone = normalizePhone(input.primaryPhone);
  const normNatId = normalizeNationalId(input.nationalId);
  const normEmail = input.email?.trim().toLowerCase() || null;
  const normFirst = input.firstName.trim().toLowerCase();
  const normLast = input.lastName.trim().toLowerCase();
  const dob = input.dateOfBirth?.trim() || null;

  const matches: DuplicateMatchResult[] = [];
  let hasExact = false;
  let hasBlocking = false;

  for (const c of candidates) {
    if (input.excludeMemberId && c.id === input.excludeMemberId) continue;
    if (c.status === "archived") continue;

    const matchedFields: DuplicateField[] = [];
    let isExact = false;
    let isBlocking = false;

    const cNatId = normalizeNationalId(c.nationalId);
    if (normNatId && cNatId && normNatId === cNatId) {
      if (policy.duplicateNationalIdPolicy !== "allow") {
        matchedFields.push("national_id");
        if (policy.duplicateNationalIdPolicy === "block") {
          isExact = true;
          isBlocking = true;
        } else {
          isExact = true;
        }
      }
    }

    const cPhone = normalizePhone(c.primaryPhone);
    if (normPhone && cPhone && normPhone === cPhone) {
      if (policy.duplicatePhonePolicy !== "allow") {
        matchedFields.push("primary_phone");
        if (!policy.allowSharedPhones && policy.duplicatePhonePolicy === "block") {
          isExact = true;
          isBlocking = true;
        }
      }
    }

    const cEmail = c.email?.trim().toLowerCase() || null;
    if (normEmail && cEmail && normEmail === cEmail) {
      matchedFields.push("email");
    }

    // Name alone is NEVER treated as a match; requires matching date of birth.
    if (
      dob &&
      c.dateOfBirth &&
      dob === c.dateOfBirth &&
      normFirst &&
      normLast &&
      normFirst === c.firstName.trim().toLowerCase() &&
      normLast === c.lastName.trim().toLowerCase()
    ) {
      matchedFields.push("name_dob");
    }

    if (matchedFields.length > 0) {
      if (isExact) hasExact = true;
      if (isBlocking) hasBlocking = true;
      matches.push({
        memberId: c.id,
        memberNumber: c.memberNumber,
        fullName: `${c.firstName} ${c.lastName}`.trim(),
        status: c.status,
        matchKind: isExact ? "exact" : "possible",
        matchedFields,
        message: isExact
          ? `Exact match on ${matchedFields.join(", ")} with ${c.memberNumber}`
          : `Possible match on ${matchedFields.join(", ")} with ${c.memberNumber}`,
      });
    }
  }

  return {
    outcome: hasExact ? "exact" : matches.length > 0 ? "possible" : "none",
    hasBlockingMatch: hasBlocking,
    matches: matches.sort((a, b) =>
      a.matchKind === b.matchKind ? 0 : a.matchKind === "exact" ? -1 : 1,
    ),
  };
}
