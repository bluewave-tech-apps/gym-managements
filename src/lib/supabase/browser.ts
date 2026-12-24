import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { clientEnv } from "@/config/env";

let browserClient: SupabaseClient | null = null;

/**
 * Browser Supabase client using the publishable (anon-equivalent) key only.
 * RLS always applies. Never import or pass a service-role/secret key here.
 */
export function getSupabaseBrowserClient(): SupabaseClient {
  if (typeof window === "undefined") {
    throw new Error("getSupabaseBrowserClient must only be called in the browser.");
  }
  if (!clientEnv.VITE_SUPABASE_URL || !clientEnv.VITE_SUPABASE_PUBLISHABLE_KEY) {
    throw new Error(
      "Supabase client environment is not configured (VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY).",
    );
  }
  if (!browserClient) {
    browserClient = createClient(
      clientEnv.VITE_SUPABASE_URL,
      clientEnv.VITE_SUPABASE_PUBLISHABLE_KEY,
      {
        auth: {
          autoRefreshToken: false,
          persistSession: false,
          detectSessionInUrl: false,
        },
      },
    );
  }
  return browserClient;
}
