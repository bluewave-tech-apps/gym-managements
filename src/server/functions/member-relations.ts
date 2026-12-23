import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { AppError } from "@/lib/errors";
import { checkUserPermission, requireActiveSession } from "@/server/auth/authorization";
import { resolveActiveOrgId } from "@/server/auth/context";
import { getRequestMeta } from "@/server/auth/cookies";
import { getPrisma } from "@/server/db/client";
import { logAuditEvent } from "@/server/lib/audit";
import { isoDateToUtcDate, toIsoDateString } from "@/server/memberships/dates";
import { normalizePhone } from "@/server/memberships/codes";
import { assertCanAccessMember, hasAnyOrgPermission } from "@/server/members/scope";
import {
  geoFilterSchema,
  memberAddressUpsertSchema,
  memberConsentCreateSchema,
  memberContactUpsertSchema,
  memberDeleteSubEntitySchema,
  memberEmergencyUpsertSchema,
  memberGuardianLinkSchema,
  memberNoteCreateSchema,
  memberTagAssignSchema,
  memberTagUpsertSchema,
} from "@/features/members/schemas-extended";

async function requireMemberPerm(
  session: Awaited<ReturnType<typeof requireActiveSession>>,
  orgId: string,
  perm: string,
  fallback?: string,
) {
  if (session.isPlatformAdmin) return;
  const ok = await hasAnyOrgPermission(session, orgId, perm);
  if (ok) return;
  if (fallback && (await hasAnyOrgPermission(session, orgId, fallback))) return;
  throw AppError.forbidden(`Missing required permission: ${perm}`);
}

function normalizeContactValue(type: string, value: string): string {
  if (type === "email") return value.trim().toLowerCase();
  return normalizePhone(value) ?? value.trim();
}

// ---------- Geography lookups ----------
export const listGeoCountriesFn = createServerFn({ method: "GET" }).handler(
  async () => {
    await requireActiveSession();
    const db = getPrisma();
    const rows = await db.geo_countries.findMany({
      where: { is_active: true },
      orderBy: [{ sort_order: "asc" }, { name_en: "asc" }],
    });
    return rows.map((c) => ({
      id: c.id,
      isoCode: c.iso_code,
      nameEn: c.name_en,
      nameAr: c.name_ar,
      phoneDialCode: c.phone_dial_code,
      nationalIdPattern: c.national_id_pattern,
    }));
  },
);

export const listGeoGovernoratesFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => geoFilterSchema.parse(input ?? {}))
  .handler(async ({ data }) => {
    await requireActiveSession();
    const db = getPrisma();
    const rows = await db.geo_governorates.findMany({
      where: {
        is_active: true,
        ...(data.countryId ? { country_id: data.countryId } : {}),
      },
      orderBy: [{ sort_order: "asc" }, { name_en: "asc" }],
    });
    return rows.map((g) => ({
      id: g.id,
      countryId: g.country_id,
      code: g.code,
      nameEn: g.name_en,
      nameAr: g.name_ar,
    }));
  });

export const listGeoCitiesFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => geoFilterSchema.parse(input ?? {}))
  .handler(async ({ data }) => {
    await requireActiveSession();
    const db = getPrisma();
    const rows = await db.geo_cities.findMany({
      where: {
        is_active: true,
        ...(data.governorateId ? { governorate_id: data.governorateId } : {}),
      },
      orderBy: [{ sort_order: "asc" }, { name_en: "asc" }],
    });
    return rows.map((c) => ({
      id: c.id,
      governorateId: c.governorate_id,
      nameEn: c.name_en,
      nameAr: c.name_ar,
    }));
  });

// ---------- Contacts ----------
export const listMemberContactsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid().optional(), memberId: z.string().uuid() }).strict().parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await assertCanAccessMember(session, orgId, data.memberId);
    const canSensitive = await hasAnyOrgPermission(session, orgId, "members.view_sensitive");
    const db = getPrisma();
    const rows = await db.member_contacts.findMany({
      where: { organization_id: orgId, member_id: data.memberId },
      orderBy: [{ is_primary: "desc" }, { contact_type: "asc" }, { created_at: "asc" }],
    });
    return rows.map((c) => ({
      id: c.id,
      contactType: c.contact_type,
      contactValue: canSensitive
        ? c.contact_value
        : c.contact_type === "email"
          ? `${c.contact_value.slice(0, 1)}***@${c.contact_value.split("@")[1] ?? "***"}`
          : `****${c.contact_value.slice(-4)}`,
      isPrimary: c.is_primary,
      isVerified: c.is_verified,
      verifiedAt: c.verified_at?.toISOString() ?? null,
    }));
  });

