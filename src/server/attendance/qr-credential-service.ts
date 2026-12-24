import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { AppError } from "@/lib/errors";
import { getPrisma } from "@/server/db/client";
import { getServerEnv } from "@/server/env";
import { logAuditEvent, logSecurityEvent } from "@/server/lib/audit";
import { generateQrCredential, hashQrToken, isLikelyQrToken } from "@/server/memberships/codes";
import { publishAttendanceEvent } from "./realtime-service";
import type { Prisma } from "@/server/db/generated/prisma/client";

const DYNAMIC_PREFIX = "gmd_v1.";

export interface DynamicQrPayload {
  /** Key version */
  v: number;
  /** member_credentials.id (anchor record) */
  cid: string;
  /** members.id */
  mid: string;
  /** organization_id */
  oid: string;
  /** member_credentials.token_version (bumped on regenerate to revoke old signed tokens) */
  tv: number;
  /** Unique nonce for single-use replay prevention */
  jti: string;
  /** Issued-at epoch seconds */
  iat: number;
  /** Expiration epoch seconds */
  exp: number;
}

function getSigningKeyring(): { currentVersion: number; keys: Map<number, string> } {
  const env = getServerEnv();
  const keys = new Map<number, string>();
  const raw = env.QR_SIGNING_SECRET || (env.NODE_ENV !== "production" ? env.AUTH_SECRET : "");

  if (env.NODE_ENV === "production") {
    if (!raw || raw.length < 32) {
      throw new Error("QR_SIGNING_SECRET (>= 32 chars) must be configured in production.");
    }
    keys.set(env.QR_SIGNING_KEY_VERSION, raw);
  } else {
    keys.set(
      env.QR_SIGNING_KEY_VERSION,
      raw || "dev-only-insecure-qr-signing-secret-change-in-env-32bytes",
    );
  }

  // Optional previous secrets for zero-downtime rotation: "1:secretA,2:secretB"
  const prevRaw = env.QR_SIGNING_PREVIOUS_SECRETS?.trim();
  if (prevRaw) {
    for (const pair of prevRaw.split(",")) {
      const sep = pair.indexOf(":");
      if (sep <= 0) continue;
      const ver = Number.parseInt(pair.slice(0, sep).trim(), 10);
      const sec = pair.slice(sep + 1).trim();
      if (Number.isInteger(ver) && ver > 0 && sec.length >= 32 && !keys.has(ver)) {
        keys.set(ver, sec);
      }
    }
  }

  return { currentVersion: env.QR_SIGNING_KEY_VERSION, keys };
}

function getSigningSecret(): { secret: string; keyVersion: number } {
  const { currentVersion, keys } = getSigningKeyring();
  const secret = keys.get(currentVersion);
  if (!secret) throw new Error("QR_SIGNING_SECRET is missing for current key version.");
  return { secret, keyVersion: currentVersion };
}

function computeSignature(encodedPayload: string, secret: string): Buffer {
  return createHmac("sha256", secret).update(encodedPayload, "utf8").digest();
}

/**
 * Signs a zero-PII dynamic QR token using HMAC-SHA256.
 * Contains ONLY opaque IDs, version, nonce (jti), and timestamps.
 */
export function signDynamicQrToken(
  params: {
    credentialId: string;
    memberId: string;
    organizationId: string;
    tokenVersion: number;
    ttlSeconds: number;
    now?: Date;
  },
): { rawToken: string; payload: DynamicQrPayload; expiresAt: Date } {
  const { secret, keyVersion } = getSigningSecret();
  const nowSec = Math.floor((params.now ?? new Date()).getTime() / 1000);
  const ttl = Math.max(15, Math.min(600, Math.floor(params.ttlSeconds)));
  const jti = randomBytes(18).toString("base64url");

  const payload: DynamicQrPayload = {
    v: keyVersion,
    cid: params.credentialId,
    mid: params.memberId,
    oid: params.organizationId,
    tv: params.tokenVersion,
    jti,
    iat: nowSec,
    exp: nowSec + ttl,
  };

  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = computeSignature(encoded, secret).toString("base64url");
  return {
    rawToken: `${DYNAMIC_PREFIX}${encoded}.${sig}`,
    payload,
    expiresAt: new Date(payload.exp * 1000),
  };
}

