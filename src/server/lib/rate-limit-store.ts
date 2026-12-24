import { randomUUID } from "node:crypto";
import Redis from "ioredis";
import { createLogger } from "@/server/lib/logger";

const logger = createLogger("rate-limit-store");

export type RateLimitTier = "sensitive" | "general";
export type RateLimitFailPolicy = "hybrid" | "closed" | "open";

export interface RateLimitRule {
  capacity: number;
  windowMs: number;
  tier?: RateLimitTier;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSec: number;
  source: "redis" | "memory" | "fail_closed";
}

export interface RateLimitStore {
  consume(key: string, rule: RateLimitRule): Promise<RateLimitResult>;
  clear?(): void;
}

/**
 * Bounded LRU sliding-window in-memory store (safe single-instance & fallback store).
 * Caps total tracked keys and prunes expired timestamps so memory never grows unbounded.
 */
export class BoundedMemoryRateLimitStore {
  private readonly windows = new Map<string, { hits: number[]; windowMs: number; lastSeen: number }>();
  private readonly maxKeys: number;
  private opsSincePrune = 0;

  constructor(maxKeys = 10_000) {
    this.maxKeys = maxKeys;
  }

  consumeSync(key: string, rule: RateLimitRule, now = Date.now()): RateLimitResult {
    this.opsSincePrune++;
    if (this.opsSincePrune >= 500 || this.windows.size > this.maxKeys) {
      this.prune(now);
      this.opsSincePrune = 0;
    }

    const cutoff = now - rule.windowMs;
    const existing = this.windows.get(key);
    const hits = existing ? existing.hits.filter((ts) => ts > cutoff) : [];

    // Re-insert for LRU ordering
    if (existing) this.windows.delete(key);

    if (hits.length >= rule.capacity) {
      const oldest = hits[0] ?? now;
      const retryAfterSec = Math.max(1, Math.ceil((oldest + rule.windowMs - now) / 1000));
      this.windows.set(key, { hits, windowMs: rule.windowMs, lastSeen: now });
      return { allowed: false, remaining: 0, retryAfterSec, source: "memory" };
    }

    hits.push(now);
    this.windows.set(key, { hits, windowMs: rule.windowMs, lastSeen: now });
    if (this.windows.size > this.maxKeys) {
      this.prune(now);
    }
    return {
      allowed: true,
      remaining: Math.max(0, rule.capacity - hits.length),
      retryAfterSec: 0,
      source: "memory",
    };
  }

  async consume(key: string, rule: RateLimitRule): Promise<RateLimitResult> {
    return this.consumeSync(key, rule);
  }

  size(): number {
    return this.windows.size;
  }

  clear(): void {
    this.windows.clear();
  }

  private prune(now: number): void {
    for (const [k, entry] of this.windows) {
      if (now - entry.lastSeen > entry.windowMs) {
        this.windows.delete(k);
      }
    }
    while (this.windows.size > this.maxKeys) {
      const oldestKey = this.windows.keys().next().value;
      if (oldestKey === undefined) break;
      this.windows.delete(oldestKey);
    }
  }
}

/**
 * Atomic Redis Lua sliding-window counter.
 * KEYS[1]: rate-limit key
 * ARGV[1]: current timestamp (ms)
 * ARGV[2]: window length (ms)
 * ARGV[3]: max capacity
 * ARGV[4]: unique member ID for this request
 * Returns: { allowed (0|1), remaining, retryAfterMs }
 */
const SLIDING_WINDOW_LUA = `
local key = KEYS[1]
local now = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local capacity = tonumber(ARGV[3])
local member = ARGV[4]
local cutoff = now - window

redis.call('ZREMRANGEBYSCORE', key, '-inf', cutoff)
local count = redis.call('ZCARD', key)

if count >= capacity then
  local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
  local retryMs = window
  if oldest[2] then
    retryMs = math.max(1000, math.ceil((tonumber(oldest[2]) + window) - now))
  end
  redis.call('PEXPIRE', key, window)
  return {0, 0, retryMs}
end

redis.call('ZADD', key, now, member)
redis.call('PEXPIRE', key, window)
return {1, capacity - count - 1, 0}
`;

export interface RedisLike {
  eval(script: string, numKeys: number, ...args: (string | number)[]): Promise<unknown>;
  quit?(): Promise<unknown>;
}