export const upsertMemberContactFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => memberContactUpsertSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requireMemberPerm(session, orgId, "members.manage_contacts", "members.update");
    await assertCanAccessMember(session, orgId, data.memberId);
    const db = getPrisma();
    const meta = getRequestMeta();
    const normalized = normalizeContactValue(data.contactType, data.contactValue);

    return db.$transaction(async (tx) => {
      if (data.isPrimary) {
        await tx.member_contacts.updateMany({
          where: {
            organization_id: orgId,
            member_id: data.memberId,
            contact_type: data.contactType,
            is_primary: true,
          },
          data: { is_primary: false },
        });
      }
      const record = data.contactId
        ? await tx.member_contacts.update({
            where: { id: data.contactId },
            data: {
              contact_type: data.contactType,
              contact_value: data.contactValue.trim(),
              normalized_value: normalized,
              is_primary: data.isPrimary,
              is_verified: data.isVerified,
              verified_at: data.isVerified ? new Date() : null,
            },
          })
        : await tx.member_contacts.create({
            data: {
              organization_id: orgId,
              member_id: data.memberId,
              contact_type: data.contactType,
              contact_value: data.contactValue.trim(),
              normalized_value: normalized,
              is_primary: data.isPrimary,
              is_verified: data.isVerified,
              verified_at: data.isVerified ? new Date() : null,
            },
          });

      // Keep flat summary columns synchronized
      if (data.isPrimary && data.contactType === "phone") {
        await tx.members.update({
          where: { id: data.memberId },
          data: { primary_phone: normalized, updated_by: session.userId },
        });
      } else if (data.isPrimary && data.contactType === "email") {
        await tx.members.update({
          where: { id: data.memberId },
          data: { email: normalized, updated_by: session.userId },
        });
      }

      await logAuditEvent(
        {
          organizationId: orgId,
          actorUserId: session.userId,
          action: "member.contact_saved",
          entityType: "member",
          entityId: data.memberId,
          changes: [{ fieldName: `contact.${data.contactType}`, oldValue: null, newValue: data.isPrimary ? "primary" : "secondary" }],
          ...meta,
        },
        tx,
      );
      return { id: record.id };
    });
  });

export const deleteMemberContactFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => memberDeleteSubEntitySchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requireMemberPerm(session, orgId, "members.manage_contacts", "members.update");
    await assertCanAccessMember(session, orgId, data.memberId);
    const db = getPrisma();
    await db.member_contacts.deleteMany({
      where: { id: data.id, organization_id: orgId, member_id: data.memberId },
    });
    return { deleted: true };
  });

// ---------- Addresses ----------
export const listMemberAddressesFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid().optional(), memberId: z.string().uuid() }).strict().parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await assertCanAccessMember(session, orgId, data.memberId);
    const canSensitive = await hasAnyOrgPermission(session, orgId, "members.view_sensitive");
    if (!canSensitive) return [];

    const db = getPrisma();
    const rows = await db.member_addresses.findMany({
      where: { organization_id: orgId, member_id: data.memberId },
      include: {
        geo_countries: { select: { name_en: true, name_ar: true, iso_code: true } },
        geo_governorates: { select: { name_en: true, name_ar: true } },
        geo_cities: { select: { name_en: true, name_ar: true } },
      },
      orderBy: [{ is_primary: "desc" }, { created_at: "asc" }],
    });
    return rows.map((a) => ({
      id: a.id,
      countryId: a.country_id,
      countryNameEn: a.geo_countries?.name_en ?? null,
      countryNameAr: a.geo_countries?.name_ar ?? null,
      governorateId: a.governorate_id,
      governorateNameEn: a.geo_governorates?.name_en ?? a.governorate_text ?? null,
      governorateNameAr: a.geo_governorates?.name_ar ?? a.governorate_text ?? null,
      cityId: a.city_id,
      cityNameEn: a.geo_cities?.name_en ?? a.city_text ?? null,
      cityNameAr: a.geo_cities?.name_ar ?? a.city_text ?? null,
      district: a.district,
      street: a.street,
      buildingNumber: a.building_number,
      apartmentNumber: a.apartment_number,
      postalCode: a.postal_code,
      addressType: a.address_type,
      isPrimary: a.is_primary,
    }));
  });

