/**
 * Shared application error taxonomy.
 *
 * Code in `src/lib` must stay importable from both client and server, so this
 * module deliberately contains no server-only imports. Unexpected failures are
 * collapsed to a generic message before anything reaches the browser.
 */
export const ErrorCodes = {
  VALIDATION: "VALIDATION_ERROR",
  UNAUTHORIZED: "UNAUTHORIZED",
  SESSION_EXPIRED: "SESSION_EXPIRED",
  FORBIDDEN: "FORBIDDEN",
  ACCOUNT_SUSPENDED: "ACCOUNT_SUSPENDED",
  ORG_SUSPENDED: "ORG_SUSPENDED",
  EMAIL_MISMATCH: "EMAIL_MISMATCH",
  MFA_REQUIRED: "MFA_REQUIRED",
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
  /** Optional Retry-After value in seconds for HTTP 429 responses. */
  readonly retryAfterSec?: number;

  constructor(
    code: ErrorCode,
    message: string,
    options?: {
      status?: number;
      fieldErrors?: Record<string, string[]>;
      retryAfterSec?: number;
      cause?: unknown;
    },
  ) {
    super(message, options?.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = "AppError";
    this.code = code;
    this.status = options?.status ?? defaultStatusFor(code);
    this.fieldErrors = options?.fieldErrors;
    this.retryAfterSec = options?.retryAfterSec;
  }

  static validation(message: string, fieldErrors?: Record<string, string[]>): AppError {
    return new AppError(ErrorCodes.VALIDATION, message, { status: 422, fieldErrors });
  }

  static unauthorized(message = "Authentication is required."): AppError {
    return new AppError(ErrorCodes.UNAUTHORIZED, message, { status: 401 });
  }

  static sessionExpired(message = "Your session has expired. Please sign in again."): AppError {
    return new AppError(ErrorCodes.SESSION_EXPIRED, message, { status: 401 });
  }

  static forbidden(message = "You do not have permission to perform this action."): AppError {
    return new AppError(ErrorCodes.FORBIDDEN, message, { status: 403 });
  }

  static accountSuspended(
    message = "Your account has been suspended. Please contact your administrator.",
  ): AppError {
    return new AppError(ErrorCodes.ACCOUNT_SUSPENDED, message, { status: 403 });
  }

  static orgSuspended(
    message = "This organization is currently suspended and cannot perform this action.",
  ): AppError {
    return new AppError(ErrorCodes.ORG_SUSPENDED, message, { status: 403 });
  }

  static emailMismatch(
    message = "The verified email address does not match this invitation.",
  ): AppError {
    return new AppError(ErrorCodes.EMAIL_MISMATCH, message, { status: 403 });
  }

  static mfaRequired(message = "Multi-factor authentication is required to continue."): AppError {
    return new AppError(ErrorCodes.MFA_REQUIRED, message, { status: 403 });
  }

  static notFound(resource = "The requested resource"): AppError {
    return new AppError(ErrorCodes.NOT_FOUND, `${resource} was not found.`, { status: 404 });
  }

  static conflict(message = "The resource already exists."): AppError {
    return new AppError(ErrorCodes.CONFLICT, message, { status: 409 });
  }

  static rateLimited(
    message = "Too many requests. Please try again shortly.",
    retryAfterSec?: number,
  ): AppError {
    return new AppError(ErrorCodes.RATE_LIMITED, message, { status: 429, retryAfterSec });
  }

  static internal(message = "Something went wrong. Please try again."): AppError {
    return new AppError(ErrorCodes.INTERNAL, message, { status: 500 });
  }
}

function defaultStatusFor(code: ErrorCode): number {
  switch (code) {
    case ErrorCodes.VALIDATION:
      return 422;
    case ErrorCodes.UNAUTHORIZED:
    case ErrorCodes.SESSION_EXPIRED:
      return 401;
    case ErrorCodes.FORBIDDEN:
    case ErrorCodes.ACCOUNT_SUSPENDED:
    case ErrorCodes.ORG_SUSPENDED:
    case ErrorCodes.EMAIL_MISMATCH:
    case ErrorCodes.MFA_REQUIRED:
      return 403;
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
