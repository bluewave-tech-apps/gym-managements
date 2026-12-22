import { createHash, randomBytes } from "node:crypto";

const QR_PREFIX = "gml_";

/**
 * Generates an opaque, zero-PII QR membership credential token.
 * Raw token is returned ONCE to the issuer; only SHA-256 hash + short prefix are stored.
 */
export function generateQrCredential(): {
  rawToken: string;
  tokenHash: string;
  credentialPrefix: string;
} {
  const entropy = randomBytes(32).toString("base64url");
  const rawToken = `${QR_PREFIX}${entropy}`;
  return {
    rawToken,
    tokenHash: hashQrToken(rawToken),
    credentialPrefix: rawToken.slice(0, 10),
  };
}

/** Deterministic SHA-256 hex digest matching `member_credentials.token_hash`. */
export function hashQrToken(rawToken: string): string {
  return createHash("sha256").update(rawToken.trim(), "utf8").digest("hex");
}

/** Quick structural sanity check before hashing / DB lookup. */
export function isLikelyQrToken(value: string): boolean {
  const trimmed = value.trim();
  return trimmed.startsWith(QR_PREFIX) && trimmed.length >= 32 && trimmed.length <= 128;
}

/**
 * Formats a collision-resistant human-readable reference code:
 * e.g. `MEM-202612-7F3A9C` / `SUB-202612-A1B2C3` / `PAY-202612-90F4E2`.
 */
export function generateReferenceCode(prefix: string, now: Date = new Date()): string {
  const cleanPrefix = prefix
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 8);
  const ym = `${now.getUTCFullYear()}${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
  const rand = randomBytes(4).toString("hex").toUpperCase();
  return `${cleanPrefix || "REF"}-${ym}-${rand}`;
}

/** Normalize phone digits for duplicate comparison (keeps leading `+` if present). */
export function normalizePhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const hasPlus = trimmed.startsWith("+");
  const digits = trimmed.replace(/\D/g, "");
  if (!digits) return null;
  return hasPlus ? `+${digits}` : digits;
}

/** Normalize national ID (trim, uppercase, remove spaces/dashes). */
export function normalizeNationalId(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw.trim().toUpperCase().replace(/[\s-]+/g, "");
  return cleaned.length > 0 ? cleaned : null;
}