export const upsertMemberAddressFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => memberAddressUpsertSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requireMemberPerm(session, orgId, "members.manage_contacts", "members.update");
    await assertCanAccessMember(session, orgId, data.memberId);
    const db = getPrisma();

    return db.$transaction(async (tx) => {
      if (data.isPrimary) {
        await tx.member_addresses.updateMany({
          where: { organization_id: orgId, member_id: data.memberId, is_primary: true },
          data: { is_primary: false },
        });
      }
      const payload = {
        country_id: data.countryId ?? null,
        governorate_id: data.governorateId ?? null,
        city_id: data.cityId ?? null,
        governorate_text: data.governorateText ?? null,
        city_text: data.cityText ?? null,
        district: data.district ?? null,
        street: data.street ?? null,
        building_number: data.buildingNumber ?? null,
        apartment_number: data.apartmentNumber ?? null,
        postal_code: data.postalCode ?? null,
        address_type: data.addressType,
        is_primary: data.isPrimary,
      };
      const row = data.addressId
        ? await tx.member_addresses.update({ where: { id: data.addressId }, data: payload })
        : await tx.member_addresses.create({
            data: { organization_id: orgId, member_id: data.memberId, ...payload },
          });

      if (data.isPrimary) {
        const summary = [data.street, data.district, data.cityText, data.governorateText]
          .filter(Boolean)
          .join(", ");
        if (summary) {
          await tx.members.update({
            where: { id: data.memberId },
            data: { address: summary, updated_by: session.userId },
          });
        }
      }
      return { id: row.id };
    });
  });

export const deleteMemberAddressFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => memberDeleteSubEntitySchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requireMemberPerm(session, orgId, "members.manage_contacts", "members.update");
    await assertCanAccessMember(session, orgId, data.memberId);
    const db = getPrisma();
    await db.member_addresses.deleteMany({
      where: { id: data.id, organization_id: orgId, member_id: data.memberId },
    });
    return { deleted: true };
  });

// ---------- Emergency Contacts ----------
export const listEmergencyContactsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid().optional(), memberId: z.string().uuid() }).strict().parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await assertCanAccessMember(session, orgId, data.memberId);
    const canSensitive = await hasAnyOrgPermission(session, orgId, "members.view_sensitive");
    if (!canSensitive) return [];
    const db = getPrisma();
    const rows = await db.member_emergency_contacts.findMany({
      where: { organization_id: orgId, member_id: data.memberId },
      orderBy: [{ is_primary: "desc" }, { created_at: "asc" }],
    });
    return rows.map((e) => ({
      id: e.id,
      contactName: e.contact_name,
      relationship: e.relationship,
      primaryPhone: e.primary_phone,
      secondaryPhone: e.secondary_phone,
      isPrimary: e.is_primary,
      notes: e.notes,
    }));
  });

export const upsertEmergencyContactFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => memberEmergencyUpsertSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requireMemberPerm(session, orgId, "members.manage_contacts", "members.update");
    await assertCanAccessMember(session, orgId, data.memberId);
    const db = getPrisma();

    return db.$transaction(async (tx) => {
      if (data.isPrimary) {
        await tx.member_emergency_contacts.updateMany({
          where: { organization_id: orgId, member_id: data.memberId, is_primary: true },
          data: { is_primary: false },
        });
      }
      const normPrimary = normalizePhone(data.primaryPhone) ?? data.primaryPhone;
      const payload = {
        contact_name: data.contactName,
        relationship: data.relationship,
        primary_phone: normPrimary,
        secondary_phone: normalizePhone(data.secondaryPhone),
        is_primary: data.isPrimary,
        notes: data.notes ?? null,
      };
      const row = data.emergencyContactId
        ? await tx.member_emergency_contacts.update({ where: { id: data.emergencyContactId }, data: payload })
        : await tx.member_emergency_contacts.create({
            data: { organization_id: orgId, member_id: data.memberId, ...payload },
          });

      if (data.isPrimary) {
        await tx.members.update({
          where: { id: data.memberId },
          data: {
            emergency_contact_name: data.contactName,
            emergency_contact_phone: normPrimary,
            updated_by: session.userId,
          },
        });
      }
      return { id: row.id };
    });
  });

