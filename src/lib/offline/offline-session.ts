import { clientEnv } from "@/config/env";
import { authEnvelopeRepo } from "./repositories";
import type { CachedSessionEnvelope } from "./types";

const DEFAULT_TTL_HOURS = clientEnv.VITE_OFFLINE_SESSION_TTL_HOURS ?? 24;

export function getOfflineSessionTtlMs(): number {
  return DEFAULT_TTL_HOURS * 60 * 60 * 1000;
}

/**
 * Persists a strictly non-secret session envelope for offline PWA startup.
 * NEVER passes passwords, access JWTs, refresh tokens, or API keys.
 */
export async function saveOfflineSessionEnvelope(
  input: Omit<CachedSessionEnvelope, "lastVerifiedAt" | "expiresAt">,
  now: Date = new Date(),
): Promise<CachedSessionEnvelope> {
  const envelope: CachedSessionEnvelope = {
    ...input,
    lastVerifiedAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + getOfflineSessionTtlMs()).toISOString(),
  };
  await authEnvelopeRepo.save(envelope);
  return envelope;
}

export function isOfflineEnvelopeValid(
  envelope: CachedSessionEnvelope | null | undefined,
  nowMs: number = Date.now(),
): envelope is CachedSessionEnvelope {
  if (!envelope) return false;
  if (envelope.accountStatus === "suspended" || envelope.accountStatus === "deactivated") {
    return false;
  }
  if (envelope.mfaRequired) return false;
  const expiresMs = Date.parse(envelope.expiresAt);
  if (!Number.isFinite(expiresMs) || expiresMs <= nowMs) return false;
  return true;
}

export async function getValidOfflineSessionEnvelope(
  nowMs: number = Date.now(),
): Promise<CachedSessionEnvelope | null> {
  if (typeof indexedDB === "undefined") return null;
  try {
    const latest = await authEnvelopeRepo.getLatest();
    return isOfflineEnvelopeValid(latest, nowMs) ? latest : null;
  } catch {
    return null;
  }
}

export async function getExpiredOfflineSessionEnvelope(): Promise<CachedSessionEnvelope | null> {
  if (typeof indexedDB === "undefined") return null;
  try {
    const latest = await authEnvelopeRepo.getLatest();
    if (!latest) return null;
    return isOfflineEnvelopeValid(latest) ? null : latest;
  } catch {
    return null;
  }
}
