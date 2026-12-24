import { randomUUID } from "node:crypto";
import { createMiddleware } from "@tanstack/react-start";
import { setResponseHeader, getRequestHeader } from "@tanstack/react-start/server";
import { buildSecurityHeaders, verifySameOriginRequest } from "@/server/lib/security";
import { runWithLogContext } from "@/server/lib/log-context";
import { createLogger } from "@/server/lib/logger";
import { evaluateSecuritySignal } from "@/server/security/alert-evaluator";

const logger = createLogger("http-middleware");
const STATIC_ASSET_PREFIXES = ["/assets/", "/icons/", "/manifest.webmanifest", "/offline.html", "/sw.js"];

function isStaticAssetPath(pathname: string): boolean {
  return STATIC_ASSET_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

/**
 * Global request middleware: assigns `x-request-id` + correlation context,
 * runs inside AsyncLocalStorage for structured logs, and emits OWASP security
 * headers (including CSP, CORP, and `Cache-Control: private, no-store` on SSR).
 */
export const securityHeadersMiddleware = createMiddleware().server(async ({ next, request }) => {
  const incomingId = getRequestHeader("x-request-id");
  const requestId =
    incomingId && /^[A-Za-z0-9._-]{8,64}$/.test(incomingId) ? incomingId : randomUUID();
  const incomingCorr = getRequestHeader("x-correlation-id");
  const correlationId =
    incomingCorr && /^[A-Za-z0-9._-]{8,64}$/.test(incomingCorr) ? incomingCorr : requestId;
  const isProd = process.env.NODE_ENV === "production";
  const supabaseUrl = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL ?? null;

  let pathname = "/";
  try {
    pathname = new URL(request.url).pathname;
  } catch {
    pathname = "/";
  }

  const headers = buildSecurityHeaders(isProd, requestId, {
    supabaseUrl,
    isStaticAsset: isStaticAssetPath(pathname),
  });
  for (const [key, value] of Object.entries(headers)) {
    setResponseHeader(key, value);
  }

  return runWithLogContext({ requestId, correlationId }, () => next({ context: { requestId } }));
});

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/**
 * CSRF protection for cookie-authenticated state-changing `/api/*` REST routes.
 * Headless scanner device requests authenticated solely by `x-device-api-key`
 * (without auth cookies) are exempt.
 */
export const apiCsrfMiddleware = createMiddleware().server(async ({ next, request }) => {
  let pathname = "";
  try {
    pathname = new URL(request.url).pathname;
  } catch {
    return next();
  }

  if (!pathname.startsWith("/api/") || !MUTATING_METHODS.has(request.method.toUpperCase())) {
    return next();
  }

  const hasDeviceKey = Boolean(request.headers.get("x-device-api-key")?.trim());
  const cookieHeader = request.headers.get("cookie") ?? "";
  const hasAuthCookie = cookieHeader.includes("gym_sb_access_token=");

  if (hasDeviceKey && !hasAuthCookie) {
    return next();
  }

  if (hasAuthCookie && !verifySameOriginRequest(request)) {
    logger.warn("Blocked cross-origin API request (CSRF)", {
      method: request.method,
      path: pathname,
      origin: request.headers.get("origin"),
    });
    evaluateSecuritySignal({
      eventType: "csrf_violation",
      severity: "high",
      metadata: { method: request.method, path: pathname },
    });
    return new Response(
      JSON.stringify({
        success: false,
        error: { code: "FORBIDDEN", message: "Cross-origin request rejected." },
      }),
      {
        status: 403,
        headers: {
          "content-type": "application/json; charset=utf-8",
          "cache-control": "no-store",
        },
      },
    );
  }

  return next();
});
