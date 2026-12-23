import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { AppError } from "@/lib/errors";
import { requireActiveSession } from "@/server/auth/authorization";
import { resolveActiveOrgId } from "@/server/auth/context";
import { getRequestMeta } from "@/server/auth/cookies";
import { getPrisma } from "@/server/db/client";
import type { Prisma } from "@/server/db/generated/prisma/client";
import { logAuditEvent, logSecurityEvent } from "@/server/lib/audit";
import { normalizeNationalId, normalizePhone, generateQrCredential } from "@/server/memberships/codes";
import { isoDateToUtcDate, toIsoDateString } from "@/server/memberships/dates";
import { allocateNextMemberCode } from "@/server/members/code-generator";
import { evaluateDuplicates } from "@/server/members/duplicates";
import {
  generateCsvExport,
  generateXlsxExportBase64,
  parseImportFile,
} from "@/server/members/import-export";
import { isMinorMember, maskEmail, maskNationalId, maskPhone } from "@/server/members/masking";
import { mergeMembersTx } from "@/server/members/merge";
import {
  buildMemberScopeWhere,
  hasAnyOrgPermission,
  resolveMemberBranchScope,
} from "@/server/members/scope";
import {
  buildMemberObjectPath,
  decodeBase64File,
  MEMBER_AVATAR_BUCKET,
  uploadPrivateMemberFile,
  validateMemberUpload,
} from "@/server/supabase/storage";
import {
  memberDuplicateCheckSchema,
  memberExportSchema,
  memberImportExecuteSchema,
  memberImportPreviewSchema,
  memberSelfUpdateSchema,
  mergeMembersSchema,
  wizardRegisterMemberSchema,
} from "@/features/members/schemas-extended";

async function getSettings(orgId: string) {
  const db = getPrisma();
  const s = await db.membership_settings.findUnique({ where: { organization_id: orgId } });
  return s ?? db.membership_settings.create({ data: { organization_id: orgId } });
}

// ---------- Live Duplicate Check ----------
export const checkMemberDuplicatesFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => memberDuplicateCheckSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const canCheck =
      session.isPlatformAdmin ||
      (await hasAnyOrgPermission(session, orgId, "members.create")) ||
      (await hasAnyOrgPermission(session, orgId, "members.update")) ||
      (await hasAnyOrgPermission(session, orgId, "members.merge"));
    if (!canCheck) throw AppError.forbidden("Missing permission to check member duplicates.");

    const db = getPrisma();
    const settings = await getSettings(orgId);
    const normPhone = normalizePhone(data.primaryPhone);
    const normNatId = normalizeNationalId(data.nationalId);
    const normEmail = data.email?.trim().toLowerCase() || null;
    const normFirst = data.firstName.trim();
    const normLast = data.lastName.trim();

    const orClauses: Prisma.membersWhereInput[] = [];
    if (normNatId) orClauses.push({ national_id: normNatId });
    if (normPhone) orClauses.push({ primary_phone: normPhone });
    if (normEmail) orClauses.push({ email: { equals: normEmail, mode: "insensitive" } });
    if (data.dateOfBirth && normFirst && normLast) {
      orClauses.push({
        AND: [
          { first_name: { equals: normFirst, mode: "insensitive" } },
          { last_name: { equals: normLast, mode: "insensitive" } },
          { date_of_birth: isoDateToUtcDate(data.dateOfBirth) },
        ],
      });
    }

    if (orClauses.length === 0) {
      return { outcome: "none" as const, hasBlockingMatch: false, matches: [] };
    }

    const candidates = await db.members.findMany({
      where: {
        organization_id: orgId,
        status: { not: "archived" },
        ...(data.excludeMemberId ? { id: { not: data.excludeMemberId } } : {}),
        OR: orClauses,
      },
      select: {
        id: true,
        member_number: true,
        first_name: true,
        last_name: true,
        primary_phone: true,
        email: true,
        national_id: true,
        date_of_birth: true,
        status: true,
      },
      take: 25,
    });

    return evaluateDuplicates(
      {
        excludeMemberId: data.excludeMemberId,
        firstName: data.firstName,
        lastName: data.lastName,
        dateOfBirth: data.dateOfBirth,
        primaryPhone: data.primaryPhone,
        email: data.email,
        nationalId: data.nationalId,
      },
      candidates.map((c) => ({
        id: c.id,
        memberNumber: c.member_number,
        firstName: c.first_name,
        lastName: c.last_name,
        primaryPhone: c.primary_phone,
        email: c.email,
        nationalId: c.national_id,
        dateOfBirth: c.date_of_birth ? toIsoDateString(c.date_of_birth) : null,
        status: c.status,
      })),
      {
        duplicateDetectionEnabled: settings.duplicate_detection_enabled,
        allowSharedPhones: settings.allow_shared_phones,
        duplicatePhonePolicy: settings.duplicate_phone_policy as "allow" | "warn" | "block",
        duplicateNationalIdPolicy: settings.duplicate_national_id_policy as "allow" | "warn" | "block",
      },
    );
  });

