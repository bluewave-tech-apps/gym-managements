import crypto from "node:crypto";
import { AppError, ErrorCodes } from "@/lib/errors";
import { getSupabaseAdmin } from "./admin";

export const MEMBER_AVATAR_BUCKET = "member-avatars";
export const MEMBER_DOCUMENT_BUCKET = "member-documents";
export const PAYMENT_PROOF_BUCKET = "payment-proofs";

export const AVATAR_MAX_BYTES = 5 * 1024 * 1024; // 5 MB
export const DOCUMENT_MAX_BYTES = 10 * 1024 * 1024; // 10 MB
export const PAYMENT_PROOF_MAX_BYTES = 10 * 1024 * 1024; // 10 MB

const ALLOWED_PAYMENT_PROOF_MIMES = new Map<string, string>([
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
  ["image/webp", "webp"],
  ["application/pdf", "pdf"],
]);

const ALLOWED_AVATAR_MIMES = new Map<string, string>([
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
  ["image/webp", "webp"],
]);

const ALLOWED_DOCUMENT_MIMES = new Map<string, string>([
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
  ["image/webp", "webp"],
  ["application/pdf", "pdf"],
  [
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "docx",
  ],
]);

const DANGEROUS_EXTENSIONS = new Set([
  "exe",
  "bat",
  "cmd",
  "sh",
  "ps1",
  "js",
  "mjs",
  "cjs",
  "ts",
  "php",
  "py",
  "rb",
  "pl",
  "dll",
  "so",
  "msi",
  "html",
  "htm",
  "svg",
  "xml",
  "jar",
]);

function matchesMagicBytes(mime: string, buf: Uint8Array): boolean {
  if (buf.length < 4) return false;
  switch (mime) {
    case "image/jpeg":
      return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    case "image/png":
      return (
        buf[0] === 0x89 &&
        buf[1] === 0x50 &&
        buf[2] === 0x4e &&
        buf[3] === 0x47
      );
    case "image/webp":
      return (
        buf.length >= 12 &&
        buf[0] === 0x52 &&
        buf[1] === 0x49 &&
        buf[2] === 0x46 &&
        buf[3] === 0x46 &&
        buf[8] === 0x57 &&
        buf[9] === 0x45 &&
        buf[10] === 0x42 &&
        buf[11] === 0x50
      );
    case "application/pdf":
      return (
        buf[0] === 0x25 &&
        buf[1] === 0x50 &&
        buf[2] === 0x44 &&
        buf[3] === 0x46
      );
    case "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
      // ZIP header (PK\x03\x04)
      return (
        buf[0] === 0x50 &&
        buf[1] === 0x4b &&
        buf[2] === 0x03 &&
        buf[3] === 0x04
      );
    default:
      return false;
  }
}

export function sanitizeOriginalFileName(raw: string): string {
  const base = raw.split(/[\\/]/).pop() ?? "file";
  const cleaned = base.replace(/[^a-zA-Z0-9._\-\u0600-\u06FF ]/g, "_").trim();
  return cleaned.length > 0 ? cleaned.slice(0, 120) : "file";
}

function assertSafeExtension(fileName: string): void {
  const parts = fileName.toLowerCase().split(".");
  if (parts.length > 1) {
    const ext = parts[parts.length - 1] ?? "";
    if (DANGEROUS_EXTENSIONS.has(ext)) {
      throw new AppError(
        ErrorCodes.VALIDATION,
        `File type .${ext} is not allowed for security reasons.`,
      );
    }
  }
}

export function decodeBase64File(base64Payload: string, maxBytes = 52_428_800): Uint8Array {
  const maxEncodedChars = Math.ceil((maxBytes * 4) / 3) + 128;
  if (base64Payload.length > maxEncodedChars + 256) {
    throw new AppError(ErrorCodes.VALIDATION, "Encoded file payload exceeds maximum allowed size.");
  }
  const stripped = base64Payload.includes(",")
    ? (base64Payload.split(",").pop() ?? "")
    : base64Payload;
  const cleaned = stripped.replace(/\s+/g, "");
  if (!cleaned) {
    throw new AppError(ErrorCodes.VALIDATION, "File content is empty.");
  }
  if (cleaned.length > maxEncodedChars) {
    throw new AppError(ErrorCodes.VALIDATION, "Encoded file payload exceeds maximum allowed size.");
  }
  const buffer = Buffer.from(cleaned, "base64");
  if (buffer.byteLength === 0) {
    throw new AppError(
      ErrorCodes.VALIDATION,
      "Invalid base64 file content.",
    );
  }
  if (buffer.byteLength > maxBytes) {
    throw new AppError(ErrorCodes.VALIDATION, "Decoded file exceeds maximum allowed size.");
  }
  return new Uint8Array(buffer);
}

export interface ValidatedUpload {
  safeFileName: string;
  extension: string;
  mimeType: string;
  bytes: Uint8Array;
}

