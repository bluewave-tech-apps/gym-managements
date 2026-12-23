import { AppError } from "@/lib/errors";

interface Bucket {
  tokens: number;
  lastRefill: number;
}

const buckets = new Map<string, Bucket>();

export interface RateLimitRule {
  capacity: number;
  windowMs: number;
}

/**
 * In-memory token-bucket rate limiter (single-instance baseline).
 * Swap implementation with Redis/Upstash in multi-instance production deploys.
 */
export function checkRateLimit(key: string, rule: RateLimitRule): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const existing = buckets.get(key);
  const refillRatePerMs = rule.capacity / rule.windowMs;

  if (!existing) {
    buckets.set(key, { tokens: rule.capacity - 1, lastRefill: now });
    return { allowed: true, retryAfterSec: 0 };
  }

  const elapsed = Math.max(0, now - existing.lastRefill);
  const refilled = Math.min(rule.capacity, existing.tokens + elapsed * refillRatePerMs);

  if (refilled < 1) {
    const waitMs = Math.ceil((1 - refilled) / refillRatePerMs);
    existing.tokens = refilled;
    existing.lastRefill = now;
    return { allowed: false, retryAfterSec: Math.max(1, Math.ceil(waitMs / 1000)) };
  }

  existing.tokens = refilled - 1;
  existing.lastRefill = now;
  return { allowed: true, retryAfterSec: 0 };
}

export function enforceRateLimit(key: string, rule: RateLimitRule): void {
  const res = checkRateLimit(key, rule);
  if (!res.allowed) {
    throw AppError.rateLimited(`Too many attempts. Please wait ${res.retryAfterSec} seconds and try again.`);
  }
}

export const RATE_LIMITS = {
  login: { capacity: 10, windowMs: 15 * 60_000 },
  passwordRecovery: { capacity: 5, windowMs: 60 * 60_000 },
  invitationAccept: { capacity: 10, windowMs: 15 * 60_000 },
  mfaVerify: { capacity: 8, windowMs: 10 * 60_000 },
  registrationRequest: { capacity: 5, windowMs: 60 * 60_000 },
  qrValidate: { capacity: 120, windowMs: 60_000 },
  qrIssue: { capacity: 30, windowMs: 60_000 },
  deviceAuth: { capacity: 180, windowMs: 60_000 },
  attendanceExport: { capacity: 10, windowMs: 5 * 60_000 },
  guestPassVerify: { capacity: 60, windowMs: 60_000 },
  paymentRecord: { capacity: 30, windowMs: 60_000 },
  memberSearch: { capacity: 60, windowMs: 60_000 },
  proofUpload: { capacity: 20, windowMs: 60_000 },
  financialExport: { capacity: 10, windowMs: 5 * 60_000 },
  refundRequest: { capacity: 20, windowMs: 60_000 },
} as const;
