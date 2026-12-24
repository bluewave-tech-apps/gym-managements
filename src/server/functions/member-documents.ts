import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { AppError } from "@/lib/errors";
import { requireActiveSession } from "@/server/auth/authorization";
import { resolveActiveOrgId } from "@/server/auth/context";
import { getRequestMeta } from "@/server/auth/cookies";
import { getPrisma } from "@/server/db/client";
import { logAuditEvent, logSecurityEvent } from "@/server/lib/audit";
import { enforceRateLimitAsync, RATE_LIMITS } from "@/server/lib/rate-limit";
import { isoDateToUtcDate, toIsoDateString } from "@/server/memberships/dates";
import { assertCanAccessMember, hasAnyOrgPermission } from "@/server/members/scope";
import {
  buildMemberObjectPath,
  createPrivateSignedUrl,
  decodeBase64File,
  MEMBER_AVATAR_BUCKET,
  MEMBER_DOCUMENT_BUCKET,
  removePrivateMemberFile,
  uploadPrivateMemberFile,
  validateMemberUpload,
} from "@/server/supabase/storage";
import {
  memberAvatarUploadSchema,
  memberDeleteSubEntitySchema,
  memberDocumentUpdateSchema,
  memberDocumentUploadSchema,
} from "@/features/members/schemas-extended";

export const listMemberDocumentTypesFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid().optional() }).strict().parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    await enforceRateLimitAsync(`doc_access:${session.userId}`, RATE_LIMITS.documentAccess);
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const db = getPrisma();
    const rows = await db.member_document_types.findMany({
      where: {
        is_active: true,
        OR: [{ organization_id: null }, { organization_id: orgId }],
      },
      orderBy: [{ sort_order: "asc" }, { name_en: "asc" }],
    });
    return rows.map((t) => ({
      id: t.id,
      code: t.code,
      nameEn: t.name_en,
      nameAr: t.name_ar,
      isSensitive: t.is_sensitive,
    }));
  });

export const listMemberDocumentsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid().optional(), memberId: z.string().uuid() }).strict().parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    await enforceRateLimitAsync(`doc_access:${session.userId}`, RATE_LIMITS.documentAccess);
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await assertCanAccessMember(session, orgId, data.memberId);

    const allowed =
      session.isPlatformAdmin ||
      (await hasAnyOrgPermission(session, orgId, "members.view_documents"));
    if (!allowed) return [];

    const db = getPrisma();
    const rows = await db.member_documents.findMany({
      where: {
        organization_id: orgId,
        member_id: data.memberId,
        deleted_at: null,
      },
      include: {
        member_document_types: { select: { code: true, name_en: true, name_ar: true, is_sensitive: true } },
        app_users: { select: { full_name: true } },
      },
      orderBy: { uploaded_at: "desc" },
    });

    return rows.map((d) => ({
      id: d.id,
      documentTypeId: d.document_type_id,
      documentTypeCode: d.member_document_types.code,
      documentTypeNameEn: d.member_document_types.name_en,
      documentTypeNameAr: d.member_document_types.name_ar,
      isSensitive: d.member_document_types.is_sensitive,
      fileName: d.file_name,
      mimeType: d.mime_type,
      fileSize: Number(d.file_size),
      expiryDate: d.expiry_date ? toIsoDateString(d.expiry_date) : null,
      status: d.status,
      uploadedByName: d.app_users?.full_name ?? "System",
      uploadedAt: d.uploaded_at.toISOString(),
    }));
  });

export const uploadMemberDocumentFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => memberDocumentUploadSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    await enforceRateLimitAsync(`doc_access:${session.userId}`, RATE_LIMITS.documentAccess);
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await assertCanAccessMember(session, orgId, data.memberId);
    if (
      !session.isPlatformAdmin &&
      !(await hasAnyOrgPermission(session, orgId, "members.upload_documents"))
    ) {
      throw AppError.forbidden("Missing permission: members.upload_documents");
    }

    const rawBytes = decodeBase64File(data.base64Data);
    const validated = validateMemberUpload(
      "document",
      data.fileName,
      data.mimeType,
      rawBytes,
    );

    const objectPath = buildMemberObjectPath(
      orgId,
      data.memberId,
      validated.extension,
    );
    await uploadPrivateMemberFile({
      bucket: MEMBER_DOCUMENT_BUCKET,
      objectPath,
      bytes: validated.bytes,
      mimeType: validated.mimeType,
    });

    const db = getPrisma();
    const meta = getRequestMeta();
    try {
      const doc = await db.member_documents.create({
        data: {
          organization_id: orgId,
          member_id: data.memberId,
          document_type_id: data.documentTypeId,
          file_name: validated.safeFileName,
          file_path: objectPath,
          mime_type: validated.mimeType,
          file_size: validated.bytes.byteLength,
          expiry_date: data.expiryDate ? isoDateToUtcDate(data.expiryDate) : null,
          status: "active",
          uploaded_by: session.userId,
        },
      });
      await logAuditEvent({
        organizationId: orgId,
        actorUserId: session.userId,
        action: "member.document_uploaded",
        entityType: "member",
        entityId: data.memberId,
        changes: [
          {
            fieldName: "document",
            oldValue: null,
            newValue: validated.safeFileName,
          },
        ],
        ...meta,
      });
      return { id: doc.id, fileName: doc.file_name };
    } catch (err) {
      await removePrivateMemberFile(MEMBER_DOCUMENT_BUCKET, objectPath).catch(
        () => undefined,
      );
      throw err;
    }
  });

export const getMemberDocumentSignedUrlFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => memberDeleteSubEntitySchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    await enforceRateLimitAsync(`doc_access:${session.userId}`, RATE_LIMITS.documentAccess);
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await assertCanAccessMember(session, orgId, data.memberId);
    if (
      !session.isPlatformAdmin &&
      !(await hasAnyOrgPermission(session, orgId, "members.view_documents"))
    ) {
      throw AppError.forbidden("Missing permission: members.view_documents");
    }

    const db = getPrisma();
    const meta = getRequestMeta();
    const doc = await db.member_documents.findFirst({
      where: {
        id: data.id,
        organization_id: orgId,
        member_id: data.memberId,
        deleted_at: null,
      },
    });
    if (!doc) throw AppError.notFound("Document");

    const signedUrl = await createPrivateSignedUrl(
      MEMBER_DOCUMENT_BUCKET,
      doc.file_path,
      300,
    );
    if (!signedUrl) {
      throw AppError.internal("Could not generate download URL.");
    }

    await logSecurityEvent({
      organizationId: orgId,
      actorUserId: session.userId,
      eventType: "member_document_downloaded",
      severity: "info",
      metadata: {
        memberId: data.memberId,
        documentId: doc.id,
        fileName: doc.file_name,
      },
      ...meta,
    });

    return { signedUrl, fileName: doc.file_name, expiresInSeconds: 300 };
  });

export const updateMemberDocumentFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => memberDocumentUpdateSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    await enforceRateLimitAsync(`doc_access:${session.userId}`, RATE_LIMITS.documentAccess);
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await assertCanAccessMember(session, orgId, data.memberId);
    if (
      !session.isPlatformAdmin &&
      !(await hasAnyOrgPermission(session, orgId, "members.update_documents"))
    ) {
      throw AppError.forbidden("Missing permission: members.update_documents");
    }

    const db = getPrisma();
    const existing = await db.member_documents.findFirst({
      where: { id: data.documentId, organization_id: orgId, member_id: data.memberId, deleted_at: null },
    });
    if (!existing) throw AppError.notFound("Document");

    await db.member_documents.update({
      where: { id: existing.id },
      data: {
        document_type_id: data.documentTypeId ?? existing.document_type_id,
        expiry_date:
          data.expiryDate !== undefined
            ? data.expiryDate
              ? isoDateToUtcDate(data.expiryDate)
              : null
            : existing.expiry_date,
        status: data.status ?? existing.status,
      },
    });
    return { updated: true };
  });

export const deleteMemberDocumentFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => memberDeleteSubEntitySchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    await enforceRateLimitAsync(`doc_access:${session.userId}`, RATE_LIMITS.documentAccess);
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await assertCanAccessMember(session, orgId, data.memberId);
    if (
      !session.isPlatformAdmin &&
      !(await hasAnyOrgPermission(session, orgId, "members.delete_documents"))
    ) {
      throw AppError.forbidden("Missing permission: members.delete_documents");
    }

    const db = getPrisma();
    const meta = getRequestMeta();
    const existing = await db.member_documents.findFirst({
      where: { id: data.id, organization_id: orgId, member_id: data.memberId, deleted_at: null },
    });
    if (!existing) throw AppError.notFound("Document");

    await db.member_documents.update({
      where: { id: existing.id },
      data: { deleted_at: new Date(), status: "archived" },
    });
    await removePrivateMemberFile(
      MEMBER_DOCUMENT_BUCKET,
      existing.file_path,
    ).catch(() => undefined);

    await logAuditEvent({
      organizationId: orgId,
      actorUserId: session.userId,
      action: "member.document_deleted",
      entityType: "member",
      entityId: data.memberId,
      changes: [{ fieldName: "document", oldValue: existing.file_name, newValue: null }],
      ...meta,
    });
    return { deleted: true };
  });

export const uploadMemberAvatarFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => memberAvatarUploadSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    await enforceRateLimitAsync(`doc_access:${session.userId}`, RATE_LIMITS.documentAccess);
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await assertCanAccessMember(session, orgId, data.memberId);
    const canUpload =
      session.isPlatformAdmin ||
      (await hasAnyOrgPermission(session, orgId, "members.upload_documents")) ||
      (await hasAnyOrgPermission(session, orgId, "members.update"));
    if (!canUpload) {
      throw AppError.forbidden("Missing permission to upload member photo.");
    }

    const rawBytes = decodeBase64File(data.base64Data);
    const validated = validateMemberUpload(
      "avatar",
      data.fileName,
      data.mimeType,
      rawBytes,
    );
    const objectPath = buildMemberObjectPath(
      orgId,
      data.memberId,
      validated.extension,
    );

    await uploadPrivateMemberFile({
      bucket: MEMBER_AVATAR_BUCKET,
      objectPath,
      bytes: validated.bytes,
      mimeType: validated.mimeType,
    });

    const db = getPrisma();
    const member = await db.members.findFirst({
      where: { id: data.memberId, organization_id: orgId },
      select: { profile_image_path: true },
    });

    await db.members.update({
      where: { id: data.memberId },
      data: { profile_image_path: objectPath, updated_by: session.userId },
    });

    if (member?.profile_image_path) {
      await removePrivateMemberFile(
        MEMBER_AVATAR_BUCKET,
        member.profile_image_path,
      ).catch(() => undefined);
    }

    const signedUrl = await createPrivateSignedUrl(
      MEMBER_AVATAR_BUCKET,
      objectPath,
      600,
    );
    return { path: objectPath, signedUrl };
  });