export function isDynamicQrToken(rawToken: string): boolean {
  return rawToken.trim().startsWith(DYNAMIC_PREFIX);
}

export interface DynamicVerifyResult {
  valid: boolean;
  reason?: "invalid_format" | "bad_signature" | "expired";
  payload?: DynamicQrPayload;
}

export function verifyDynamicQrToken(rawToken: string, now: Date = new Date()): DynamicVerifyResult {
  const trimmed = rawToken.trim();
  if (!trimmed.startsWith(DYNAMIC_PREFIX)) {
    return { valid: false, reason: "invalid_format" };
  }

  const body = trimmed.slice(DYNAMIC_PREFIX.length);
  const parts = body.split(".");
  if (parts.length !== 2) {
    return { valid: false, reason: "invalid_format" };
  }
  const [encodedPayload, encodedSig] = parts;
  if (!encodedPayload || !encodedSig) {
    return { valid: false, reason: "invalid_format" };
  }

  const { keys } = getSigningKeyring();
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(encodedPayload, "base64url").toString("utf8"));
  } catch {
    return { valid: false, reason: "invalid_format" };
  }

  if (!parsed || typeof parsed !== "object") {
    return { valid: false, reason: "invalid_format" };
  }
  const p = parsed as Partial<DynamicQrPayload>;
  if (
    typeof p.v !== "number" ||
    typeof p.cid !== "string" ||
    typeof p.mid !== "string" ||
    typeof p.oid !== "string" ||
    typeof p.tv !== "number" ||
    typeof p.jti !== "string" ||
    typeof p.iat !== "number" ||
    typeof p.exp !== "number" ||
    p.jti.length < 16
  ) {
    return { valid: false, reason: "invalid_format" };
  }

  const secret = keys.get(p.v);
  if (!secret) {
    return { valid: false, reason: "bad_signature" };
  }
  const expected = computeSignature(encodedPayload, secret);
  let supplied: Buffer;
  try {
    supplied = Buffer.from(encodedSig, "base64url");
  } catch {
    return { valid: false, reason: "bad_signature" };
  }
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
    return { valid: false, reason: "bad_signature" };
  }

  const nowSec = Math.floor(now.getTime() / 1000);
  if (nowSec > p.exp) {
    return { valid: false, reason: "expired", payload: p as DynamicQrPayload };
  }

  return { valid: true, payload: p as DynamicQrPayload };
}

/**
 * Resolves a scanned QR token (dynamic HMAC or static SHA-256 hash) against PostgreSQL.
 * Checks authenticity, active status, expiration, and dynamic token_version.
 */
