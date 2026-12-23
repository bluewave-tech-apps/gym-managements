/**
 * Secure single-use Guest Pass token generator & validation helpers.
 * Mirrors the zero-PII CSPRNG + SHA-256 pattern of `codes.ts`.
 */

import { createHash, randomBytes } from "node:crypto";

const GUEST_PASS_PREFIX = "gpass_";

export function generateGuestPassToken(): {
  rawToken: string;
  tokenHash: string;
  passCodePrefix: string;
} {
  const entropy = randomBytes(24).toString("base64url");
  const rawToken = `${GUEST_PASS_PREFIX}${entropy}`;
  return {
    rawToken,
    tokenHash: hashGuestPassToken(rawToken),
    passCodePrefix: rawToken.slice(0, 10),
  };
}

export function hashGuestPassToken(rawToken: string): string {
  return createHash("sha256").update(rawToken.trim(), "utf8").digest("hex");
}

export function isLikelyGuestPassToken(value: string): boolean {
  const trimmed = value.trim();
  return trimmed.startsWith(GUEST_PASS_PREFIX) && trimmed.length >= 24 && trimmed.length <= 128;
}

export function evaluateGuestPassRedemption(params: {
  passStatus: string;
  validFrom: string;
  validUntilExclusive: string;
  branchToday: string;
  subscriptionStatus: string;
  branchAccessAllowed: boolean;
}): { allowed: boolean; code?: string; reason?: string } {
  if (params.passStatus === "used") {
    return { allowed: false, code: "guest_pass_already_used", reason: "This guest pass has already been used." };
  }
  if (params.passStatus === "revoked") {
    return { allowed: false, code: "guest_pass_revoked", reason: "This guest pass has been revoked." };
  }
  if (params.passStatus === "expired" || params.branchToday >= params.validUntilExclusive) {
    return { allowed: false, code: "guest_pass_expired", reason: "This guest pass has expired." };
  }
  if (params.branchToday < params.validFrom) {
    return {
      allowed: false,
      code: "guest_pass_not_yet_valid",
      reason: `This guest pass is not valid until ${params.validFrom}.`,
    };
  }
  if (params.subscriptionStatus !== "active") {
    return {
      allowed: false,
      code: "subscription_not_active",
      reason: `Host subscription is currently '${params.subscriptionStatus}'.`,
    };
  }
  if (!params.branchAccessAllowed) {
    return {
      allowed: false,
      code: "branch_not_allowed",
      reason: "Host subscription does not allow access at this branch.",
    };
  }
  return { allowed: true };
}
