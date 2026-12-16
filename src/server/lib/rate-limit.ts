import { AppError } from "@/lib/errors";
import { createLogger } from "@/server/lib/logger";

const logger = createLogger("server.rate-limit");

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  /** Epoch ms at which the bucket will be fully refilled. */
  resetAt: number;
}

export interface RateLimiter {
  consume(key: string): RateLimitResult;
}

/**
 * In-memory token-bucket limiter (single-instance readiness).
 *
 * Correct for local development and single-node deployments. For
 * multi-instance production, swap this implementation for a shared store
 * (e.g. Redis) behind the same `RateLimiter` interface — call sites use
 * `assertWithinLimit` and do not change.
 */
export function createInMemoryRateLimiter(options: {
  capacity: number;
  refillPerSecond: number;
}): RateLimiter {
  const { capacity, refillPerSecond } = options;
  const buckets = new Map<string, { tokens: number; updatedAt: number }>();

  return {
    consume(key: string): RateLimitResult {
      const now = Date.now();
      const existing = buckets.get(key);
      const refilled = existing
        ? Math.min(
            capacity,
            existing.tokens + ((now - existing.updatedAt) / 1000) * refillPerSecond,
          )
        : capacity;

      if (refilled < 1) {
        buckets.set(key, { tokens: refilled, updatedAt: now });
        return {
          allowed: false,
          remaining: 0,
          resetAt: now + Math.ceil(((1 - refilled) / refillPerSecond) * 1000),
        };
      }

      buckets.set(key, { tokens: refilled - 1, updatedAt: now });
      return {
        allowed: true,
        remaining: Math.floor(refilled - 1),
        resetAt: now + Math.ceil(((capacity - (refilled - 1)) / refillPerSecond) * 1000),
      };
    },
  };
}

/**
 * Throw a safe 429 `AppError` when the limit for `key` is exceeded.
 * Use per-route/per-user keys (e.g. `login:ip`, `mutations:userId`).
 */
export function assertWithinLimit(limiter: RateLimiter, key: string): void {
  const result = limiter.consume(key);
  if (!result.allowed) {
    logger.warn("rate limit exceeded", { key, resetAt: result.resetAt });
    throw AppError.rateLimited();
  }
}