// ---------- 5-Step Wizard Registration ----------
export const wizardRegisterMemberFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => wizardRegisterMemberSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    if (
      !session.isPlatformAdmin &&
      !(await hasAnyOrgPermission(session, orgId, "members.create"))
    ) {
      throw AppError.forbidden("Missing permission: members.create");
    }

    const db = getPrisma();
    const meta = getRequestMeta();
    const settings = await getSettings(orgId);

    // Branch validation (prevent cross-company FK)
    const regBranch = await db.branches.findFirst({
      where: { id: data.registrationBranchId, organization_id: orgId, status: "active" },
      select: { id: true },
    });
    if (!regBranch) throw AppError.notFound("Active registration branch");

    if (data.preferredBranchId) {
      const prefBranch = await db.branches.findFirst({
        where: { id: data.preferredBranchId, organization_id: orgId },
        select: { id: true },
      });
      if (!prefBranch) throw AppError.notFound("Preferred branch");
    }

    // Settings-driven validations
    if (settings.require_date_of_birth && !data.dateOfBirth) {
      throw AppError.validation("Date of birth is required by organization policy.");
    }
    if (settings.require_national_id && !data.nationalId) {
      throw AppError.validation("National ID is required by organization policy.");
    }
    if (settings.require_profile_photo && !data.avatarUpload) {
      throw AppError.validation("Profile photo is required by organization policy.");
    }
    if (settings.privacy_consent_required && !data.consents.privacyAccepted) {
      throw AppError.validation("Privacy consent is required by organization policy.");
    }
    if (settings.member_agreement_required && !data.consents.memberAgreementAccepted) {
      throw AppError.validation("Member agreement acceptance is required by organization policy.");
    }
    if (
      settings.guardian_required_for_minors &&
      isMinorMember(data.dateOfBirth, settings.minor_age_threshold) &&
      !data.guardian
    ) {
      throw AppError.validation(
        `Guardian information is required for members under age ${settings.minor_age_threshold}.`,
      );
    }

    // Duplicate detection
    const primaryPhone = normalizePhone(data.primaryPhone);
    const altPhone = normalizePhone(data.alternativePhone);
    const whatsappPhone = normalizePhone(data.whatsappPhone);
    const nationalId = normalizeNationalId(data.nationalId);

    const dupOr: Prisma.membersWhereInput[] = [];
    if (nationalId) dupOr.push({ national_id: nationalId });
    if (primaryPhone) dupOr.push({ primary_phone: primaryPhone });
    if (data.email) dupOr.push({ email: { equals: data.email, mode: "insensitive" } });
    if (data.dateOfBirth) {
      dupOr.push({
        AND: [
          { first_name: { equals: data.firstName, mode: "insensitive" } },
          { last_name: { equals: data.lastName, mode: "insensitive" } },
          { date_of_birth: isoDateToUtcDate(data.dateOfBirth) },
        ],
      });
    }

    const candidates = dupOr.length
      ? await db.members.findMany({
          where: { organization_id: orgId, status: { not: "archived" }, OR: dupOr },
          select: {
            id: true,
            member_number: true,
            first_name: true,
            last_name: true,
            primary_phone: true,
            email: true,
            national_id: true,
            date_of_birth: true,
            status: true,
          },
          take: 25,
        })
      : [];

    const dupEval = evaluateDuplicates(
      {
        firstName: data.firstName,
        lastName: data.lastName,
        dateOfBirth: data.dateOfBirth,
        primaryPhone,
        email: data.email,
        nationalId,
      },
      candidates.map((c) => ({
        id: c.id,
        memberNumber: c.member_number,
        firstName: c.first_name,
        lastName: c.last_name,
        primaryPhone: c.primary_phone,
        email: c.email,
        nationalId: c.national_id,
        dateOfBirth: c.date_of_birth ? toIsoDateString(c.date_of_birth) : null,
        status: c.status,
      })),
      {
        duplicateDetectionEnabled: settings.duplicate_detection_enabled,
        allowSharedPhones: settings.allow_shared_phones,
        duplicatePhonePolicy: settings.duplicate_phone_policy as "allow" | "warn" | "block",
        duplicateNationalIdPolicy: settings.duplicate_national_id_policy as "allow" | "warn" | "block",
      },
    );

    if (dupEval.hasBlockingMatch) {
      if (!data.confirmDuplicateOverride) {
        return { created: false as const, duplicateResult: dupEval, memberId: null, memberNumber: null, issuedQrToken: null };
      }
      if (
        !session.isPlatformAdmin &&
        !(await hasAnyOrgPermission(session, orgId, "members.override_duplicate"))
      ) {
        throw AppError.forbidden(
          "An exact duplicate was detected. Overriding requires members.override_duplicate permission.",
        );
      }
      if (!data.duplicateOverrideReason || data.duplicateOverrideReason.trim().length < 5) {
        throw AppError.validation("A reason (at least 5 characters) is required to override a duplicate match.");
      }
    } else if (dupEval.matches.length > 0 && !data.confirmDuplicateOverride) {
      return { created: false as const, duplicateResult: dupEval, memberId: null, memberNumber: null, issuedQrToken: null };
    }

    // Validate avatar before transaction (upload happens after member id is known)
    let validatedAvatar: ReturnType<typeof validateMemberUpload> | null = null;
    if (data.avatarUpload) {
      const bytes = decodeBase64File(data.avatarUpload.base64Data);
      validatedAvatar = validateMemberUpload(
        "avatar",
        data.avatarUpload.fileName,
        data.avatarUpload.mimeType,
        bytes,
      );
    }

    const shouldIssueQr = data.issueQrCredential ?? settings.qr_auto_issue_on_member_create;
    const qr = shouldIssueQr ? generateQrCredential() : null;
    const initialStatus = settings.require_verified_account_for_active_member ? "pending" : "active";

    const created = await db.$transaction(async (tx) => {
      const memberNumber =
        !settings.auto_generate_member_code && data.memberNumber
          ? data.memberNumber.trim()
          : data.memberNumber?.trim() || (await allocateNextMemberCode(tx, orgId));

      const addressSummary = data.address
        ? [data.address.street, data.address.district, data.address.cityText, data.address.governorateText]
            .filter(Boolean)
            .join(", ") || null
        : null;

      const member = await tx.members.create({
        data: {
          organization_id: orgId,
          registration_branch_id: data.registrationBranchId,
          preferred_branch_id: data.preferredBranchId ?? data.registrationBranchId,
          member_number: memberNumber,
          first_name: data.firstName,
          middle_name: data.middleName ?? null,
          last_name: data.lastName,
          date_of_birth: data.dateOfBirth ? isoDateToUtcDate(data.dateOfBirth) : null,
          gender: data.gender ?? null,
          nationality_country_id: data.nationalityCountryId ?? null,
          national_id: nationalId,
          primary_phone: primaryPhone,
          alternative_phone: altPhone,
          email: data.email ?? null,
          preferred_contact_method: data.preferredContactMethod,
          address: addressSummary,
          emergency_contact_name: data.emergencyContact?.contactName ?? null,
          emergency_contact_phone: normalizePhone(data.emergencyContact?.primaryPhone),
          notes: data.notes ?? null,
          joined_at: new Date(),
          status: initialStatus,
          created_by: session.userId,
          updated_by: session.userId,
        },
      });

      // Initial status history
      await tx.member_status_history.create({
        data: {
          organization_id: orgId,
          member_id: member.id,
          old_status: null,
          new_status: initialStatus,
          reason: "Initial member registration",
          changed_by: session.userId,
        },
      });

      // Normalized contacts
      if (primaryPhone) {
        await tx.member_contacts.create({
          data: {
            organization_id: orgId,
            member_id: member.id,
            contact_type: "phone",
            contact_value: data.primaryPhone,
            normalized_value: primaryPhone,
            is_primary: true,
          },
        });
      }
      if (altPhone) {
        await tx.member_contacts.create({
          data: {
            organization_id: orgId,
            member_id: member.id,
            contact_type: "phone",
            contact_value: data.alternativePhone ?? altPhone,
            normalized_value: altPhone,
            is_primary: false,
          },
        });
      }
      if (whatsappPhone) {
        await tx.member_contacts.create({
          data: {
            organization_id: orgId,
            member_id: member.id,
            contact_type: "whatsapp",
            contact_value: data.whatsappPhone ?? whatsappPhone,
            normalized_value: whatsappPhone,
            is_primary: true,
          },
        });
      }
      if (data.email) {
        await tx.member_contacts.create({
          data: {
            organization_id: orgId,
            member_id: member.id,
            contact_type: "email",
            contact_value: data.email,
            normalized_value: data.email.toLowerCase(),
            is_primary: true,
          },
        });
      }

      // Address
      if (data.address && (data.address.countryId || data.address.street || data.address.cityId || data.address.cityText)) {
        await tx.member_addresses.create({
          data: {
            organization_id: orgId,
            member_id: member.id,
            country_id: data.address.countryId ?? null,
            governorate_id: data.address.governorateId ?? null,
            city_id: data.address.cityId ?? null,
            governorate_text: data.address.governorateText ?? null,
            city_text: data.address.cityText ?? null,
            district: data.address.district ?? null,
            street: data.address.street ?? null,
            building_number: data.address.buildingNumber ?? null,
            apartment_number: data.address.apartmentNumber ?? null,
            postal_code: data.address.postalCode ?? null,
            address_type: data.address.addressType,
            is_primary: true,
          },
        });
      }

      // Emergency contact
      if (data.emergencyContact) {
        await tx.member_emergency_contacts.create({
          data: {
            organization_id: orgId,
            member_id: member.id,
            contact_name: data.emergencyContact.contactName,
            relationship: data.emergencyContact.relationship,
            primary_phone: normalizePhone(data.emergencyContact.primaryPhone) ?? data.emergencyContact.primaryPhone,
            secondary_phone: normalizePhone(data.emergencyContact.secondaryPhone),
            is_primary: true,
            notes: data.emergencyContact.notes ?? null,
          },
        });
      }

      // Guardian
      if (data.guardian) {
        const gPhone = normalizePhone(data.guardian.phone) ?? data.guardian.phone;
        const guardian =
          (await tx.member_guardians.findFirst({
            where: { organization_id: orgId, normalized_phone: gPhone },
          })) ??
          (await tx.member_guardians.create({
            data: {
              organization_id: orgId,
              full_name: data.guardian.fullName,
              phone: gPhone,
              normalized_phone: gPhone,
              email: data.guardian.email ?? null,
              national_id: data.guardian.nationalId ?? null,
            },
          }));
        await tx.member_guardian_relationships.create({
          data: {
            organization_id: orgId,
            member_id: member.id,
            guardian_id: guardian.id,
            relationship_type: data.guardian.relationshipType,
            is_primary: true,
            consent_status: data.guardian.consentGranted ? "granted" : "pending",
            consent_date: data.guardian.consentGranted ? new Date() : null,
          },
        });
      }

      // Consents (versioned append-only)
      const now = new Date();
      const consentPairs: Array<[string, boolean]> = [
        ["privacy", data.consents.privacyAccepted],
        ["member_agreement", data.consents.memberAgreementAccepted],
        ["terms", data.consents.termsAccepted],
        ["marketing", data.consents.marketingAccepted],
        ["guardian", Boolean(data.guardian?.consentGranted)],
      ];
      for (const [type, accepted] of consentPairs) {
        if (!accepted) continue;
        await tx.member_consents.create({
          data: {
            organization_id: orgId,
            member_id: member.id,
            consent_type: type,
            consent_version: data.consents.consentVersion,
            status: "accepted",
            accepted_at: now,
            recorded_by: session.userId,
          },
        });
      }

      // Tags
      if (data.tagIds.length > 0) {
        const validTags = await tx.member_tags.findMany({
          where: { organization_id: orgId, id: { in: data.tagIds } },
          select: { id: true },
        });
        for (const t of validTags) {
          await tx.member_tag_assignments.create({
            data: {
              organization_id: orgId,
              member_id: member.id,
              tag_id: t.id,
              assigned_by: session.userId,
            },
          });
        }
      }

      // QR Credential (optional, opaque, SHA-256 hash only)
      if (qr) {
        await tx.member_credentials.create({
          data: {
            organization_id: orgId,
            member_id: member.id,
            credential_type: "qr",
            credential_prefix: qr.credentialPrefix,
            token_hash: qr.tokenHash,
            status: "active",
            issued_by: session.userId,
          },
        });
      }

      await logAuditEvent(
        {
          organizationId: orgId,
          branchId: data.registrationBranchId,
          actorUserId: session.userId,
          action: "member.registered",
          entityType: "member",
          entityId: member.id,
          ...meta,
        },
        tx,
      );

      if (dupEval.matches.length > 0 && data.confirmDuplicateOverride) {
        await logSecurityEvent(
          {
            organizationId: orgId,
            branchId: data.registrationBranchId,
            actorUserId: session.userId,
            eventType: "member_duplicate_overridden",
            severity: "medium",
            metadata: {
              memberId: member.id,
              reason: data.duplicateOverrideReason ?? "Staff confirmed override",
              matchedMemberIds: dupEval.matches.map((m) => m.memberId),
            },
            ...meta,
          },
          { db: tx },
        );
      }

      return member;
    });

    // Upload avatar to private bucket after commit (non-blocking failure keeps member intact)
    if (validatedAvatar) {
      const objectPath = buildMemberObjectPath(orgId, created.id, validatedAvatar.extension);
      await uploadPrivateMemberFile({
        bucket: MEMBER_AVATAR_BUCKET,
        objectPath,
        bytes: validatedAvatar.bytes,
        mimeType: validatedAvatar.mimeType,
      }).then(async () => {
        await db.members.update({
          where: { id: created.id },
          data: { profile_image_path: objectPath },
        });
      }).catch(() => undefined);
    }

    return {
      created: true as const,
      duplicateResult: dupEval,
      memberId: created.id,
      memberNumber: created.member_number,
      issuedQrToken: qr?.rawToken ?? null,
    };
  });

