import { createCsrfMiddleware, createStart } from "@tanstack/react-start";
import { securityHeadersMiddleware } from "@/server/middleware/security-headers";

/**
 * TanStack Start instance customization.
 *
 * Global request middleware covers every request (SSR, server functions,
 * API routes):
 * - Security headers + request ids (see server/middleware/security-headers).
 * - CSRF protection for server-function RPC endpoints (same-origin check),
 *   as required by TanStack Start's server-function security model.
 */
const csrfMiddleware = createCsrfMiddleware({
  filter: (ctx) => ctx.handlerType === "serverFn",
});

export const startInstance = createStart(() => ({
  requestMiddleware: [securityHeadersMiddleware, csrfMiddleware],
}));
