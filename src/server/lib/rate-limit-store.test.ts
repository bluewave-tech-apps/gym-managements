// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  BoundedMemoryRateLimitStore,
  HybridRateLimitStore,
  RedisSlidingWindowStore,
  type RedisLike,
} from "./rate-limit-store";
import { resolveClientIpFromHeaders, sanitizeIp } from "./request-ip";

describe("BoundedMemoryRateLimitStore", () => {
  it("enforces sliding-window limit and returns retryAfterSec", () => {
    const store = new BoundedMemoryRateLimitStore(100);
    const rule = { capacity: 3, windowMs: 60_000 };
    const t0 = 1_000_000;

    expect(store.consumeSync("u1", rule, t0).allowed).toBe(true);
    expect(store.consumeSync("u1", rule, t0 + 1_000).allowed).toBe(true);
    expect(store.consumeSync("u1", rule, t0 + 2_000).allowed).toBe(true);

    const blocked = store.consumeSync("u1", rule, t0 + 3_000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.remaining).toBe(0);
    expect(blocked.retryAfterSec).toBeGreaterThanOrEqual(57);

    // Recovers after window expires
    expect(store.consumeSync("u1", rule, t0 + 61_000).allowed).toBe(true);
  });

  it("caps memory with LRU eviction when flooded with unique keys", () => {
    const store = new BoundedMemoryRateLimitStore(25);
    const rule = { capacity: 5, windowMs: 60_000 };
    for (let i = 0; i < 600; i++) {
      store.consumeSync(`ip-${i}`, rule, 1_000_000 + i);
    }
    expect(store.size()).toBeLessThanOrEqual(25);
  });
});

describe("RedisSlidingWindowStore & HybridRateLimitStore", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("parses Redis Lua allow/deny responses accurately", async () => {
    const evalMock = vi
      .fn()
      .mockResolvedValueOnce([1, 4, 0])
      .mockResolvedValueOnce([0, 0, 12_300]);
    const redis: RedisLike = { eval: evalMock };
    const store = new RedisSlidingWindowStore(redis);

    const ok = await store.consume("login:u1", { capacity: 5, windowMs: 60_000, tier: "sensitive" });
    expect(ok).toEqual({ allowed: true, remaining: 4, retryAfterSec: 0, source: "redis" });

    const deny = await store.consume("login:u1", { capacity: 5, windowMs: 60_000, tier: "sensitive" });
    expect(deny).toEqual({ allowed: false, remaining: 0, retryAfterSec: 13, source: "redis" });
  });

  it("fails closed on sensitive tier and falls back to memory on general tier in hybrid mode", async () => {
    const failingRedis: RedisLike = {
      eval: vi.fn().mockRejectedValue(new Error("ECONNREFUSED")),
    };
    const onDegraded = vi.fn();
    const hybrid = new HybridRateLimitStore({
      primary: new RedisSlidingWindowStore(failingRedis),
      fallback: new BoundedMemoryRateLimitStore(50),
      policy: "hybrid",
      onDegraded,
    });

    const sensitive = await hybrid.consume("login:a@b.com", {
      capacity: 5,
      windowMs: 60_000,
      tier: "sensitive",
    });
    expect(sensitive.allowed).toBe(false);
    expect(sensitive.source).toBe("fail_closed");

    const general = await hybrid.consume("search:u1", {
      capacity: 30,
      windowMs: 60_000,
      tier: "general",
    });
    expect(general.allowed).toBe(true);
    expect(general.source).toBe("memory");
    expect(onDegraded).toHaveBeenCalledTimes(2);
  });
});

describe("resolveClientIpFromHeaders (X-Forwarded-For spoofing defense)", () => {
  it("ignores X-Forwarded-For when trustProxyHops is 0", () => {
    const headers = new Headers({ "x-forwarded-for": "1.2.3.4, 5.6.7.8" });
    expect(resolveClientIpFromHeaders(headers, 0, "10.0.0.1")).toBe("10.0.0.1");
    expect(resolveClientIpFromHeaders(headers, 0, null)).toBeNull();
  });

  it("selects the right-most untrusted hop when trustProxyHops > 0", () => {
    // Client spoofed 9.9.9.9; proxy 1 saw real client 203.0.113.5; proxy 2 saw proxy 1 (198.51.100.1)
    const headers = new Headers({ "x-forwarded-for": "9.9.9.9, 203.0.113.5, 198.51.100.1" });
    expect(resolveClientIpFromHeaders(headers, 1)).toBe("198.51.100.1");
    expect(resolveClientIpFromHeaders(headers, 2)).toBe("203.0.113.5");
  });

  it("rejects malformed IPs cleanly", () => {
    expect(sanitizeIp("not-an-ip")).toBeNull();
    expect(sanitizeIp("[::1]:3000")).toBe("::1");
    expect(sanitizeIp("203.0.113.5:54321")).toBe("203.0.113.5");
  });
});