// ---------- Potential Duplicates Scanner & Merge ----------
export const listPotentialDuplicatesFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid().optional() }).strict().parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    if (
      !session.isPlatformAdmin &&
      !(await hasAnyOrgPermission(session, orgId, "members.merge"))
    ) {
      throw AppError.forbidden("Missing permission: members.merge");
    }

    const db = getPrisma();
    const members = await db.members.findMany({
      where: { organization_id: orgId, status: { not: "archived" }, merged_into_member_id: null },
      select: {
        id: true,
        member_number: true,
        first_name: true,
        last_name: true,
        primary_phone: true,
        email: true,
        national_id: true,
        date_of_birth: true,
        status: true,
        created_at: true,
        _count: {
          select: {
            membership_subscriptions: true,
            payments: true,
            attendance_records: true,
          },
        },
      },
      orderBy: { created_at: "asc" },
      take: 500,
    });

    interface DupGroup {
      reason: string;
      key: string;
      members: Array<{
        id: string;
        memberNumber: string;
        fullName: string;
        phone: string | null;
        email: string | null;
        nationalId: string | null;
        status: string;
        subscriptionsCount: number;
        paymentsCount: number;
        attendanceCount: number;
      }>;
    }

    const byPhone = new Map<string, typeof members>();
    const byNatId = new Map<string, typeof members>();
    const byEmail = new Map<string, typeof members>();

    for (const m of members) {
      const p = normalizePhone(m.primary_phone);
      if (p) byPhone.set(p, [...(byPhone.get(p) ?? []), m]);
      const nid = normalizeNationalId(m.national_id);
      if (nid) byNatId.set(nid, [...(byNatId.get(nid) ?? []), m]);
      const em = m.email?.trim().toLowerCase();
      if (em) byEmail.set(em, [...(byEmail.get(em) ?? []), m]);
    }

    const groups: DupGroup[] = [];
    const seen = new Set<string>();
    const pushGroups = (map: Map<string, typeof members>, reason: string) => {
      for (const [key, list] of map.entries()) {
        if (list.length < 2) continue;
        const sig = list.map((m) => m.id).sort().join("|");
        if (seen.has(sig)) continue;
        seen.add(sig);
        groups.push({
          reason,
          key,
          members: list.map((m) => ({
            id: m.id,
            memberNumber: m.member_number,
            fullName: `${m.first_name} ${m.last_name}`.trim(),
            phone: m.primary_phone,
            email: m.email,
            nationalId: m.national_id,
            status: m.status,
            subscriptionsCount: m._count.membership_subscriptions,
            paymentsCount: m._count.payments,
            attendanceCount: m._count.attendance_records,
          })),
        });
      }
    };

    pushGroups(byNatId, "national_id");
    pushGroups(byPhone, "primary_phone");
    pushGroups(byEmail, "email");

    return { groups };
  });

