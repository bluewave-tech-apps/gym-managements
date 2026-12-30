import { AppError } from "@/lib/errors";
import { createLogger } from "@/server/lib/logger";
import { evaluateSecuritySignal } from "@/server/security/alert-evaluator";
import {
  getHybridRateLimitStore,
  sharedMemoryRateLimitStore,
  type RateLimitResult,
  type RateLimitRule,
} from "@/server/lib/rate-limit-store";

export type { RateLimitRule, RateLimitResult };

const logger = createLogger("rate-limit");

function notifyDegraded(reason: string, tier: string): void {
  evaluateSecuritySignal({
    eventType: "rate_limit_backend_degraded",
    severity: "high",
    dedupeKey: tier,
    metadata: { reason, tier },
  });
}

function recordViolation(key: string, result: RateLimitResult): void {
  // Never log raw emails/tokens — keep bucket prefix only
  const bucket = key.split(":")[0] ?? "unknown";
  logger.warn("Rate limit exceeded", {
    bucket,
    source: result.source,
    retryAfterSec: result.retryAfterSec,
  });
  evaluateSecuritySignal({
    eventType: "rate_limit_exceeded",
    severity: "medium",
    dedupeKey: bucket,
    metadata: { bucket, source: result.source, retryAfterSec: result.retryAfterSec },
  });
}

/**
 * Synchronous bounded in-memory sliding-window rate limiter.
 * Safe against unbounded memory growth; prefer `enforceRateLimitAsync`
 * on distributed/critical endpoints so Redis is used when `REDIS_URL` is set.
 */
export function checkRateLimit(
  key: string,
  rule: RateLimitRule,
): { allowed: boolean; retryAfterSec: number; remaining: number } {
  const res = sharedMemoryRateLimitStore.consumeSync(key, rule);
  return { allowed: res.allowed, retryAfterSec: res.retryAfterSec, remaining: res.remaining };
}

export function enforceRateLimit(key: string, rule: RateLimitRule): void {
  const res = sharedMemoryRateLimitStore.consumeSync(key, rule);
  if (!res.allowed) {
    recordViolation(key, res);
    throw AppError.rateLimited(
      `Too many attempts. Please wait ${res.retryAfterSec} seconds and try again.`,
      res.retryAfterSec,
    );
  }
}

/**
 * Distributed rate limiter backed by Redis (atomic Lua sliding window) when
 * `REDIS_URL` is configured, falling back according to `RATE_LIMIT_FAIL_POLICY`.
 */
export async function checkRateLimitAsync(
  key: string,
  rule: RateLimitRule,
): Promise<RateLimitResult> {
  const store = getHybridRateLimitStore(notifyDegraded);
  return store.consume(key, rule);
}

export async function enforceRateLimitAsync(key: string, rule: RateLimitRule): Promise<void> {
  const res = await checkRateLimitAsync(key, rule);
  if (!res.allowed) {
    recordViolation(key, res);
    if (res.source === "fail_closed") {
      throw AppError.rateLimited(
        "Service protection temporarily unavailable. Please try again in a few moments.",
        res.retryAfterSec,
      );
    }
    throw AppError.rateLimited(
      `Too many attempts. Please wait ${res.retryAfterSec} seconds and try again.`,
      res.retryAfterSec,
    );
  }
}

function envInt(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export const RATE_LIMITS = {
  // Authentication (sensitive tier — fail-closed if Redis down in hybrid mode)
  login: { capacity: envInt("RL_LOGIN_CAPACITY", 5), windowMs: 15 * 60_000, tier: "sensitive" },
  loginIp: { capacity: envInt("RL_LOGIN_IP_CAPACITY", 15), windowMs: 15 * 60_000, tier: "sensitive" },
  passwordRecovery: {
    capacity: envInt("RL_PW_RECOVERY_CAPACITY", 3),
    windowMs: 60 * 60_000,
    tier: "sensitive",
  },
  passwordChange: {
    capacity: envInt("RL_PW_CHANGE_CAPACITY", 5),
    windowMs: 15 * 60_000,
    tier: "sensitive",
  },
  invitationAccept: { capacity: 10, windowMs: 15 * 60_000, tier: "sensitive" },
  mfaVerify: {
    capacity: envInt("RL_MFA_CAPACITY", 5),
    windowMs: 10 * 60_000,
    tier: "sensitive",
  },
  registrationRequest: { capacity: 5, windowMs: 60 * 60_000, tier: "sensitive" },
  documentEmail: {
    capacity: envInt("RL_DOC_EMAIL_CAPACITY", 15),
    windowMs: 15 * 60_000,
    tier: "sensitive",
  },

  // Sensitive business & access operations
  qrValidate: { capacity: 120, windowMs: 60_000, tier: "sensitive" },
  qrIssue: { capacity: 30, windowMs: 60_000, tier: "sensitive" },
  credentialRevoke: { capacity: 20, windowMs: 60_000, tier: "sensitive" },
  deviceAuth: { capacity: 180, windowMs: 60_000, tier: "sensitive" },
  deviceManage: { capacity: 20, windowMs: 60_000, tier: "sensitive" },
  guestPassVerify: { capacity: 60, windowMs: 60_000, tier: "sensitive" },
  paymentRecord: {
    capacity: envInt("RL_PAYMENT_CAPACITY", 10),
    windowMs: 60_000,
    tier: "sensitive",
  },
  refundRequest: {
    capacity: envInt("RL_REFUND_CAPACITY", 10),
    windowMs: 60_000,
    tier: "sensitive",
  },
  syncPush: { capacity: 60, windowMs: 60_000, tier: "sensitive" },

  // General APIs / reads / uploads / exports
  generalApi: {
    capacity: envInt("RL_GENERAL_CAPACITY", 100),
    windowMs: 60_000,
    tier: "general",
  },
  memberSearch: {
    capacity: envInt("RL_SEARCH_CAPACITY", 30),
    windowMs: 60_000,
    tier: "general",
  },
  proofUpload: {
    capacity: envInt("RL_UPLOAD_CAPACITY", 10),
    windowMs: 60_000,
    tier: "general",
  },
  documentAccess: { capacity: 30, windowMs: 60_000, tier: "general" },
  attendanceExport: { capacity: 10, windowMs: 5 * 60_000, tier: "general" },
  financialExport: { capacity: 10, windowMs: 5 * 60_000, tier: "general" },
  attendanceReport: { capacity: 20, windowMs: 60_000, tier: "general" },
} as const satisfies Record<string, RateLimitRule>;
