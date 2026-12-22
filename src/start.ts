import { createCsrfMiddleware, createStart } from "@tanstack/react-start";
import { securityHeadersMiddleware } from "@/server/middleware/security-headers";

/**
 * TanStack Start instance customization.
 * - OWASP security headers + correlation request id on every request.
 * - CSRF protection for server-function RPC endpoints (same-origin check).
 */
const csrfMiddleware = createCsrfMiddleware({
  filter: (ctx) => ctx.handlerType === "serverFn",
});

export const startInstance = createStart(() => ({
  requestMiddleware: [securityHeadersMiddleware, csrfMiddleware],
}));