export const deleteEmergencyContactFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => memberDeleteSubEntitySchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requireMemberPerm(session, orgId, "members.manage_contacts", "members.update");
    await assertCanAccessMember(session, orgId, data.memberId);
    const db = getPrisma();
    await db.member_emergency_contacts.deleteMany({
      where: { id: data.id, organization_id: orgId, member_id: data.memberId },
    });
    return { deleted: true };
  });

// ---------- Guardians ----------
export const listMemberGuardiansFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid().optional(), memberId: z.string().uuid() }).strict().parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await assertCanAccessMember(session, orgId, data.memberId);
    const canView =
      (await hasAnyOrgPermission(session, orgId, "members.manage_guardians")) ||
      (await hasAnyOrgPermission(session, orgId, "members.view_sensitive"));
    if (!canView) return [];

    const db = getPrisma();
    const rows = await db.member_guardian_relationships.findMany({
      where: { organization_id: orgId, member_id: data.memberId },
      include: { member_guardians: true },
      orderBy: [{ is_primary: "desc" }, { created_at: "asc" }],
    });
    return rows.map((r) => ({
      id: r.id,
      guardianId: r.guardian_id,
      fullName: r.member_guardians.full_name,
      phone: r.member_guardians.phone,
      email: r.member_guardians.email,
      nationalId: r.member_guardians.national_id,
      relationshipType: r.relationship_type,
      isPrimary: r.is_primary,
      consentStatus: r.consent_status,
      consentDate: r.consent_date ? toIsoDateString(r.consent_date) : null,
    }));
  });

export const linkMemberGuardianFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => memberGuardianLinkSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requireMemberPerm(session, orgId, "members.manage_guardians", "members.update");
    await assertCanAccessMember(session, orgId, data.memberId);
    const db = getPrisma();
    const normPhone = normalizePhone(data.phone) ?? data.phone;

    return db.$transaction(async (tx) => {
      let guardian = data.guardianId
        ? await tx.member_guardians.findFirst({ where: { id: data.guardianId, organization_id: orgId } })
        : await tx.member_guardians.findFirst({ where: { organization_id: orgId, normalized_phone: normPhone } });

      if (!guardian) {
        guardian = await tx.member_guardians.create({
          data: {
            organization_id: orgId,
            full_name: data.fullName,
            phone: normPhone,
            normalized_phone: normPhone,
            email: data.email ?? null,
            national_id: data.nationalId ?? null,
            notes: data.notes ?? null,
          },
        });
      }

      if (data.isPrimary) {
        await tx.member_guardian_relationships.updateMany({
          where: { organization_id: orgId, member_id: data.memberId, is_primary: true },
          data: { is_primary: false },
        });
      }

      const rel = await tx.member_guardian_relationships.upsert({
        where: { member_id_guardian_id: { member_id: data.memberId, guardian_id: guardian.id } },
        create: {
          organization_id: orgId,
          member_id: data.memberId,
          guardian_id: guardian.id,
          relationship_type: data.relationshipType,
          is_primary: data.isPrimary,
          consent_status: data.consentStatus,
          consent_date: data.consentDate ? isoDateToUtcDate(data.consentDate) : null,
        },
        update: {
          relationship_type: data.relationshipType,
          is_primary: data.isPrimary,
          consent_status: data.consentStatus,
          consent_date: data.consentDate ? isoDateToUtcDate(data.consentDate) : null,
        },
      });
      return { id: rel.id, guardianId: guardian.id };
    });
  });

export const unlinkMemberGuardianFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => memberDeleteSubEntitySchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requireMemberPerm(session, orgId, "members.manage_guardians", "members.update");
    await assertCanAccessMember(session, orgId, data.memberId);
    const db = getPrisma();
    await db.member_guardian_relationships.deleteMany({
      where: { id: data.id, organization_id: orgId, member_id: data.memberId },
    });
    return { deleted: true };
  });

