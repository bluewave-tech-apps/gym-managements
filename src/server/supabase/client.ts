import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getServerEnv, type ServerEnv } from "@/server/env";
import { createLogger } from "@/server/lib/logger";

const logger = createLogger("supabase.server");

/**
 * SERVER-ONLY Supabase client (secret / service-role key).
 *
 * - Created lazily via `getServerSupabaseClient()`; importing this module
 *   never opens a connection, so the app boots in mock mode when the
 *   self-hosted stack in `gym_backend/` is not running.
 * - Uses the new opaque secret key (`SUPABASE_SECRET_KEY`, `sb_secret_...`)
 *   and falls back to the legacy service-role JWT
 *   (`SUPABASE_SERVICE_ROLE_KEY`). Both bypass Row Level Security — this
 *   client must only ever run on the server, behind server functions.
 * - No session persistence/refresh on the server: each server-function call
 *   acts with the service key, and per-user authorization stays in our own
 *   RBAC middleware (`src/server/auth/middleware.ts`).
 *
 * Database typing: generate `Database` types from the Supabase schema
 * (`supabase gen types`) once tables exist and pass them as the generic:
 * `createClient<Database>(...)`. Until then the client is untyped.
 */
export type ServerSupabaseClient = SupabaseClient;

export interface SupabaseServerConfig {
  url: string;
  /** Secret key preferred, legacy service-role key as fallback. */
  secretKey: string;
}

/** Resolve the server Supabase config from validated env, or `null`. */
export function getSupabaseServerConfig(
  env: Pick<ServerEnv, "SUPABASE_URL" | "SUPABASE_SECRET_KEY" | "SUPABASE_SERVICE_ROLE_KEY">,
): SupabaseServerConfig | null {
  const secretKey = env.SUPABASE_SECRET_KEY ?? env.SUPABASE_SERVICE_ROLE_KEY;
  if (!env.SUPABASE_URL || !secretKey) return null;
  return { url: env.SUPABASE_URL, secretKey };
}

export function isSupabaseServerConfigured(): boolean {
  return getSupabaseServerConfig(getServerEnv()) !== null;
}

const globalCache = globalThis as { __gymSupabaseServerClient?: ServerSupabaseClient };

let localClient: ServerSupabaseClient | null = null;

export function getServerSupabaseClient(): ServerSupabaseClient {
  if (localClient) return localClient;
  if (globalCache.__gymSupabaseServerClient) {
    localClient = globalCache.__gymSupabaseServerClient;
    return localClient;
  }

  const config = getSupabaseServerConfig(getServerEnv());
  if (!config) {
    throw new Error(
      "Supabase server client is not configured. Set SUPABASE_URL and " +
        "SUPABASE_SECRET_KEY (see .env.example / gym_backend/.env).",
    );
  }

  const client = createClient(config.url, config.secretKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
  });

  logger.info("Supabase server client initialized", { url: config.url });
  localClient = client;
  globalCache.__gymSupabaseServerClient = client;
  return client;
}