export async function resolveQrCredential(
  tx: Prisma.TransactionClient,
  orgId: string,
  rawToken: string,
  now: Date = new Date(),
): Promise<{
  mode: "static" | "dynamic" | "unknown";
  credentialId: string | null;
  memberId: string | null;
  status: "active" | "revoked" | null;
  expired: boolean;
  found: boolean;
  dynamicJti: string | null;
  dynamicExpiresAt: Date | null;
  badFormatOrSig: boolean;
}> {
  const trimmed = rawToken.trim();

  if (isDynamicQrToken(trimmed)) {
    const verified = verifyDynamicQrToken(trimmed, now);
    if (!verified.valid || !verified.payload) {
      if (verified.reason === "expired" && verified.payload && verified.payload.oid === orgId) {
        return {
          mode: "dynamic",
          credentialId: verified.payload.cid,
          memberId: verified.payload.mid,
          status: "active",
          expired: true,
          found: true,
          dynamicJti: verified.payload.jti,
          dynamicExpiresAt: new Date(verified.payload.exp * 1000),
          badFormatOrSig: false,
        };
      }
      return {
        mode: "dynamic",
        credentialId: null,
        memberId: null,
        status: null,
        expired: false,
        found: false,
        dynamicJti: null,
        dynamicExpiresAt: null,
        badFormatOrSig: true,
      };
    }

    const p = verified.payload;
    if (p.oid !== orgId) {
      return {
        mode: "dynamic",
        credentialId: null,
        memberId: null,
        status: null,
        expired: false,
        found: false,
        dynamicJti: null,
        dynamicExpiresAt: null,
        badFormatOrSig: true,
      };
    }

    const anchor = await tx.member_credentials.findFirst({
      where: { id: p.cid, organization_id: orgId, member_id: p.mid, credential_mode: "dynamic" },
      select: { id: true, member_id: true, status: true, token_version: true, expires_at: true },
    });
    if (!anchor) {
      return {
        mode: "dynamic",
        credentialId: null,
        memberId: null,
        status: null,
        expired: false,
        found: false,
        dynamicJti: null,
        dynamicExpiresAt: null,
        badFormatOrSig: false,
      };
    }

    // Regenerating bumps token_version -> treat older signed tokens as revoked!
    const versionValid = anchor.token_version === p.tv;
    const isRevoked = anchor.status !== "active" || !versionValid;
    const isExpired = Boolean(anchor.expires_at && anchor.expires_at <= now);

    return {
      mode: "dynamic",
      credentialId: anchor.id,
      memberId: anchor.member_id,
      status: isRevoked ? "revoked" : "active",
      expired: isExpired,
      found: true,
      dynamicJti: p.jti,
      dynamicExpiresAt: new Date(p.exp * 1000),
      badFormatOrSig: false,
    };
  }

  // Static opaque bearer token path (`gml_...`)
  if (!isLikelyQrToken(trimmed)) {
    return {
      mode: "unknown",
      credentialId: null,
      memberId: null,
      status: null,
      expired: false,
      found: false,
      dynamicJti: null,
      dynamicExpiresAt: null,
      badFormatOrSig: true,
    };
  }

  const tokenHash = hashQrToken(trimmed);
  const cred = await tx.member_credentials.findFirst({
    where: { organization_id: orgId, token_hash: tokenHash, credential_mode: "static" },
    select: { id: true, member_id: true, status: true, expires_at: true },
  });
  if (!cred) {
    return {
      mode: "static",
      credentialId: null,
      memberId: null,
      status: null,
      expired: false,
      found: false,
      dynamicJti: null,
      dynamicExpiresAt: null,
      badFormatOrSig: false,
    };
  }

  return {
    mode: "static",
    credentialId: cred.id,
    memberId: cred.member_id,
    status: cred.status as "active" | "revoked",
    expired: Boolean(cred.expires_at && cred.expires_at <= now),
    found: true,
    dynamicJti: null,
    dynamicExpiresAt: null,
    badFormatOrSig: false,
  };
}

/**
 * Atomic single-use replay prevention for dynamic QR JTIs.
 * Returns true if freshly redeemed, false if already redeemed (replay attack!).
 */
export async function consumeDynamicQrJti(
  tx: Prisma.TransactionClient,
  params: {
    organizationId: string;
    credentialId: string;
    memberId: string;
    jti: string;
    branchId: string | null;
    expiresAt: Date;
  },
): Promise<boolean> {
  const inserted = await tx.$queryRaw<Array<{ id: string }>>`
    INSERT INTO public.qr_token_redemptions (organization_id, credential_id, member_id, jti, branch_id, expires_at)
    VALUES (${params.organizationId}::uuid, ${params.credentialId}::uuid, ${params.memberId}::uuid, ${params.jti}, ${params.branchId}::uuid, ${params.expiresAt})
    ON CONFLICT (organization_id, jti) DO NOTHING
    RETURNING id
  `;
  return inserted.length > 0;
}

