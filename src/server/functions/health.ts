import { createServerFn } from "@tanstack/react-start";
import { getServerEnv } from "@/server/env";
import { checkSupabaseConnection } from "@/server/supabase/health";

/**
 * Health/status probe (foundation).
 * Returns only safe metadata — never connection strings or secrets.
 * `supabase` reports configuration + reachability of the gateway in
 * `gym_backend/` (booleans only). Later phases can extend this with a DB
 * ping (`getDb()`) once schema exists.
 */
export const getHealth = createServerFn().handler(async () => {
  const env = getServerEnv();
  const supabase = await checkSupabaseConnection();
  return {
    status: "ok" as const,
    timestamp: new Date().toISOString(),
    environment: env.NODE_ENV,
    devMode: env.AUTH_DEV_MODE,
    supabase: {
      configured: supabase.configured,
      reachable: supabase.reachable,
    },
  };
});
