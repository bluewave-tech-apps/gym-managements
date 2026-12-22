import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

/** Generate a cryptographically random invitation token (256-bit entropy). */
export function generateInvitationToken(): string {
  return randomBytes(32).toString("base64url");
}

/** Deterministic SHA-256 hex digest stored in `user_invitations.token_hash`. */
export function hashInvitationToken(rawToken: string): string {
  return createHash("sha256").update(rawToken, "utf8").digest("hex");
}

/** Constant-time equality compare for hex digests. */
export function safeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  return timingSafeEqual(bufA, bufB);
}

/** Canonical SHA-256 snapshot hash for stale-approval detection. */
export function hashCanonicalJson(value: unknown): string {
  const canonical = JSON.stringify(sortKeysDeep(value));
  return createHash("sha256").update(canonical, "utf8").digest("hex");
}

function sortKeysDeep(value: unknown): unknown {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(sortKeysDeep);
  const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(value as Record<string, unknown>).sort()) {
    sorted[key] = sortKeysDeep((value as Record<string, unknown>)[key]);
  }
  return sorted;
}

/** Prevent open redirects: allow only relative same-origin paths. */
export function sanitizeReturnTo(raw: string | undefined | null, fallback = "/"): string {
  if (!raw || typeof raw !== "string") return fallback;
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.includes("\\")) {
    return fallback;
  }
  try {
    const parsed = new URL(trimmed, "http://localhost");
    if (parsed.origin !== "http://localhost") return fallback;
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return fallback;
  }
}

export interface PasswordPolicy {
  minLength: number;
  requireComplexity: boolean;
}

export function validatePasswordStrength(
  password: string,
  policy: PasswordPolicy = { minLength: 10, requireComplexity: true },
): string[] {
  const issues: string[] = [];
  if (password.length < policy.minLength) {
    issues.push(`Password must be at least ${policy.minLength} characters long.`);
  }
  if (policy.requireComplexity) {
    if (!/[a-z]/.test(password)) issues.push("Include at least one lowercase letter.");
    if (!/[A-Z]/.test(password)) issues.push("Include at least one uppercase letter.");
    if (!/\d/.test(password)) issues.push("Include at least one number.");
    if (!/[^A-Za-z0-9]/.test(password)) issues.push("Include at least one special character.");
  }
  return issues;
}

export function getSecureCookieOptions(isProd: boolean, maxAgeSeconds: number) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: isProd,
    path: "/",
    maxAge: maxAgeSeconds,
  };
}

/** Standard OWASP security headers applied on every response. */
export function buildSecurityHeaders(isProd: boolean, requestId: string): Record<string, string> {
  const headers: Record<string, string> = {
    "x-request-id": requestId,
    "x-content-type-options": "nosniff",
    "x-frame-options": "DENY",
    "referrer-policy": "strict-origin-when-cross-origin",
    "permissions-policy": "camera=(self), microphone=(), geolocation=(), payment=()",
    "cross-origin-opener-policy": "same-origin",
  };
  if (isProd) {
    headers["strict-transport-security"] = "max-age=31536000; includeSubDomains";
  }
  return headers;
}