export interface IssuedQrResult {
  credentialId: string;
  credentialMode: "static" | "dynamic";
  credentialPrefix: string;
  rawToken: string;
  issuedAt: string;
  expiresAt: string | null;
  ttlSeconds: number | null;
  tokenVersion: number;
}

/**
 * Issues a Static QR (physical card) or Dynamic QR (short-lived HMAC-signed token).
 * Raw tokens are returned once (or re-signed for dynamic) and NEVER persisted.
 */
export async function issueMemberQr(params: {
  organizationId: string;
  memberId: string;
  credentialMode: "static" | "dynamic";
  actorUserId: string;
  ttlSeconds?: number;
  expiresAt?: string | null;
  reason?: string;
  defaultDynamicTtlSeconds?: number;
  requestMeta?: { ipAddress?: string | null; userAgent?: string | null; requestId?: string | null };
}): Promise<IssuedQrResult> {
  const prisma = getPrisma();
  const member = await prisma.members.findFirst({
    where: { id: params.memberId, organization_id: params.organizationId },
    select: { id: true, registration_branch_id: true },
  });
  if (!member) throw AppError.notFound("Member");

  if (params.credentialMode === "dynamic") {
    const ttl = params.ttlSeconds ?? params.defaultDynamicTtlSeconds ?? 60;
    return prisma.$transaction(async (tx) => {
      // Reuse existing active dynamic anchor if present (so we can rapidly mint fresh 60s tokens without revoking DB rows each minute!)
      let anchor = await tx.member_credentials.findFirst({
        where: {
          organization_id: params.organizationId,
          member_id: member.id,
          credential_type: "qr",
          credential_mode: "dynamic",
          status: "active",
        },
      });

      if (!anchor) {
        const placeholder = generateQrCredential();
        anchor = await tx.member_credentials.create({
          data: {
            organization_id: params.organizationId,
            member_id: member.id,
            credential_type: "qr",
            credential_mode: "dynamic",
            credential_prefix: "gmd_v1",
            token_hash: placeholder.tokenHash,
            status: "active",
            token_version: 1,
            issued_by: params.actorUserId,
          },
        });

        await logSecurityEvent(
          {
            organizationId: params.organizationId,
            branchId: member.registration_branch_id,
            actorUserId: params.actorUserId,
            eventType: "qr_credential_issued",
            severity: "info",
            metadata: { memberId: member.id, credentialId: anchor.id, mode: "dynamic" },
            ...params.requestMeta,
          },
          { db: tx },
        );
      }

      const signed = signDynamicQrToken({
        credentialId: anchor.id,
        memberId: member.id,
        organizationId: params.organizationId,
        tokenVersion: anchor.token_version,
        ttlSeconds: ttl,
      });

      return {
        credentialId: anchor.id,
        credentialMode: "dynamic",
        credentialPrefix: "gmd_v1",
        rawToken: signed.rawToken,
        issuedAt: anchor.issued_at.toISOString(),
        expiresAt: signed.expiresAt.toISOString(),
        ttlSeconds: ttl,
        tokenVersion: anchor.token_version,
      };
    });
  }

  // Static QR: atomically revoke any prior active static QR and insert a new hashed opaque token.
  const qr = generateQrCredential();
  const expiresAtDate = params.expiresAt ? new Date(params.expiresAt) : null;

  return prisma.$transaction(async (tx) => {
    await tx.member_credentials.updateMany({
      where: {
        organization_id: params.organizationId,
        member_id: member.id,
        credential_type: "qr",
        credential_mode: "static",
        status: "active",
      },
      data: {
        status: "revoked",
        revoked_by: params.actorUserId,
        revoked_at: new Date(),
        revocation_reason: params.reason ?? "Rotated for new static QR credential",
      },
    });

    const created = await tx.member_credentials.create({
      data: {
        organization_id: params.organizationId,
        member_id: member.id,
        credential_type: "qr",
        credential_mode: "static",
        credential_prefix: qr.credentialPrefix,
        token_hash: qr.tokenHash,
        status: "active",
        expires_at: expiresAtDate,
        issued_by: params.actorUserId,
      },
    });

    await logSecurityEvent(
      {
        organizationId: params.organizationId,
        branchId: member.registration_branch_id,
        actorUserId: params.actorUserId,
        eventType: "qr_credential_issued",
        severity: "info",
        metadata: {
          memberId: member.id,
          credentialId: created.id,
          credentialPrefix: qr.credentialPrefix,
          mode: "static",
        },
        ...params.requestMeta,
      },
      { db: tx },
    );

    await logAuditEvent(
      {
        organizationId: params.organizationId,
        branchId: member.registration_branch_id,
        actorUserId: params.actorUserId,
        action: "qr_credential.issued",
        entityType: "member_credential",
        entityId: created.id,
        ...params.requestMeta,
      },
      tx,
    );

    return {
      credentialId: created.id,
      credentialMode: "static",
      credentialPrefix: created.credential_prefix,
      rawToken: qr.rawToken,
      issuedAt: created.issued_at.toISOString(),
      expiresAt: created.expires_at?.toISOString() ?? null,
      ttlSeconds: null,
      tokenVersion: created.token_version,
    };
  });
}