export const mergeMembersFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => mergeMembersSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    if (
      !session.isPlatformAdmin &&
      !(await hasAnyOrgPermission(session, orgId, "members.merge"))
    ) {
      throw AppError.forbidden("Missing permission: members.merge");
    }

    const settings = await getSettings(orgId);
    if (!settings.enable_member_merge) {
      throw AppError.forbidden("Member merge is disabled in organization settings.");
    }

    const db = getPrisma();
    return db.$transaction((tx) =>
      mergeMembersTx(tx, {
        orgId,
        sourceMemberId: data.sourceMemberId,
        targetMemberId: data.targetMemberId,
        actorUserId: session.userId,
        reason: data.reason,
      }),
    );
  });

// ---------- Import & Export ----------
export const previewMemberImportFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => memberImportPreviewSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    if (
      !session.isPlatformAdmin &&
      !(await hasAnyOrgPermission(session, orgId, "members.import"))
    ) {
      throw AppError.forbidden("Missing permission: members.import");
    }
    const bytes = decodeBase64File(data.base64Data);
    const parsed = await parseImportFile(data.fileFormat, bytes);
    return {
      headers: parsed.headers,
      totalRows: parsed.rows.length,
      sampleRows: parsed.rows.slice(0, 10),
    };
  });

export const executeMemberImportFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => memberImportExecuteSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    if (
      !session.isPlatformAdmin &&
      !(await hasAnyOrgPermission(session, orgId, "members.import"))
    ) {
      throw AppError.forbidden("Missing permission: members.import");
    }

    const settings = await getSettings(orgId);
    if (!settings.enable_import) {
      throw AppError.forbidden("Member import is disabled in organization settings.");
    }

    const db = getPrisma();
    const meta = getRequestMeta();
    const branch = await db.branches.findFirst({
      where: { id: data.defaultBranchId, organization_id: orgId, status: "active" },
      select: { id: true },
    });
    if (!branch) throw AppError.notFound("Active default branch");

    const bytes = decodeBase64File(data.base64Data);
    const parsed = await parseImportFile(data.fileFormat, bytes);

    const job = await db.member_import_jobs.create({
      data: {
        organization_id: orgId,
        file_name: data.fileName.slice(0, 200),
        file_format: data.fileFormat,
        total_rows: parsed.rows.length,
        status: "processing",
        column_mapping: data.columnMapping as Prisma.InputJsonValue,
        created_by: session.userId,
        started_at: new Date(),
      },
    });

    const mapField = (row: Record<string, string>, field: string) => {
      const col = data.columnMapping[field];
      return col ? (row[col] ?? "").trim() : "";
    };

    const errors: Array<{ row: number; message: string }> = [];
    let importedRows = 0;
    let skippedRows = 0;
    let failedRows = 0;

    for (let i = 0; i < parsed.rows.length; i++) {
      const raw = parsed.rows[i]!;
      const rowNum = i + 2;
      const firstName = mapField(raw, "firstName");
      const lastName = mapField(raw, "lastName");
      const primaryPhone = normalizePhone(mapField(raw, "primaryPhone"));
      const email = mapField(raw, "email") || null;
      const nationalId = normalizeNationalId(mapField(raw, "nationalId"));
      const dobRaw = mapField(raw, "dateOfBirth");

      if (!firstName || !lastName || !primaryPhone) {
        failedRows++;
        errors.push({ row: rowNum, message: "Missing required firstName, lastName, or primaryPhone." });
        continue;
      }

      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        failedRows++;
        errors.push({ row: rowNum, message: `Invalid email format: ${email}` });
        continue;
      }

      const existingDup = await db.members.findFirst({
        where: {
          organization_id: orgId,
          status: { not: "archived" },
          OR: [
            ...(nationalId ? [{ national_id: nationalId }] : []),
            ...(primaryPhone && !settings.allow_shared_phones ? [{ primary_phone: primaryPhone }] : []),
          ],
        },
        select: { id: true, member_number: true },
      });

      if (existingDup && data.skipDuplicates) {
        skippedRows++;
        errors.push({ row: rowNum, message: `Skipped duplicate matching ${existingDup.member_number}.` });
        continue;
      }

      try {
        await db.$transaction(async (tx) => {
          const code = await allocateNextMemberCode(tx, orgId);
          const created = await tx.members.create({
            data: {
              organization_id: orgId,
              registration_branch_id: branch.id,
              preferred_branch_id: branch.id,
              member_number: code,
              first_name: firstName,
              middle_name: mapField(raw, "middleName") || null,
              last_name: lastName,
              primary_phone: primaryPhone,
              alternative_phone: normalizePhone(mapField(raw, "alternativePhone")),
              email,
              national_id: nationalId,
              address: mapField(raw, "address") || null,
              date_of_birth: /^\d{4}-\d{2}-\d{2}$/.test(dobRaw) ? isoDateToUtcDate(dobRaw) : null,
              notes: mapField(raw, "notes") || null,
              status: "active",
              joined_at: new Date(),
              created_by: session.userId,
              updated_by: session.userId,
            },
          });
          await tx.member_status_history.create({
            data: {
              organization_id: orgId,
              member_id: created.id,
              old_status: null,
              new_status: "active",
              reason: `Imported via ${job.file_name}`,
              changed_by: session.userId,
            },
          });
        });
        importedRows++;
      } catch (err) {
        failedRows++;
        errors.push({
          row: rowNum,
          message: err instanceof Error ? err.message : "Failed to insert row.",
        });
      }
    }

    await db.member_import_jobs.update({
      where: { id: job.id },
      data: {
        imported_rows: importedRows,
        skipped_rows: skippedRows,
        failed_rows: failedRows,
        status: importedRows > 0 || failedRows === 0 ? "completed" : "failed",
        error_report: errors as Prisma.InputJsonValue,
        completed_at: new Date(),
      },
    });

    await logSecurityEvent({
      organizationId: orgId,
      actorUserId: session.userId,
      eventType: "member_imported",
      severity: "info",
      metadata: { jobId: job.id, fileName: job.file_name, importedRows, skippedRows, failedRows },
      ...meta,
    });

    return { jobId: job.id, totalRows: parsed.rows.length, importedRows, skippedRows, failedRows, errors };
  });

