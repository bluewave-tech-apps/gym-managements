// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const globalForPrisma = globalThis as unknown as {
  prisma?: unknown;
  prismaClientCtor?: unknown;
};

describe("getPrisma dev HMR invalidation", () => {
  const originalNodeEnv = process.env.NODE_ENV;

  beforeEach(() => {
    vi.resetModules();
    delete globalForPrisma.prisma;
    delete globalForPrisma.prismaClientCtor;
    process.env.NODE_ENV = "test";
  });

  afterEach(() => {
    delete globalForPrisma.prisma;
    delete globalForPrisma.prismaClientCtor;
    process.env.NODE_ENV = originalNodeEnv;
    vi.doUnmock("@prisma/adapter-pg");
    vi.doUnmock("@/server/env");
    vi.doUnmock("@/server/db/generated/prisma/client");
  });

  it("reuses the singleton for the same constructor and recreates on constructor change", async () => {
    const disconnectV1 = vi.fn().mockResolvedValue(undefined);
    const disconnectV2 = vi.fn().mockResolvedValue(undefined);

    class MockPrismaPg {
      constructor(public readonly config: { connectionString: string }) {}
    }

    class PrismaClientV1 {
      readonly version = 1;
      $disconnect = disconnectV1;
      constructor(public readonly options: unknown) {}
    }

    class PrismaClientV2 {
      readonly version = 2;
      $disconnect = disconnectV2;
      constructor(public readonly options: unknown) {}
    }

    vi.doMock("@prisma/adapter-pg", () => ({ PrismaPg: MockPrismaPg }));
    vi.doMock("@/server/env", () => ({
      getServerEnv: () => ({ DATABASE_URL: "postgresql://localhost:5432/test" }),
    }));
    vi.doMock("@/server/db/generated/prisma/client", () => ({
      PrismaClient: PrismaClientV1,
    }));

    const mod1 = await import("@/server/db/client");
    const first = mod1.getPrisma() as unknown as PrismaClientV1;
    const second = mod1.getPrisma() as unknown as PrismaClientV1;
    expect(first).toBe(second);
    expect(first.version).toBe(1);
    expect(disconnectV1).not.toHaveBeenCalled();

    // Simulate Vite SSR reloading a regenerated PrismaClient module.
    vi.resetModules();
    vi.doMock("@prisma/adapter-pg", () => ({ PrismaPg: MockPrismaPg }));
    vi.doMock("@/server/env", () => ({
      getServerEnv: () => ({ DATABASE_URL: "postgresql://localhost:5432/test" }),
    }));
    vi.doMock("@/server/db/generated/prisma/client", () => ({
      PrismaClient: PrismaClientV2,
    }));

    const mod2 = await import("@/server/db/client");
    const refreshed = mod2.getPrisma() as unknown as PrismaClientV2;
    expect(refreshed).not.toBe(first);
    expect(refreshed.version).toBe(2);
    expect(disconnectV1).toHaveBeenCalledTimes(1);
    expect(disconnectV2).not.toHaveBeenCalled();
  });
});