export async function listMemberQrCredentials(orgId: string, memberId: string) {
  const prisma = getPrisma();
  const rows = await prisma.member_credentials.findMany({
    where: { organization_id: orgId, member_id: memberId },
    select: {
      id: true,
      credential_type: true,
      credential_mode: true,
      credential_prefix: true,
      status: true,
      token_version: true,
      issued_at: true,
      expires_at: true,
      last_used_at: true,
      revoked_at: true,
      revocation_reason: true,
      app_users_member_credentials_issued_byToapp_users: { select: { full_name: true } },
      app_users_member_credentials_revoked_byToapp_users: { select: { full_name: true } },
    },
    orderBy: [{ status: "asc" }, { issued_at: "desc" }],
  });

  return rows.map((r) => ({
    id: r.id,
    credentialType: r.credential_type,
    credentialMode: r.credential_mode as "static" | "dynamic",
    credentialPrefix: r.credential_prefix,
    status: r.status as "active" | "revoked",
    tokenVersion: r.token_version,
    issuedAt: r.issued_at.toISOString(),
    expiresAt: r.expires_at?.toISOString() ?? null,
    lastUsedAt: r.last_used_at?.toISOString() ?? null,
    revokedAt: r.revoked_at?.toISOString() ?? null,
    revocationReason: r.revocation_reason,
    issuedByName: r.app_users_member_credentials_issued_byToapp_users?.full_name ?? null,
    revokedByName: r.app_users_member_credentials_revoked_byToapp_users?.full_name ?? null,
  }));
}