export const listMemberImportJobsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid().optional() }).strict().parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    if (
      !session.isPlatformAdmin &&
      !(await hasAnyOrgPermission(session, orgId, "members.import"))
    ) {
      throw AppError.forbidden("Missing permission: members.import");
    }
    const db = getPrisma();
    const rows = await db.member_import_jobs.findMany({
      where: { organization_id: orgId },
      include: { app_users: { select: { full_name: true } } },
      orderBy: { created_at: "desc" },
      take: 30,
    });
    return rows.map((j) => ({
      id: j.id,
      fileName: j.file_name,
      fileFormat: j.file_format,
      totalRows: j.total_rows,
      importedRows: j.imported_rows,
      skippedRows: j.skipped_rows,
      failedRows: j.failed_rows,
      status: j.status,
      errorReport: j.error_report,
      createdByName: j.app_users?.full_name ?? "System",
      createdAt: j.created_at.toISOString(),
    }));
  });

export const exportMembersFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => memberExportSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    if (
      !session.isPlatformAdmin &&
      !(await hasAnyOrgPermission(session, orgId, "members.export"))
    ) {
      throw AppError.forbidden("Missing permission: members.export");
    }

    const settings = await getSettings(orgId);
    if (!settings.enable_export) {
      throw AppError.forbidden("Member export is disabled in organization settings.");
    }

    const canSensitive =
      data.includeSensitive &&
      (session.isPlatformAdmin ||
        (await hasAnyOrgPermission(session, orgId, "members.view_sensitive")));

    const scope = await resolveMemberBranchScope(session, orgId, data.branchId ?? null);
    const db = getPrisma();
    const meta = getRequestMeta();

    const rows = await db.members.findMany({
      where: {
        ...buildMemberScopeWhere(orgId, scope),
        ...(data.status ? { status: data.status } : {}),
      },
      include: { branches: { select: { name: true } } },
      orderBy: { created_at: "desc" },
      take: 5000,
    });

    const headers = [
      { key: "memberNumber", label: "Member Code" },
      { key: "fullName", label: "Full Name" },
      { key: "status", label: "Status" },
      { key: "phone", label: "Primary Phone" },
      { key: "email", label: "Email" },
      ...(canSensitive ? [{ key: "nationalId", label: "National ID" }] : []),
      { key: "branch", label: "Registration Branch" },
      { key: "joinedAt", label: "Registration Date" },
    ];

    const exportRows = rows.map((m) => ({
      memberNumber: m.member_number,
      fullName: `${m.first_name} ${m.middle_name ?? ""} ${m.last_name}`.replace(/\s+/g, " ").trim(),
      status: m.status,
      phone: canSensitive ? (m.primary_phone ?? "") : (maskPhone(m.primary_phone) ?? ""),
      email: canSensitive ? (m.email ?? "") : (maskEmail(m.email) ?? ""),
      ...(canSensitive ? { nationalId: m.national_id ?? "" } : {}),
      branch: m.branches?.name ?? "",
      joinedAt: m.joined_at ? toIsoDateString(m.joined_at) : toIsoDateString(m.created_at),
    }));

    await logSecurityEvent({
      organizationId: orgId,
      actorUserId: session.userId,
      eventType: "member_exported",
      severity: canSensitive ? "medium" : "info",
      metadata: {
        format: data.format,
        rowCount: exportRows.length,
        includedSensitive: canSensitive,
      },
      ...meta,
    });

    if (data.format === "csv") {
      return {
        format: "csv" as const,
        fileName: `members-export-${new Date().toISOString().slice(0, 10)}.csv`,
        content: generateCsvExport(headers, exportRows),
      };
    }

    const base64 = await generateXlsxExportBase64("Members", headers, exportRows);
    return {
      format: "xlsx" as const,
      fileName: `members-export-${new Date().toISOString().slice(0, 10)}.xlsx`,
      content: base64,
    };
  });