export class RedisSlidingWindowStore implements RateLimitStore {
  private readonly redis: RedisLike;
  private readonly keyPrefix: string;

  constructor(redis: RedisLike, keyPrefix = "gym:rl:") {
    this.redis = redis;
    this.keyPrefix = keyPrefix;
  }

  async consume(key: string, rule: RateLimitRule): Promise<RateLimitResult> {
    const now = Date.now();
    const member = `${now}:${randomUUID()}`;
    const result = (await this.redis.eval(
      SLIDING_WINDOW_LUA,
      1,
      `${this.keyPrefix}${key}`,
      now,
      rule.windowMs,
      rule.capacity,
      member,
    )) as [number, number, number];

    const allowed = Number(result?.[0]) === 1;
    const remaining = Math.max(0, Number(result?.[1] ?? 0));
    const retryAfterSec = allowed ? 0 : Math.max(1, Math.ceil(Number(result?.[2] ?? rule.windowMs) / 1000));
    return { allowed, remaining, retryAfterSec, source: "redis" };
  }
}

export class HybridRateLimitStore implements RateLimitStore {
  private readonly primary: RateLimitStore | null;
  private readonly fallback: BoundedMemoryRateLimitStore;
  private readonly policy: RateLimitFailPolicy;
  private readonly onDegraded?: (reason: string, tier: RateLimitTier) => void;

  constructor(options: {
    primary: RateLimitStore | null;
    fallback: BoundedMemoryRateLimitStore;
    policy: RateLimitFailPolicy;
    onDegraded?: (reason: string, tier: RateLimitTier) => void;
  }) {
    this.primary = options.primary;
    this.fallback = options.fallback;
    this.policy = options.policy;
    this.onDegraded = options.onDegraded;
  }

  async consume(key: string, rule: RateLimitRule): Promise<RateLimitResult> {
    if (!this.primary) {
      return this.fallback.consume(key, rule);
    }

    try {
      return await this.primary.consume(key, rule);
    } catch (err) {
      const tier: RateLimitTier = rule.tier ?? "general";
      const reason = err instanceof Error ? err.message : "redis_unavailable";
      logger.error("Rate-limit Redis backend failure", {
        tier,
        policy: this.policy,
        error: reason,
      });
      this.onDegraded?.(reason, tier);

      if (this.policy === "closed" || (this.policy === "hybrid" && tier === "sensitive")) {
        return { allowed: false, remaining: 0, retryAfterSec: 30, source: "fail_closed" };
      }

      return this.fallback.consume(key, rule);
    }
  }
}

let cachedRedisClient: Redis | null = null;
let cachedHybridStore: HybridRateLimitStore | null = null;
export const sharedMemoryRateLimitStore = new BoundedMemoryRateLimitStore(10_000);

function getConfiguredFailPolicy(): RateLimitFailPolicy {
  const raw = process.env.RATE_LIMIT_FAIL_POLICY;
  if (raw === "closed" || raw === "open" || raw === "hybrid") return raw;
  return "hybrid";
}

export function getRedisRateLimitClient(): Redis | null {
  const redisUrl = process.env.REDIS_URL?.trim();
  if (!redisUrl) return null;
  if (cachedRedisClient) return cachedRedisClient;

  cachedRedisClient = new Redis(redisUrl, {
    lazyConnect: false,
    maxRetriesPerRequest: 1,
    enableOfflineQueue: false,
    connectTimeout: 1_500,
    commandTimeout: 1_500,
    retryStrategy: (times) => Math.min(times * 500, 15_000),
  });
  cachedRedisClient.on("error", (err) => {
    logger.warn("Redis rate-limit client error", { error: err.message });
  });
  return cachedRedisClient;
}

export function getHybridRateLimitStore(
  onDegraded?: (reason: string, tier: RateLimitTier) => void,
): HybridRateLimitStore {
  if (cachedHybridStore) return cachedHybridStore;
  const redis = getRedisRateLimitClient();
  const primary = redis ? new RedisSlidingWindowStore(redis) : null;
  cachedHybridStore = new HybridRateLimitStore({
    primary,
    fallback: sharedMemoryRateLimitStore,
    policy: getConfiguredFailPolicy(),
    onDegraded,
  });
  return cachedHybridStore;
}

export function __resetRateLimitStoresForTests(): void {
  sharedMemoryRateLimitStore.clear();
  cachedHybridStore = null;
}
