import { AppError } from "@/lib/errors";
import { createLogger, serializeError } from "@/server/lib/logger";

const logger = createLogger("server.errors");

/**
 * Central server error boundary.
 *
 * - `AppError`s (expected domain failures) are logged at warn level and
 *   returned unchanged — their messages are already user-safe.
 * - Everything else is logged with its stack SERVER-SIDE ONLY and collapsed
 *   to a generic internal error, so internals (SQL, file paths, stacks)
 *   never leak into responses.
 */
export function handleServerError(
  error: unknown,
  context: { scope: string; operation: string },
): AppError {
  if (error instanceof AppError) {
    logger.warn("handled application error", {
      operation: context.operation,
      code: error.code,
      status: error.status,
    });
    return error;
  }
  logger.error("unhandled server error", {
    scope: context.scope,
    operation: context.operation,
    ...serializeError(error),
  });
  return AppError.internal();
}