// ---------- Members Dashboard Summary ----------
export const getMembersDashboardSummaryFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid().optional() }).strict().parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const scope = await resolveMemberBranchScope(session, orgId, null);
    const whereBase = buildMemberScopeWhere(orgId, scope);
    const db = getPrisma();

    const startOfMonth = new Date();
    startOfMonth.setUTCDate(1);
    startOfMonth.setUTCHours(0, 0, 0, 0);

    const thirtyDaysLater = new Date();
    thirtyDaysLater.setUTCDate(thirtyDaysLater.getUTCDate() + 30);

    const [
      total,
      active,
      pending,
      inactive,
      suspended,
      blocked,
      archived,
      newThisMonth,
      expiringDocuments,
      byBranch,
    ] = await Promise.all([
      db.members.count({ where: whereBase }),
      db.members.count({ where: { ...whereBase, status: "active" } }),
      db.members.count({ where: { ...whereBase, status: "pending" } }),
      db.members.count({ where: { ...whereBase, status: "inactive" } }),
      db.members.count({ where: { ...whereBase, status: "suspended" } }),
      db.members.count({ where: { ...whereBase, status: "blocked" } }),
      db.members.count({ where: { ...whereBase, status: "archived" } }),
      db.members.count({ where: { ...whereBase, created_at: { gte: startOfMonth } } }),
      db.member_documents.count({
        where: {
          organization_id: orgId,
          deleted_at: null,
          status: "active",
          expiry_date: { lte: thirtyDaysLater },
        },
      }),
      db.members.groupBy({
        by: ["registration_branch_id"],
        where: { ...whereBase, status: { not: "archived" } },
        _count: { id: true },
      }),
    ]);

    const branches = await db.branches.findMany({
      where: { organization_id: orgId },
      select: { id: true, name: true },
    });
    const branchMap = new Map(branches.map((b) => [b.id, b.name]));

    return {
      total,
      active,
      pending,
      inactive,
      suspended,
      blocked,
      archived,
      newThisMonth,
      expiringDocuments,
      byBranch: byBranch.map((b) => ({
        branchId: b.registration_branch_id,
        branchName: b.registration_branch_id ? (branchMap.get(b.registration_branch_id) ?? "Unknown") : "Unassigned",
        count: b._count.id,
      })),
    };
  });

