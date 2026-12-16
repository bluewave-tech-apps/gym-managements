import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/server/db/generated/prisma/client";
import { getServerEnv } from "@/server/env";
import { createLogger } from "@/server/lib/logger";

const logger = createLogger("db");

/**
 * SERVER-ONLY Prisma client singleton (Prisma ORM v7 + adapter-pg).
 *
 * - The generated client lives in `src/server/db/generated/prisma`
 *   (regenerate with `npm run db:generate`; git-ignored).
 * - The client is created lazily via `getDb()` so importing this module
 *   never opens a connection — important because the foundation phase has
 *   no database schema yet and must run without PostgreSQL.
 * - In development the instance is cached on `globalThis` to survive HMR.
 * - All queries flow through Prisma's parameterized query generation;
 *   never concatenate user input into raw SQL.
 *
 * TODO(database phase): define models in `prisma/schema.prisma`, generate
 * migrations, and start using delegates (e.g. `db.member.findMany(...)`).
 */
export type DbClient = PrismaClient;

const globalCache = globalThis as { __gymPrismaClient?: DbClient };

let localClient: DbClient | null = null;

export function getDb(): DbClient {
  if (localClient) return localClient;
  if (globalCache.__gymPrismaClient) {
    localClient = globalCache.__gymPrismaClient;
    return localClient;
  }

  const env = getServerEnv();
  // DATABASE_URL is required by the env schema, so this never connects to
  // a missing/wrong database silently. It is only evaluated on first use.
  const adapter = new PrismaPg({ connectionString: env.DATABASE_URL });
  const client = new PrismaClient({ adapter });

  logger.info("Prisma client initialized", { nodeEnv: env.NODE_ENV });
  localClient = client;
  globalCache.__gymPrismaClient = client;
  return client;
}
