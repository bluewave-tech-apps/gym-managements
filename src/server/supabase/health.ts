import { createLogger } from "@/server/lib/logger";
import { getServerSupabaseClient, isSupabaseServerConfigured } from "@/server/supabase/client";

const logger = createLogger("supabase.health");

export interface SupabaseHealth {
  /** Server env has SUPABASE_URL + a server key. */
  configured: boolean;
  /** Gateway answered a privileged call within the timeout. `null` when unconfigured. */
  reachable: boolean | null;
  latencyMs: number | null;
}

const TIMEOUT_MS = 5_000;

/**
 * Probe the configured Supabase gateway (self-hosted Kong) with a cheap
 * privileged call (`storage.listBuckets()`). Never returns URLs, keys, or
 * upstream error details — callers get booleans and latency only.
 */
export async function checkSupabaseConnection(): Promise<SupabaseHealth> {
  if (!isSupabaseServerConfigured()) {
    return { configured: false, reachable: null, latencyMs: null };
  }

  const startedAt = Date.now();
  try {
    const client = getServerSupabaseClient();
    const probe = client.storage.listBuckets();
    const timeout = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error("supabase probe timeout")), TIMEOUT_MS),
    );
    const { error } = await Promise.race([probe, timeout]);
    const latencyMs = Date.now() - startedAt;
    if (error) {
      logger.warn("Supabase probe failed", { error: error.message });
      return { configured: true, reachable: false, latencyMs };
    }
    return { configured: true, reachable: true, latencyMs };
  } catch (error) {
    logger.warn("Supabase probe failed", {
      error: error instanceof Error ? error.message : "unknown error",
    });
    return { configured: true, reachable: false, latencyMs: Date.now() - startedAt };
  }
}
