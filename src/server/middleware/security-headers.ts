import { randomUUID } from "node:crypto";
import { createMiddleware } from "@tanstack/react-start";
import { setResponseHeader, getRequestHeader } from "@tanstack/react-start/server";
import { buildSecurityHeaders } from "@/server/lib/security";

/**
 * Global request middleware: assigns `x-request-id` and emits OWASP security
 * headers on every SSR and server-function response.
 */
export const securityHeadersMiddleware = createMiddleware().server(async ({ next }) => {
  const incomingId = getRequestHeader("x-request-id");
  const requestId =
    incomingId && /^[A-Za-z0-9._-]{8,64}$/.test(incomingId) ? incomingId : randomUUID();
  const isProd = process.env.NODE_ENV === "production";

  const headers = buildSecurityHeaders(isProd, requestId);
  for (const [key, value] of Object.entries(headers)) {
    setResponseHeader(key, value);
  }

  return next({ context: { requestId } });
});