// ---------- Consents (append-only versioned) ----------
export const listMemberConsentsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid().optional(), memberId: z.string().uuid() }).strict().parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await assertCanAccessMember(session, orgId, data.memberId);
    const db = getPrisma();
    const rows = await db.member_consents.findMany({
      where: { organization_id: orgId, member_id: data.memberId },
      include: { app_users: { select: { full_name: true } } },
      orderBy: { created_at: "desc" },
    });
    return rows.map((c) => ({
      id: c.id,
      consentType: c.consent_type,
      consentVersion: c.consent_version,
      status: c.status,
      acceptedAt: c.accepted_at?.toISOString() ?? null,
      revokedAt: c.revoked_at?.toISOString() ?? null,
      recordedByName: c.app_users?.full_name ?? "System",
      notes: c.notes,
      createdAt: c.created_at.toISOString(),
    }));
  });

export const recordMemberConsentFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => memberConsentCreateSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requireMemberPerm(session, orgId, "members.update");
    await assertCanAccessMember(session, orgId, data.memberId);
    const db = getPrisma();
    const meta = getRequestMeta();
    const now = new Date();

    return db.$transaction(async (tx) => {
      const row = await tx.member_consents.create({
        data: {
          organization_id: orgId,
          member_id: data.memberId,
          consent_type: data.consentType,
          consent_version: data.consentVersion,
          status: data.status,
          accepted_at: data.status === "accepted" ? now : null,
          revoked_at: data.status === "revoked" ? now : null,
          recorded_by: session.userId,
          evidence_document_id: data.evidenceDocumentId ?? null,
          notes: data.notes ?? null,
        },
      });
      await logAuditEvent(
        {
          organizationId: orgId,
          actorUserId: session.userId,
          action: data.status === "accepted" ? "member.consent_accepted" : "member.consent_revoked",
          entityType: "member",
          entityId: data.memberId,
          changes: [{ fieldName: `consent.${data.consentType}`, oldValue: null, newValue: `${data.status}@${data.consentVersion}` }],
          ...meta,
        },
        tx,
      );
      return { id: row.id };
    });
  });

// ---------- Notes (permission-gated restricted visibility) ----------
export const listMemberNotesFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid().optional(), memberId: z.string().uuid() }).strict().parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await assertCanAccessMember(session, orgId, data.memberId);
    const canViewNotes =
      session.isPlatformAdmin ||
      (await hasAnyOrgPermission(session, orgId, "members.view_notes")) ||
      (await hasAnyOrgPermission(session, orgId, "members.manage_notes"));
    if (!canViewNotes) return [];

    const canViewRestricted =
      session.isPlatformAdmin ||
      (await hasAnyOrgPermission(session, orgId, "members.manage_notes")) ||
      (await hasAnyOrgPermission(session, orgId, "members.view_sensitive"));

    const db = getPrisma();
    const rows = await db.member_notes.findMany({
      where: {
        organization_id: orgId,
        member_id: data.memberId,
        deleted_at: null,
        ...(canViewRestricted ? {} : { visibility: "internal" }),
      },
      include: {
        app_users_member_notes_created_byToapp_users: { select: { full_name: true } },
      },
      orderBy: { created_at: "desc" },
    });
    return rows.map((n) => ({
      id: n.id,
      noteType: n.note_type,
      content: n.content,
      visibility: n.visibility,
      createdById: n.created_by,
      createdByName: n.app_users_member_notes_created_byToapp_users?.full_name ?? "System",
      createdAt: n.created_at.toISOString(),
    }));
  });

export const upsertMemberNoteFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => memberNoteCreateSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requireMemberPerm(session, orgId, "members.manage_notes", "members.update");
    await assertCanAccessMember(session, orgId, data.memberId);
    const db = getPrisma();
    const meta = getRequestMeta();

    if (data.visibility === "restricted") {
      await requireMemberPerm(session, orgId, "members.manage_notes");
    }

    const row = data.noteId
      ? await db.member_notes.update({
          where: { id: data.noteId },
          data: {
            note_type: data.noteType,
            content: data.content,
            visibility: data.visibility,
            updated_by: session.userId,
          },
        })
      : await db.member_notes.create({
          data: {
            organization_id: orgId,
            member_id: data.memberId,
            note_type: data.noteType,
            content: data.content,
            visibility: data.visibility,
            created_by: session.userId,
            updated_by: session.userId,
          },
        });

    await logAuditEvent({
      organizationId: orgId,
      actorUserId: session.userId,
      action: data.noteId ? "member.note_updated" : "member.note_added",
      entityType: "member",
      entityId: data.memberId,
      ...meta,
    });
    return { id: row.id };
  });

