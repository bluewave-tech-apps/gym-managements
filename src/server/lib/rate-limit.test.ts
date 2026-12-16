import { describe, expect, it } from "vitest";
import { AppError } from "@/lib/errors";
import { assertWithinLimit, createInMemoryRateLimiter } from "@/server/lib/rate-limit";

describe("in-memory token bucket", () => {
  it("allows up to capacity, then blocks", () => {
    const limiter = createInMemoryRateLimiter({ capacity: 2, refillPerSecond: 0.1 });

    expect(limiter.consume("user-1").allowed).toBe(true);
    expect(limiter.consume("user-1").allowed).toBe(true);
    const blocked = limiter.consume("user-1");
    expect(blocked.allowed).toBe(false);
    expect(blocked.remaining).toBe(0);
    expect(blocked.resetAt).toBeGreaterThan(Date.now());
  });

  it("tracks keys independently", () => {
    const limiter = createInMemoryRateLimiter({ capacity: 1, refillPerSecond: 0.1 });
    expect(limiter.consume("a").allowed).toBe(true);
    expect(limiter.consume("b").allowed).toBe(true);
    expect(limiter.consume("a").allowed).toBe(false);
  });

  it("assertWithinLimit throws a safe 429 AppError", () => {
    const limiter = createInMemoryRateLimiter({ capacity: 1, refillPerSecond: 0.1 });
    assertWithinLimit(limiter, "k");
    expect(() => assertWithinLimit(limiter, "k")).toThrowError(AppError);
    try {
      assertWithinLimit(limiter, "k");
    } catch (error) {
      expect(error).toBeInstanceOf(AppError);
      expect((error as AppError).status).toBe(429);
    }
  });
});
