import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getSupabasePublishableKey, getSupabaseServerUrl } from "@/server/env";

if (typeof window !== "undefined") {
  throw new Error("src/server/supabase/auth-client.ts must never be imported in browser code.");
}

/**
 * Per-request server-side Supabase Auth client using the publishable key
 * (or optional user access token). Never uses the service-role key, so
 * user credentials/MFA challenges run with least privilege.
 */
export function createSupabaseAuthClient(accessToken?: string): SupabaseClient {
  return createClient(getSupabaseServerUrl(), getSupabasePublishableKey(), {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
    ...(accessToken
      ? { global: { headers: { Authorization: `Bearer ${accessToken}` } } }
      : {}),
  });
}
