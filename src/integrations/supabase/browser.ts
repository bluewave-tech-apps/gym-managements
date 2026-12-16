import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { clientEnv } from "@/config/env";

/**
 * Browser Supabase client (publishable / legacy anon key).
 *
 * - Uses `VITE_SUPABASE_URL` + `VITE_SUPABASE_PUBLISHABLE_KEY` from
 *   `src/config/env.ts`. The publishable key is low-privilege (equivalent
 *   to the old anon role); every table it can touch must have Row Level
 *   Security policies. The secret/service-role key is never used here.
 * - Returns `null` when Supabase is not configured in the browser env, so
 *   features can feature-detect instead of crashing in mock mode.
 * - Singleton: one client per browser session. Do NOT use this client for
 *   privileged data access — server functions with the server client (or
 *   Prisma) remain the data path per `docs/ARCHITECTURE.md`.
 */
export type BrowserSupabaseClient = SupabaseClient;

export function isSupabaseBrowserConfigured(): boolean {
  return Boolean(clientEnv.VITE_SUPABASE_URL && clientEnv.VITE_SUPABASE_PUBLISHABLE_KEY);
}

let browserClient: BrowserSupabaseClient | null = null;

export function getSupabaseBrowserClient(): BrowserSupabaseClient | null {
  if (browserClient) return browserClient;
  if (!isSupabaseBrowserConfigured()) return null;

  browserClient = createClient(
    clientEnv.VITE_SUPABASE_URL as string,
    clientEnv.VITE_SUPABASE_PUBLISHABLE_KEY as string,
    {
      auth: {
        flowType: "pkce",
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: true,
      },
    },
  );
  return browserClient;
}
