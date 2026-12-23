import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/server/db/generated/prisma/client";
import { getServerEnv } from "@/server/env";

if (typeof window !== "undefined") {
  throw new Error("src/server/db/client.ts must never be imported in browser code.");
}

const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient;
  prismaClientCtor?: typeof PrismaClient;
};

function createPrismaClient(): PrismaClient {
  const env = getServerEnv();
  const adapter = new PrismaPg({
    connectionString: env.DATABASE_URL,
  });
  return new PrismaClient({ adapter });
}

/**
 * Singleton Prisma 7 client wired to PostgreSQL via `@prisma/adapter-pg`.
 *
 * Security rule: Prisma runs with database-level privileges (bypasses RLS).
 * Every tenant query executed through Prisma MUST explicitly filter by
 * server-resolved `organization_id` (and `branch_id` where applicable).
 */
export function getPrisma(): PrismaClient {
  const isStaleDevClient =
    process.env.NODE_ENV !== "production" &&
    globalForPrisma.prisma !== undefined &&
    globalForPrisma.prismaClientCtor !== PrismaClient;

  if (!globalForPrisma.prisma || isStaleDevClient) {
    if (isStaleDevClient && globalForPrisma.prisma) {
      const stale = globalForPrisma.prisma;
      void stale.$disconnect().catch(() => undefined);
    }
    globalForPrisma.prisma = createPrismaClient();
    globalForPrisma.prismaClientCtor = PrismaClient;
  }
  return globalForPrisma.prisma;
}
