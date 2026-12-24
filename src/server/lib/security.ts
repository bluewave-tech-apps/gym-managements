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

export interface SecurityHeaderOptions {
  supabaseUrl?: string | null;
  cspNonce?: string | null;
  isStaticAsset?: boolean;
}

/** Build a Content-Security-Policy header compatible with TanStack Start & Supabase. */
export function buildContentSecurityPolicy(
  isProd: boolean,
  options?: { supabaseUrl?: string | null; cspNonce?: string | null },
): string {
  const connectSources = ["'self'"];
  const imgSources = ["'self'", "data:", "blob:"];
  const mediaSources = ["'self'", "blob:"];

  const supaRaw = options?.supabaseUrl?.trim();
  if (supaRaw) {
    try {
      const parsed = new URL(supaRaw);
      connectSources.push(parsed.origin);
      const wsProtocol = parsed.protocol === "https:" ? "wss:" : "ws:";
      connectSources.push(`${wsProtocol}//${parsed.host}`);
      imgSources.push(parsed.origin);
      mediaSources.push(parsed.origin);
    } catch {
      // Ignore invalid URL — fall back to self-only
    }
  }

  const scriptSrc = options?.cspNonce
    ? `'self' 'nonce-${options.cspNonce}'${isProd ? "" : " 'unsafe-eval'"}`
    : `'self' 'unsafe-inline'${isProd ? "" : " 'unsafe-eval'"}`;

  const directives = [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
    `script-src ${scriptSrc}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src ${imgSources.join(" ")}`,
    `media-src ${mediaSources.join(" ")}`,
    "font-src 'self' data:",
    `connect-src ${connectSources.join(" ")}`,
    "worker-src 'self'",
    "manifest-src 'self'",
  ];

  if (isProd) {
    directives.push("upgrade-insecure-requests");
  }

  return directives.join("; ");
}

/** Standard OWASP security headers applied on every response. */
export function buildSecurityHeaders(
  isProd: boolean,
  requestId: string,
  options?: SecurityHeaderOptions,
): Record<string, string> {
  const headers: Record<string, string> = {
    "x-request-id": requestId,
    "x-content-type-options": "nosniff",
    "x-frame-options": "DENY",
    "referrer-policy": "strict-origin-when-cross-origin",
    "permissions-policy": "camera=(self), microphone=(), geolocation=(), payment=()",
    "cross-origin-opener-policy": "same-origin",
    "cross-origin-resource-policy": "same-origin",
    "content-security-policy": buildContentSecurityPolicy(isProd, options),
  };
  if (isProd) {
    headers["strict-transport-security"] = "max-age=31536000; includeSubDomains";
  }
  if (!options?.isStaticAsset) {
    headers["cache-control"] = "private, no-store";
  }
  return headers;
}

/** Return the configured trusted SITE_URL (never trust raw Host/X-Forwarded-Proto in production). */
export function getTrustedSiteOrigin(isProd = process.env.NODE_ENV === "production"): string {
  const configured = process.env.SITE_URL?.trim();
  if (configured) {
    const parsed = new URL(configured);
    if (isProd && parsed.protocol !== "https:") {
      throw new Error("SITE_URL must use HTTPS in production.");
    }
    return parsed.origin;
  }
  if (isProd) {
    throw new Error("SITE_URL must be configured in production.");
  }
  return "http://localhost:3205";
}

/** Parse configured comma-separated ALLOWED_ORIGINS into normalized origins. */
export function getAllowedOrigins(): Set<string> {
  const origins = new Set<string>();
  const siteUrl = process.env.SITE_URL?.trim();
  if (siteUrl) {
    try {
      origins.add(new URL(siteUrl).origin);
    } catch {
      // ignore invalid
    }
  }
  const raw = process.env.ALLOWED_ORIGINS?.trim();
  if (raw) {
    for (const part of raw.split(",")) {
      const trimmed = part.trim();
      if (!trimmed) continue;
      try {
        origins.add(new URL(trimmed).origin);
      } catch {
        // ignore invalid
      }
    }
  }
  return origins;
}

/**
 * Verify that a state-changing cookie-authenticated REST request originates
 * from the same origin (or an explicitly allowlisted origin).
 */
export function verifySameOriginRequest(
  request: Request,
  allowedOrigins: Set<string> = getAllowedOrigins(),
): boolean {
  const secFetchSite = request.headers.get("sec-fetch-site")?.toLowerCase();
  if (secFetchSite && secFetchSite !== "same-origin" && secFetchSite !== "none") {
    return false;
  }

  let expectedOrigin: string | null = null;
  try {
    expectedOrigin = new URL(request.url).origin;
  } catch {
    expectedOrigin = null;
  }

  const originHeader = request.headers.get("origin");
  if (originHeader) {
    if (originHeader === "null") return false;
    try {
      const normalized = new URL(originHeader).origin;
      return (expectedOrigin !== null && normalized === expectedOrigin) || allowedOrigins.has(normalized);
    } catch {
      return false;
    }
  }

  const refererHeader = request.headers.get("referer");
  if (refererHeader) {
    try {
      const normalized = new URL(refererHeader).origin;
      return (expectedOrigin !== null && normalized === expectedOrigin) || allowedOrigins.has(normalized);
    } catch {
      return false;
    }
  }

  // Reject cross-origin/unknown browser requests only when no Origin/Referer is present
  // and Sec-Fetch-Site wasn't same-origin; allow non-browser/same-origin CLI tests if no cookie mismatch.
  return secFetchSite === "same-origin" || secFetchSite === "none" || !secFetchSite;
}
