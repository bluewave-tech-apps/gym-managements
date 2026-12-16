/**
 * HTTP security defaults (OWASP-oriented).
 *
 * Applied to every request by the global request middleware in
 * `src/server/middleware/security-headers.ts`.
 *
 * CSP note: TanStack Start injects inline hydration scripts, so
 * `script-src 'unsafe-inline'` is required until nonce-based CSP can be
 * wired through a custom server entry (documented follow-up). `unsafe-eval`
 * is enabled ONLY in development (Vite HMR), never in production.
 */
export function getSecurityHeaders(options: {
  isProduction: boolean;
  isDevelopment: boolean;
}): Record<string, string> {
  const scriptSrc = options.isDevelopment
    ? "script-src 'self' 'unsafe-inline' 'unsafe-eval'"
    : "script-src 'self' 'unsafe-inline'";
  const connectSrc = options.isDevelopment ? "connect-src 'self' ws: wss:" : "connect-src 'self'";

  const headers: Record<string, string> = {
    "Content-Security-Policy": [
      "default-src 'self'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
      "object-src 'none'",
      scriptSrc,
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob:",
      "font-src 'self' data:",
      connectSrc,
    ].join("; "),
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Cross-Origin-Opener-Policy": "same-origin",
    // Camera/microphone/geolocation denied by default. Attendance flows
    // that later need camera access must opt a specific route in explicitly.
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  };

  if (options.isProduction) {
    headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains";
  }

  return headers;
}

/** Name of the session cookie (single source of truth). */
export const SESSION_COOKIE_NAME = "gym_session";

/** Secure defaults for the session cookie. */
export function getSessionCookieOptions(isProduction: boolean): {
  httpOnly: true;
  secure: boolean;
  sameSite: "lax";
  path: "/";
  maxAge: number;
} {
  return {
    httpOnly: true,
    secure: isProduction,
    sameSite: "lax",
    path: "/",
    // 7 days; the auth phase will align this with token expiry/refresh.
    maxAge: 60 * 60 * 24 * 7,
  };
}