// ---------- Member Self-Service ----------
export const getMemberSelfProfileFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid().optional() }).strict().parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const db = getPrisma();
    const member = await db.members.findFirst({
      where: { organization_id: orgId, user_id: session.userId },
      include: { branches: { select: { name: true } } },
    });
    if (!member) throw AppError.notFound("Your member profile");
    return {
      id: member.id,
      memberNumber: member.member_number,
      firstName: member.first_name,
      middleName: member.middle_name,
      lastName: member.last_name,
      primaryPhone: member.primary_phone,
      alternativePhone: member.alternative_phone,
      email: member.email,
      address: member.address,
      emergencyContactName: member.emergency_contact_name,
      emergencyContactPhone: member.emergency_contact_phone,
      preferredContactMethod: member.preferred_contact_method,
      status: member.status,
      branchName: member.branches?.name ?? null,
    };
  });

export const updateMemberSelfProfileFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => memberSelfUpdateSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const db = getPrisma();
    const member = await db.members.findFirst({
      where: { organization_id: orgId, user_id: session.userId },
    });
    if (!member) throw AppError.notFound("Your member profile");

    await db.members.update({
      where: { id: member.id },
      data: {
        alternative_phone: data.alternativePhone !== undefined ? normalizePhone(data.alternativePhone) : member.alternative_phone,
        address: data.address !== undefined ? data.address : member.address,
        emergency_contact_name: data.emergencyContactName !== undefined ? data.emergencyContactName : member.emergency_contact_name,
        emergency_contact_phone: data.emergencyContactPhone !== undefined ? normalizePhone(data.emergencyContactPhone) : member.emergency_contact_phone,
        preferred_contact_method: data.preferredContactMethod ?? member.preferred_contact_method,
        updated_by: session.userId,
      },
    });
    return { updated: true };
  });

// Re-exported helpers for tests & consumers
export { maskPhone, maskEmail, maskNationalId };
