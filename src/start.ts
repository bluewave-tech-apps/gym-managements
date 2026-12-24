import { createCsrfMiddleware, createStart } from "@tanstack/react-start";
import { apiCsrfMiddleware, securityHeadersMiddleware } from "@/server/middleware/security-headers";

/**
 * TanStack Start instance customization.
 * - OWASP security headers (incl. CSP, CORP, Cache-Control) + correlation request id.
 * - CSRF protection for server-function RPC endpoints AND cookie-auth `/api/*` REST routes.
 */
const csrfMiddleware = createCsrfMiddleware({
  filter: (ctx) => ctx.handlerType === "serverFn",
});

export const startInstance = createStart(() => ({
  requestMiddleware: [securityHeadersMiddleware, csrfMiddleware, apiCsrfMiddleware],
}));
