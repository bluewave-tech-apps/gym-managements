import crypto from "node:crypto";
import { AppError, ErrorCodes } from "@/lib/errors";
import { getSupabaseAdmin } from "@/server/supabase/admin";
import { decodeBase64File, sanitizeOriginalFileName } from "@/server/supabase/storage";

export const EXERCISE_MEDIA_BUCKET = "exercise-media";
export const EXERCISE_IMAGE_MAX_BYTES = 10 * 1024 * 1024; // 10 MB
export const EXERCISE_VIDEO_MAX_BYTES = 50 * 1024 * 1024; // 50 MB

const ALLOWED_MEDIA_MIMES = new Map<string, { ext: string; kind: "image" | "video" }>([
  ["image/jpeg", { ext: "jpg", kind: "image" }],
  ["image/png", { ext: "png", kind: "image" }],
  ["image/webp", { ext: "webp", kind: "image" }],
  ["video/mp4", { ext: "mp4", kind: "video" }],
  ["video/webm", { ext: "webm", kind: "video" }],
]);

function matchesExerciseMediaMagicBytes(mime: string, buf: Uint8Array): boolean {
  if (buf.length < 12) return false;
  switch (mime) {
    case "image/jpeg":
      return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    case "image/png":
      return buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
    case "image/webp":
      return (
        buf[0] === 0x52 &&
        buf[1] === 0x49 &&
        buf[2] === 0x46 &&
        buf[3] === 0x46 &&
        buf[8] === 0x57 &&
        buf[9] === 0x45 &&
        buf[10] === 0x42 &&
        buf[11] === 0x50
      );
    case "video/mp4":
      // ISO BMFF: 'ftyp' at bytes 4..7
      return buf[4] === 0x66 && buf[5] === 0x74 && buf[6] === 0x79 && buf[7] === 0x70;
    case "video/webm":
      // Matroska EBML header: 1A 45 DF A3
      return buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3;
    default:
      return false;
  }
}

export async function uploadExerciseMedia(params: {
  scopePrefix: string; // organizationId or "global"
  exerciseId: string;
  fileName: string;
  mimeType: string;
  base64Content: string;
}): Promise<{ path: string; kind: "image" | "video" }> {
  const safeName = sanitizeOriginalFileName(params.fileName);
  const spec = ALLOWED_MEDIA_MIMES.get(params.mimeType);
  if (!spec) {
    throw new AppError(
      ErrorCodes.VALIDATION,
      `Unsupported media type "${params.mimeType}". Allowed: jpeg, png, webp, mp4, webm.`,
    );
  }
  const bytes = decodeBase64File(params.base64Content);
  const maxBytes = spec.kind === "image" ? EXERCISE_IMAGE_MAX_BYTES : EXERCISE_VIDEO_MAX_BYTES;
  if (bytes.byteLength > maxBytes) {
    throw new AppError(
      ErrorCodes.VALIDATION,
      `File exceeds maximum allowed size (${Math.round(maxBytes / (1024 * 1024))} MB).`,
    );
  }
  if (!matchesExerciseMediaMagicBytes(params.mimeType, bytes)) {
    throw new AppError(
      ErrorCodes.VALIDATION,
      `Uploaded file content does not match declared MIME type (${params.mimeType}).`,
    );
  }

  const path = `${params.scopePrefix}/${params.exerciseId}/${crypto.randomUUID()}.${spec.ext}`;
  const supabase = getSupabaseAdmin();
  const { error } = await supabase.storage.from(EXERCISE_MEDIA_BUCKET).upload(path, bytes, {
    contentType: params.mimeType,
    upsert: false,
    cacheControl: "3600",
  });
  if (error) {
    throw new AppError(ErrorCodes.INTERNAL, `Failed to upload exercise media "${safeName}".`);
  }
  return { path, kind: spec.kind };
}

export async function getExerciseMediaSignedUrl(
  path: string | null | undefined,
  expiresInSeconds = 300,
): Promise<string | null> {
  if (!path) return null;
  try {
    const { data, error } = await getSupabaseAdmin()
      .storage.from(EXERCISE_MEDIA_BUCKET)
      .createSignedUrl(path, expiresInSeconds);
    if (error || !data?.signedUrl) return null;
    return data.signedUrl;
  } catch {
    return null;
  }
}