export async function revokeQrCredentialById(params: {
  organizationId: string;
  credentialId: string;
  actorUserId: string;
  reason?: string;
  requestMeta?: { ipAddress?: string | null; userAgent?: string | null; requestId?: string | null };
}) {
  const prisma = getPrisma();
  const existing = await prisma.member_credentials.findFirst({
    where: { id: params.credentialId, organization_id: params.organizationId },
    include: { members: { select: { registration_branch_id: true } } },
  });
  if (!existing) throw AppError.notFound("QR credential");
  if (existing.status === "revoked") return { ok: true, alreadyRevoked: true, memberId: existing.member_id };

  const branchId = existing.members.registration_branch_id;

  await prisma.$transaction(async (tx) => {
    await tx.member_credentials.update({
      where: { id: existing.id },
      data: {
        status: "revoked",
        revoked_by: params.actorUserId,
        revoked_at: new Date(),
        revocation_reason: params.reason ?? "Revoked by staff",
      },
    });

    await logSecurityEvent(
      {
        organizationId: params.organizationId,
        branchId,
        actorUserId: params.actorUserId,
        eventType: "qr_credential_revoked",
        severity: "medium",
        metadata: {
          memberId: existing.member_id,
          credentialId: existing.id,
          mode: existing.credential_mode,
          reason: params.reason ?? "Revoked by staff",
        },
        ...params.requestMeta,
      },
      { db: tx },
    );

    await logAuditEvent(
      {
        organizationId: params.organizationId,
        branchId,
        actorUserId: params.actorUserId,
        action: "qr_credential.revoked",
        entityType: "member_credential",
        entityId: existing.id,
        ...params.requestMeta,
      },
      tx,
    );
  });

  if (branchId) {
    void publishAttendanceEvent({
      event: "qr_credential.revoked",
      organizationId: params.organizationId,
      branchId,
      entityId: existing.id,
      serverTimestamp: new Date().toISOString(),
    });
  }

  return { ok: true, alreadyRevoked: false, memberId: existing.member_id };
}

export async function regenerateQrCredentialById(params: {
  organizationId: string;
  credentialId: string;
  actorUserId: string;
  ttlSeconds?: number;
  reason?: string;
  requestMeta?: { ipAddress?: string | null; userAgent?: string | null; requestId?: string | null };
}): Promise<IssuedQrResult> {
  const prisma = getPrisma();
  const existing = await prisma.member_credentials.findFirst({
    where: { id: params.credentialId, organization_id: params.organizationId },
    include: { members: { select: { registration_branch_id: true } } },
  });
  if (!existing) throw AppError.notFound("QR credential");

  const branchId = existing.members.registration_branch_id;

  if (existing.credential_mode === "dynamic") {
    const ttl = params.ttlSeconds ?? 60;
    return prisma.$transaction(async (tx) => {
      const updated = await tx.member_credentials.update({
        where: { id: existing.id },
        data: {
          status: "active",
          token_version: { increment: 1 },
          revoked_at: null,
          revoked_by: null,
          revocation_reason: null,
          issued_at: new Date(),
          issued_by: params.actorUserId,
        },
      });

      await logSecurityEvent(
        {
          organizationId: params.organizationId,
          branchId,
          actorUserId: params.actorUserId,
          eventType: "qr_credential_regenerated",
          severity: "info",
          metadata: {
            memberId: existing.member_id,
            credentialId: updated.id,
            mode: "dynamic",
            newVersion: updated.token_version,
          },
          ...params.requestMeta,
        },
        { db: tx },
      );

      await logAuditEvent(
        {
          organizationId: params.organizationId,
          branchId,
          actorUserId: params.actorUserId,
          action: "qr_credential.regenerated",
          entityType: "member_credential",
          entityId: updated.id,
          ...params.requestMeta,
        },
        tx,
      );

      const signed = signDynamicQrToken({
        credentialId: updated.id,
        memberId: existing.member_id,
        organizationId: params.organizationId,
        tokenVersion: updated.token_version,
        ttlSeconds: ttl,
      });

      return {
        credentialId: updated.id,
        credentialMode: "dynamic",
        credentialPrefix: "gmd_v1",
        rawToken: signed.rawToken,
        issuedAt: updated.issued_at.toISOString(),
        expiresAt: signed.expiresAt.toISOString(),
        ttlSeconds: ttl,
        tokenVersion: updated.token_version,
      };
    });
  }

  return issueMemberQr({
    organizationId: params.organizationId,
    memberId: existing.member_id,
    credentialMode: "static",
    actorUserId: params.actorUserId,
    reason: params.reason ?? "Regenerated by staff",
    requestMeta: params.requestMeta,
  });
}
