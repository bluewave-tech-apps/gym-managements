import { createCsrfMiddleware, createStart } from "@tanstack/react-start";

/**
 * TanStack Start instance customization.
 *
 * CSRF protection for server-function RPC endpoints (same-origin check),
 * as required by TanStack Start's server-function security model.
 */
const csrfMiddleware = createCsrfMiddleware({
  filter: (ctx) => ctx.handlerType === "serverFn",
});

export const startInstance = createStart(() => ({
  requestMiddleware: [csrfMiddleware],
}));
