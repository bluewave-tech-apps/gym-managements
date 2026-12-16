import { createMiddleware } from "@tanstack/react-start";
import { setResponseHeader, type ResponseHeaderName } from "@tanstack/react-start/server";
import { getSecurityHeaders } from "@/server/lib/security";
import { createLogger } from "@/server/lib/logger";

const logger = createLogger("http");

/**
 * Global request middleware: runs for every request (SSR, server
 * functions, API routes) before rendering/handling.
 *
 * - Applies the OWASP security header set (CSP, nosniff, framing,
 *   referrer, permissions, HSTS in production).
 * - Stamps an `x-request-id` used to correlate server logs.
 *
 * Registered centrally in `src/start.ts`.
 */
export const securityHeadersMiddleware = createMiddleware().server(async ({ next }) => {
  const isProduction = process.env.NODE_ENV === "production";
  const headers = getSecurityHeaders({ isProduction, isDevelopment: !isProduction });
  for (const [name, value] of Object.entries(headers)) {
    setResponseHeader(name as ResponseHeaderName, value);
  }
  setResponseHeader("x-request-id", crypto.randomUUID());
  logger.debug("request handled", { nodeEnv: process.env.NODE_ENV ?? "development" });
  return next();
});
