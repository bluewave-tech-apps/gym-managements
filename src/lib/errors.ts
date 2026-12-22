/**
 * Shared application error taxonomy.
 *
 * Code in `src/lib` must stay importable from both client and server, so this
 * module deliberately contains no server-only imports. Unexpected failures are
 * collapsed to a generic message before anything reaches the browser.
 */
export const ErrorCodes = {
  VALIDATION: "VALIDATION_ERROR",
  NOT_FOUND: "NOT_FOUND",
  CONFLICT: "CONFLICT",
  RATE_LIMITED: "RATE_LIMITED",
  INTERNAL: "INTERNAL_ERROR",
} as const;

export type ErrorCode = (typeof ErrorCodes)[keyof typeof ErrorCodes];

/**
 * Domain error with a stable machine-readable code and a message that is
 * safe to show to end users. Stack traces and internal details must never
 * be attached to client-facing messages.
 */
export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  /** Field-level validation messages keyed by field name (safe to render). */
  readonly fieldErrors?: Record<string, string[]>;

  constructor(
    code: ErrorCode,
    message: string,
    options?: {
      status?: number;
      fieldErrors?: Record<string, string[]>;
      cause?: unknown;
    },
  ) {
    super(message, options?.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = "AppError";
    this.code = code;
    this.status = options?.status ?? defaultStatusFor(code);
    this.fieldErrors = options?.fieldErrors;
  }

  static validation(message: string, fieldErrors?: Record<string, string[]>): AppError {
    return new AppError(ErrorCodes.VALIDATION, message, { status: 422, fieldErrors });
  }

  static notFound(resource = "The requested resource"): AppError {
    return new AppError(ErrorCodes.NOT_FOUND, `${resource} was not found.`, { status: 404 });
  }

  static conflict(message = "The resource already exists."): AppError {
    return new AppError(ErrorCodes.CONFLICT, message, { status: 409 });
  }

  static rateLimited(message = "Too many requests. Please try again shortly."): AppError {
    return new AppError(ErrorCodes.RATE_LIMITED, message, { status: 429 });
  }

  static internal(message = "Something went wrong. Please try again."): AppError {
    return new AppError(ErrorCodes.INTERNAL, message, { status: 500 });
  }
}

function defaultStatusFor(code: ErrorCode): number {
  switch (code) {
    case ErrorCodes.VALIDATION:
      return 422;
    case ErrorCodes.NOT_FOUND:
      return 404;
    case ErrorCodes.CONFLICT:
      return 409;
    case ErrorCodes.RATE_LIMITED:
      return 429;
    case ErrorCodes.INTERNAL:
      return 500;
  }
}

/** Payload shape returned inside the standard API envelope on failure. */
export interface ClientErrorBody {
  code: ErrorCode;
  message: string;
  fieldErrors?: Record<string, string[]>;
}

/**
 * Convert any thrown value into a safe client-facing error body.
 * Unknown errors are collapsed to a generic internal error so internals
 * (messages, stacks, SQL) never leak to the browser.
 */
export function toClientError(error: unknown): ClientErrorBody {
  if (error instanceof AppError) {
    return {
      code: error.code,
      message: error.message,
      ...(error.fieldErrors ? { fieldErrors: error.fieldErrors } : {}),
    };
  }
  return { code: ErrorCodes.INTERNAL, message: AppError.internal().message };
}

/** Extract a user-presentable message from an unknown error. */
export function getErrorMessage(error: unknown, fallback = "Something went wrong."): string {
  if (error instanceof AppError) return error.message;
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}