export const deleteMemberNoteFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => memberDeleteSubEntitySchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requireMemberPerm(session, orgId, "members.manage_notes");
    await assertCanAccessMember(session, orgId, data.memberId);
    const db = getPrisma();
    await db.member_notes.updateMany({
      where: { id: data.id, organization_id: orgId, member_id: data.memberId },
      data: { deleted_at: new Date(), updated_by: session.userId },
    });
    return { deleted: true };
  });

// ---------- Tags ----------
export const listMemberTagsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid().optional(), includeInactive: z.boolean().default(false) }).strict().parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const db = getPrisma();
    const rows = await db.member_tags.findMany({
      where: { organization_id: orgId, ...(data.includeInactive ? {} : { is_active: true }) },
      include: { _count: { select: { member_tag_assignments: true } } },
      orderBy: { name_en: "asc" },
    });
    return rows.map((t) => ({
      id: t.id,
      code: t.code,
      nameEn: t.name_en,
      nameAr: t.name_ar,
      color: t.color,
      isActive: t.is_active,
      memberCount: t._count.member_tag_assignments,
    }));
  });

export const upsertMemberTagFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => memberTagUpsertSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requireMemberPerm(session, orgId, "members.manage_tags");
    const db = getPrisma();
    const row = data.tagId
      ? await db.member_tags.update({
          where: { id: data.tagId },
          data: {
            code: data.code,
            name_en: data.nameEn,
            name_ar: data.nameAr,
            color: data.color,
            is_active: data.isActive,
          },
        })
      : await db.member_tags.create({
          data: {
            organization_id: orgId,
            code: data.code,
            name_en: data.nameEn,
            name_ar: data.nameAr,
            color: data.color,
            is_active: data.isActive,
          },
        });
    return { id: row.id };
  });

export const assignMemberTagFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => memberTagAssignSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requireMemberPerm(session, orgId, "members.manage_tags");
    await assertCanAccessMember(session, orgId, data.memberId);
    const db = getPrisma();
    await db.member_tag_assignments.upsert({
      where: { member_id_tag_id: { member_id: data.memberId, tag_id: data.tagId } },
      create: {
        organization_id: orgId,
        member_id: data.memberId,
        tag_id: data.tagId,
        assigned_by: session.userId,
      },
      update: {},
    });
    return { assigned: true };
  });

export const removeMemberTagFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => memberTagAssignSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requireMemberPerm(session, orgId, "members.manage_tags");
    await assertCanAccessMember(session, orgId, data.memberId);
    const db = getPrisma();
    await db.member_tag_assignments.deleteMany({
      where: { organization_id: orgId, member_id: data.memberId, tag_id: data.tagId },
    });
    return { removed: true };
  });

// ---------- Status History & Cross-Module Activity Timeline ----------
export const listMemberStatusHistoryFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid().optional(), memberId: z.string().uuid() }).strict().parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await assertCanAccessMember(session, orgId, data.memberId);
    const canViewHistory =
      session.isPlatformAdmin ||
      (await hasAnyOrgPermission(session, orgId, "members.view_history")) ||
      (await checkUserPermission(session.userId, orgId, "audit.view")).allowed;
    if (!canViewHistory) return [];

    const db = getPrisma();
    const rows = await db.member_status_history.findMany({
      where: { organization_id: orgId, member_id: data.memberId },
      include: { app_users: { select: { full_name: true } } },
      orderBy: { created_at: "desc" },
    });
    return rows.map((h) => ({
      id: h.id,
      oldStatus: h.old_status,
      newStatus: h.new_status,
      reason: h.reason,
      notes: h.notes,
      effectiveAt: h.effective_at.toISOString(),
      changedByName: h.app_users?.full_name ?? "System",
      createdAt: h.created_at.toISOString(),
    }));
  });
