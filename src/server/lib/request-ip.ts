import { isIP } from "node:net";

/**
 * Extracts a safe client IP address while defending against X-Forwarded-For spoofing.
 *
 * - When `trustProxyHops === 0` (safe default), client-supplied forwarding headers
 *   are ignored and only a platform-verified fallback (if provided) is used.
 * - When `trustProxyHops > 0`, takes the IP at index `length - trustProxyHops`
 *   from the right-most side of X-Forwarded-For (i.e. the first untrusted hop).
 */
export function resolveClientIpFromHeaders(
  headers: {
    get(name: string): string | null | undefined;
  },
  trustProxyHops: number,
  directIp?: string | null,
): string | null {
  const hops = Number.isInteger(trustProxyHops) && trustProxyHops > 0 ? trustProxyHops : 0;

  if (hops === 0) {
    return sanitizeIp(directIp);
  }

  const forwarded = headers.get("x-forwarded-for");
  if (forwarded) {
    const parts = forwarded
      .split(",")
      .map((p) => sanitizeIp(p))
      .filter((ip): ip is string => ip !== null);
    if (parts.length > 0) {
      const idx = Math.max(0, parts.length - hops);
      return parts[idx] ?? null;
    }
  }

  const realIp = sanitizeIp(headers.get("x-real-ip"));
  if (realIp) return realIp;

  return sanitizeIp(directIp);
}

export function sanitizeIp(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== "string") return null;
  let candidate = raw.trim();
  if (!candidate) return null;

  // Strip IPv6 brackets like "[::1]:3000"
  if (candidate.startsWith("[")) {
    const end = candidate.indexOf("]");
    if (end !== -1) candidate = candidate.slice(1, end);
  } else if (candidate.includes(":") && candidate.indexOf(":") === candidate.lastIndexOf(":")) {
    // Strip IPv4 port suffix like "1.2.3.4:5678"
    candidate = candidate.slice(0, candidate.lastIndexOf(":"));
  }

  return isIP(candidate) !== 0 ? candidate : null;
}

export function getConfiguredTrustProxyHops(): number {
  const raw = process.env.TRUST_PROXY_HOPS;
  if (!raw) return 0;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return Math.min(parsed, 10);
}
