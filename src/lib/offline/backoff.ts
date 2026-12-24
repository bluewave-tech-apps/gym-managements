export interface BackoffOptions {
  baseMs?: number;
  maxMs?: number;
}

/**
 * Exponential backoff with full jitter to avoid thundering-herd retries
 * when gym Wi-Fi reconnects across multiple reception tablets simultaneously.
 */
export function computeRetryDelayMs(
  retryCount: number,
  options: BackoffOptions = {},
  rng: () => number = Math.random,
): number {
  const base = options.baseMs ?? 2_000;
  const max = options.maxMs ?? 120_000;
  const exp = Math.min(max, base * Math.pow(2, Math.max(0, retryCount)));
  return Math.round(exp * (0.5 + rng() * 0.5));
}

export type ErrorClassification =
  | "TRANSIENT_NETWORK"
  | "SESSION_EXPIRED"
  | "CONFLICT"
  | "REQUIRES_REVIEW"
  | "PERMANENT_AUTHZ"
  | "PERMANENT_VALIDATION"
  | "SERVER_TRANSIENT";

export function classifySyncError(params: {
  status?: number;
  code?: string | null;
  message?: string | null;
  isNetworkError?: boolean;
}): {
  classification: ErrorClassification;
  retryable: boolean;
} {
  const { status, code, isNetworkError } = params;
  const normalizedCode = (code ?? "").toUpperCase();

  if (
    isNetworkError ||
    status === 0 ||
    normalizedCode === "NETWORK_ERROR" ||
    normalizedCode === "ABORT_ERR" ||
    normalizedCode === "TIMEOUT"
  ) {
    return { classification: "TRANSIENT_NETWORK", retryable: true };
  }

  if (status === 401 || normalizedCode === "UNAUTHORIZED" || normalizedCode === "SESSION_EXPIRED") {
    return { classification: "SESSION_EXPIRED", retryable: false };
  }

  if (status === 403 || normalizedCode === "FORBIDDEN" || normalizedCode === "PERMISSION_DENIED") {
    return { classification: "PERMANENT_AUTHZ", retryable: false };
  }

  if (normalizedCode === "REQUIRES_REVIEW") {
    return { classification: "REQUIRES_REVIEW", retryable: false };
  }

  if (status === 409 || normalizedCode === "CONFLICT" || normalizedCode === "DUPLICATE_MEMBER") {
    return { classification: "CONFLICT", retryable: false };
  }

  if (
    status === 400 ||
    status === 404 ||
    status === 422 ||
    normalizedCode === "VALIDATION_ERROR" ||
    normalizedCode === "SERVER_AUTHORITATIVE"
  ) {
    return { classification: "PERMANENT_VALIDATION", retryable: false };
  }

  if (status === 408 || status === 429 || (typeof status === "number" && status >= 500)) {
    return { classification: "SERVER_TRANSIENT", retryable: true };
  }

  return { classification: "SERVER_TRANSIENT", retryable: true };
}
