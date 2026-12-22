import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getSupabaseSecretKey, getSupabaseServerUrl } from "@/server/env";

if (typeof window !== "undefined") {
  throw new Error("src/server/supabase/admin.ts must never be imported in browser code.");
}

let adminClient: SupabaseClient | null = null;

/**
 * Server-only Supabase Admin client (uses SECRET / SERVICE_ROLE key).
 * Bypasses RLS. Never expose this client or its key to the browser.
 */
export function getSupabaseAdmin(): SupabaseClient {
  if (!adminClient) {
    adminClient = createClient(getSupabaseServerUrl(), getSupabaseSecretKey(), {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
        detectSessionInUrl: false,
      },
    });
  }
  return adminClient;
}