export function validateMemberUpload(
  kind: "avatar" | "document",
  fileName: string,
  mimeType: string,
  bytes: Uint8Array,
): ValidatedUpload {
  const safeFileName = sanitizeOriginalFileName(fileName);
  assertSafeExtension(safeFileName);

  const normalizedMime = mimeType.trim().toLowerCase();
  const allowMap =
    kind === "avatar" ? ALLOWED_AVATAR_MIMES : ALLOWED_DOCUMENT_MIMES;
  const extension = allowMap.get(normalizedMime);

  if (!extension) {
    throw new AppError(
      ErrorCodes.VALIDATION,
      `Unsupported file format (${normalizedMime}).`,
    );
  }

  const maxBytes = kind === "avatar" ? AVATAR_MAX_BYTES : DOCUMENT_MAX_BYTES;
  if (bytes.byteLength === 0 || bytes.byteLength > maxBytes) {
    throw new AppError(
      ErrorCodes.VALIDATION,
      `File size must be between 1 byte and ${Math.round(maxBytes / (1024 * 1024))} MB.`,
    );
  }

  if (!matchesMagicBytes(normalizedMime, bytes)) {
    throw new AppError(
      ErrorCodes.VALIDATION,
      "File signature does not match the declared file type.",
    );
  }

  return { safeFileName, extension, mimeType: normalizedMime, bytes };
}

export function validatePaymentProofUpload(
  fileName: string,
  mimeType: string,
  bytes: Uint8Array,
): ValidatedUpload {
  const safeFileName = sanitizeOriginalFileName(fileName);
  assertSafeExtension(safeFileName);

  const normalizedMime = mimeType.trim().toLowerCase();
  const extension = ALLOWED_PAYMENT_PROOF_MIMES.get(normalizedMime);
  if (!extension) {
    throw new AppError(
      ErrorCodes.VALIDATION,
      `Unsupported proof file format (${normalizedMime}). Allowed: JPEG, PNG, WebP, PDF.`,
    );
  }
  if (bytes.byteLength === 0 || bytes.byteLength > PAYMENT_PROOF_MAX_BYTES) {
    throw new AppError(ErrorCodes.VALIDATION, "Proof file size must be between 1 byte and 10 MB.");
  }
  if (!matchesMagicBytes(normalizedMime, bytes)) {
    throw new AppError(
      ErrorCodes.VALIDATION,
      "Proof file signature does not match the declared file type.",
    );
  }
  return { safeFileName, extension, mimeType: normalizedMime, bytes };
}

export function buildPaymentProofPath(
  orgId: string,
  subscriptionId: string,
  extension: string,
): string {
  const safeOrg = orgId.replace(/[^a-f0-9-]/gi, "");
  const safeSub = subscriptionId.replace(/[^a-f0-9-]/gi, "");
  const safeExt = extension.replace(/[^a-z0-9]/gi, "").toLowerCase();
  return `${safeOrg}/${safeSub}/${crypto.randomUUID()}.${safeExt}`;
}

export function buildMemberObjectPath(
  orgId: string,
  memberId: string,
  extension: string,
): string {
  const safeOrg = orgId.replace(/[^a-f0-9-]/gi, "");
  const safeMember = memberId.replace(/[^a-f0-9-]/gi, "");
  const safeExt = extension.replace(/[^a-z0-9]/gi, "").toLowerCase();
  return `${safeOrg}/${safeMember}/${crypto.randomUUID()}.${safeExt}`;
}

type PrivateStorageBucket =
  | typeof MEMBER_AVATAR_BUCKET
  | typeof MEMBER_DOCUMENT_BUCKET
  | typeof PAYMENT_PROOF_BUCKET;

export async function uploadPrivateMemberFile(params: {
  bucket: PrivateStorageBucket;
  objectPath: string;
  bytes: Uint8Array;
  mimeType: string;
}): Promise<string> {
  const admin = getSupabaseAdmin();
  const { error } = await admin.storage
    .from(params.bucket)
    .upload(params.objectPath, params.bytes, {
      contentType: params.mimeType,
      upsert: false,
      cacheControl: "3600",
    });

  if (error) {
    throw new AppError(
      ErrorCodes.INTERNAL,
      "Failed to upload file to private storage.",
    );
  }
  return params.objectPath;
}

export async function createPrivateSignedUrl(
  bucket: PrivateStorageBucket,
  objectPath: string | null | undefined,
  expiresInSeconds = 300,
): Promise<string | null> {
  if (!objectPath) return null;
  const admin = getSupabaseAdmin();
  const { data, error } = await admin.storage
    .from(bucket)
    .createSignedUrl(objectPath, expiresInSeconds);

  if (error || !data?.signedUrl) {
    return null;
  }
  return data.signedUrl;
}

export async function removePrivateMemberFile(
  bucket: PrivateStorageBucket,
  objectPath: string,
): Promise<void> {
  const admin = getSupabaseAdmin();
  await admin.storage.from(bucket).remove([objectPath]);
}
