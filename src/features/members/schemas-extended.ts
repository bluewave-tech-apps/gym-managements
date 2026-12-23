import { z } from "zod";
import { duplicatePolicyEnum, memberStatusEnum } from "./schemas";

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD format")
  .refine((val) => {
    const d = new Date(`${val}T00:00:00Z`);
    return !Number.isNaN(d.getTime());
  }, "Invalid date");

const nonFutureIsoDate = isoDate.refine((val) => {
  const today = new Date().toISOString().slice(0, 10);
  return val <= today;
}, "Date of birth cannot be in the future");

export const contactTypeEnum = z.enum(["phone", "email", "whatsapp"]);
export const addressTypeEnum = z.enum(["home", "work", "billing", "other"]);
export const consentTypeEnum = z.enum([
  "privacy",
  "member_agreement",
  "terms",
  "marketing",
  "guardian",
  "other",
]);
export const consentStatusEnum = z.enum(["accepted", "revoked"]);
export const noteTypeEnum = z.enum([
  "general",
  "administrative",
  "follow_up",
  "warning",
  "medical_ref",
]);
export const noteVisibilityEnum = z.enum(["internal", "restricted"]);
export const genderEnum = z.enum([
  "male",
  "female",
  "other",
  "prefer_not_to_say",
]);

export const extendedMemberSearchSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    branchId: z.string().uuid().nullable().optional(),
    query: z.string().trim().max(120).optional(),
    status: memberStatusEnum.optional(),
    gender: genderEnum.optional(),
    tagIds: z.array(z.string().uuid()).max(20).optional(),
    subscriptionStatus: z
      .enum(["any", "none", "active", "frozen", "expired", "scheduled", "pending_payment"])
      .optional(),
    registeredFrom: isoDate.optional(),
    registeredTo: isoDate.optional(),
    dobFrom: isoDate.optional(),
    dobTo: isoDate.optional(),
    sortBy: z
      .enum(["created_at", "member_number", "first_name", "status", "joined_at"])
      .default("created_at"),
    sortDir: z.enum(["asc", "desc"]).default("desc"),
    page: z.number().int().min(1).default(1),
    pageSize: z.number().int().min(1).max(100).default(25),
  })
  .strict();

export const wizardRegisterMemberSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    registrationBranchId: z.string().uuid(),
    preferredBranchId: z.string().uuid().optional().nullable(),
    memberNumber: z.string().trim().min(1).max(32).optional(),
    firstName: z.string().trim().min(1, "First name is required").max(100),
    middleName: z.string().trim().max(100).optional().nullable(),
    lastName: z.string().trim().min(1, "Last name is required").max(100),
    dateOfBirth: nonFutureIsoDate.optional().nullable(),
    gender: genderEnum.optional().nullable(),
    nationalityCountryId: z.string().uuid().optional().nullable(),
    nationalId: z.string().trim().max(64).optional().nullable(),
    primaryPhone: z.string().trim().min(6, "Primary phone is required").max(32),
    alternativePhone: z.string().trim().max(32).optional().nullable(),
    whatsappPhone: z.string().trim().max(32).optional().nullable(),
    email: z.string().trim().toLowerCase().email().max(254).optional().nullable(),
    preferredContactMethod: contactTypeEnum.default("phone"),
    address: z
      .object({
        countryId: z.string().uuid().optional().nullable(),
        governorateId: z.string().uuid().optional().nullable(),
        cityId: z.string().uuid().optional().nullable(),
        governorateText: z.string().trim().max(100).optional().nullable(),
        cityText: z.string().trim().max(100).optional().nullable(),
        district: z.string().trim().max(100).optional().nullable(),
        street: z.string().trim().max(250).optional().nullable(),
        buildingNumber: z.string().trim().max(40).optional().nullable(),
        apartmentNumber: z.string().trim().max(40).optional().nullable(),
        postalCode: z.string().trim().max(20).optional().nullable(),
        addressType: addressTypeEnum.default("home"),
      })
      .optional()
      .nullable(),
    emergencyContact: z
      .object({
        contactName: z.string().trim().min(1).max(150),
        relationship: z.string().trim().min(1).max(60).default("other"),
        primaryPhone: z.string().trim().min(6).max(32),
        secondaryPhone: z.string().trim().max(32).optional().nullable(),
        notes: z.string().trim().max(500).optional().nullable(),
      })
      .optional()
      .nullable(),
    guardian: z
      .object({
        fullName: z.string().trim().min(2).max(150),
        phone: z.string().trim().min(6).max(32),
        email: z.string().trim().toLowerCase().email().max(254).optional().nullable(),
        nationalId: z.string().trim().max(64).optional().nullable(),
        relationshipType: z.string().trim().min(1).max(60).default("parent"),
        consentGranted: z.boolean().default(false),
      })
      .optional()
      .nullable(),
    consents: z
      .object({
        privacyAccepted: z.boolean().default(false),
        memberAgreementAccepted: z.boolean().default(false),
        termsAccepted: z.boolean().default(false),
        marketingAccepted: z.boolean().default(false),
        consentVersion: z.string().trim().max(20).default("1.0"),
      })
      .default({
        privacyAccepted: false,
        memberAgreementAccepted: false,
        termsAccepted: false,
        marketingAccepted: false,
        consentVersion: "1.0",
      }),
    tagIds: z.array(z.string().uuid()).max(20).default([]),
    notes: z.string().trim().max(2000).optional().nullable(),
    issueQrCredential: z.boolean().optional(),
    sendInvitation: z.boolean().default(false),
    confirmDuplicateOverride: z.boolean().default(false),
    duplicateOverrideReason: z.string().trim().max(500).optional().nullable(),
    avatarUpload: z
      .object({
        fileName: z.string().trim().min(1).max(200),
        mimeType: z.string().trim().min(3).max(100),
        base64Data: z.string().min(10).max(8_000_000),
      })
      .optional()
      .nullable(),
  })
  .strict();

export const extendedMembershipSettingsSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    requireNationalId: z.boolean(),
    requireVerifiedAccountForActiveMember: z.boolean(),
    duplicatePhonePolicy: duplicatePolicyEnum,
    duplicateNationalIdPolicy: duplicatePolicyEnum,
    multiBranchAccessMode: z.enum([
      "all_branches",
      "home_branch_only",
      "selected_branches",
    ]),
    defaultTaxRatePercent: z.number().min(0).max(100),
    maxAutoDiscountPercent: z.number().min(0).max(100),
    expiringSoonDays: z.number().int().min(1).max(60),
    qrAutoIssueOnMemberCreate: z.boolean(),
    memberCodePrefix: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9]{2,8}$/),
    subscriptionCodePrefix: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9]{2,8}$/),
    paymentCodePrefix: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9]{2,8}$/),
    refundCodePrefix: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9]{2,8}$/),
    // Extended Members Management policies
    autoGenerateMemberCode: z.boolean(),
    memberCodeFormat: z
      .string()
      .trim()
      .regex(/^[A-Z0-9_\-{}:]{5,40}$/)
      .refine((v) => v.includes("{SEQ"), "Format must include {SEQ} or {SEQ:n}"),
    requireDateOfBirth: z.boolean(),
    requireProfilePhoto: z.boolean(),
    duplicateDetectionEnabled: z.boolean(),
    allowSharedPhones: z.boolean(),
    guardianRequiredForMinors: z.boolean(),
    minorAgeThreshold: z.number().int().min(12).max(25),
    medicalProfileEnabled: z.boolean(),
    memberAgreementRequired: z.boolean(),
    privacyConsentRequired: z.boolean(),
    enableMemberTags: z.boolean(),
    enableMemberNotes: z.boolean(),
    enableImport: z.boolean(),
    enableExport: z.boolean(),
    enableMemberMerge: z.boolean(),
    defaultCountryCode: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{2}$/),
  })
  .strict();

export const memberContactUpsertSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    memberId: z.string().uuid(),
    contactId: z.string().uuid().optional(),
    contactType: contactTypeEnum,
    contactValue: z.string().trim().min(3).max(254),
    isPrimary: z.boolean().default(false),
    isVerified: z.boolean().default(false),
  })
  .strict();

export const memberAddressUpsertSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    memberId: z.string().uuid(),
    addressId: z.string().uuid().optional(),
    countryId: z.string().uuid().optional().nullable(),
    governorateId: z.string().uuid().optional().nullable(),
    cityId: z.string().uuid().optional().nullable(),
    governorateText: z.string().trim().max(100).optional().nullable(),
    cityText: z.string().trim().max(100).optional().nullable(),
    district: z.string().trim().max(100).optional().nullable(),
    street: z.string().trim().max(250).optional().nullable(),
    buildingNumber: z.string().trim().max(40).optional().nullable(),
    apartmentNumber: z.string().trim().max(40).optional().nullable(),
    postalCode: z.string().trim().max(20).optional().nullable(),
    addressType: addressTypeEnum.default("home"),
    isPrimary: z.boolean().default(false),
  })
  .strict();

export const memberEmergencyUpsertSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    memberId: z.string().uuid(),
    emergencyContactId: z.string().uuid().optional(),
    contactName: z.string().trim().min(1).max(150),
    relationship: z.string().trim().min(1).max(60).default("other"),
    primaryPhone: z.string().trim().min(6).max(32),
    secondaryPhone: z.string().trim().max(32).optional().nullable(),
    isPrimary: z.boolean().default(false),
    notes: z.string().trim().max(500).optional().nullable(),
  })
  .strict();

export const memberGuardianLinkSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    memberId: z.string().uuid(),
    guardianId: z.string().uuid().optional(),
    fullName: z.string().trim().min(2).max(150),
    phone: z.string().trim().min(6).max(32),
    email: z.string().trim().toLowerCase().email().max(254).optional().nullable(),
    nationalId: z.string().trim().max(64).optional().nullable(),
    notes: z.string().trim().max(500).optional().nullable(),
    relationshipType: z.string().trim().min(1).max(60),
    isPrimary: z.boolean().default(false),
    consentStatus: z.enum(["pending", "granted", "revoked"]).default("pending"),
    consentDate: isoDate.optional().nullable(),
  })
  .strict();

export const memberMedicalUpsertSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    memberId: z.string().uuid(),
    hasMedicalConditions: z.boolean(),
    medicalNotes: z.string().trim().max(3000).optional().nullable(),
    allergies: z.string().trim().max(1500).optional().nullable(),
    physicalRestrictions: z.string().trim().max(1500).optional().nullable(),
    emergencyMedicalNotes: z.string().trim().max(1500).optional().nullable(),
  })
  .strict();

export const memberDocumentUploadSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    memberId: z.string().uuid(),
    documentTypeId: z.string().uuid(),
    fileName: z.string().trim().min(1).max(200),
    mimeType: z.string().trim().min(3).max(120),
    base64Data: z.string().min(10).max(15_000_000),
    expiryDate: isoDate.optional().nullable(),
  })
  .strict();

export const memberDocumentUpdateSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    memberId: z.string().uuid(),
    documentId: z.string().uuid(),
    documentTypeId: z.string().uuid().optional(),
    expiryDate: isoDate.optional().nullable(),
    status: z.enum(["active", "expired", "archived"]).optional(),
  })
  .strict();

export const memberAvatarUploadSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    memberId: z.string().uuid(),
    fileName: z.string().trim().min(1).max(200),
    mimeType: z.string().trim().min(3).max(100),
    base64Data: z.string().min(10).max(8_000_000),
  })
  .strict();

export const memberConsentCreateSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    memberId: z.string().uuid(),
    consentType: consentTypeEnum,
    consentVersion: z.string().trim().min(1).max(20).default("1.0"),
    status: consentStatusEnum,
    evidenceDocumentId: z.string().uuid().optional().nullable(),
    notes: z.string().trim().max(500).optional().nullable(),
  })
  .strict();

export const memberNoteCreateSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    memberId: z.string().uuid(),
    noteId: z.string().uuid().optional(),
    noteType: noteTypeEnum.default("general"),
    content: z.string().trim().min(1).max(3000),
    visibility: noteVisibilityEnum.default("internal"),
  })
  .strict();

export const memberTagUpsertSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    tagId: z.string().uuid().optional(),
    code: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9_]{2,40}$/, "Use lowercase letters, numbers, underscores"),
    nameEn: z.string().trim().min(1).max(80),
    nameAr: z.string().trim().min(1).max(80),
    color: z
      .string()
      .trim()
      .regex(/^#[0-9a-fA-F]{6}$/, "Use hex color like #2563eb"),
    isActive: z.boolean().default(true),
  })
  .strict();

export const memberTagAssignSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    memberId: z.string().uuid(),
    tagId: z.string().uuid(),
  })
  .strict();

export const memberDuplicateCheckSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    excludeMemberId: z.string().uuid().optional(),
    firstName: z.string().trim().max(100).default(""),
    lastName: z.string().trim().max(100).default(""),
    dateOfBirth: isoDate.optional().nullable(),
    primaryPhone: z.string().trim().max(32).optional().nullable(),
    email: z.string().trim().max(254).optional().nullable(),
    nationalId: z.string().trim().max(64).optional().nullable(),
  })
  .strict();

export const mergeMembersSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    sourceMemberId: z.string().uuid(),
    targetMemberId: z.string().uuid(),
    reason: z.string().trim().min(5, "Merge reason must be at least 5 characters").max(500),
    confirmIrreversible: z.literal(true),
  })
  .strict();

export const memberImportPreviewSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    fileName: z.string().trim().min(1).max(200),
    fileFormat: z.enum(["csv", "xlsx"]),
    base64Data: z.string().min(1).max(15_000_000),
    columnMapping: z.record(z.string(), z.string()).optional(),
  })
  .strict();

export const memberImportExecuteSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    fileName: z.string().trim().min(1).max(200),
    fileFormat: z.enum(["csv", "xlsx"]),
    base64Data: z.string().min(1).max(15_000_000),
    columnMapping: z.record(z.string(), z.string()),
    defaultBranchId: z.string().uuid(),
    skipDuplicates: z.boolean().default(true),
  })
  .strict();

export const memberExportSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    format: z.enum(["csv", "xlsx"]).default("csv"),
    branchId: z.string().uuid().nullable().optional(),
    status: memberStatusEnum.optional(),
    includeSensitive: z.boolean().default(false),
  })
  .strict();

export const memberSelfUpdateSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    alternativePhone: z.string().trim().max(32).optional().nullable(),
    address: z.string().trim().max(500).optional().nullable(),
    emergencyContactName: z.string().trim().max(150).optional().nullable(),
    emergencyContactPhone: z.string().trim().max(32).optional().nullable(),
    preferredContactMethod: contactTypeEnum.optional(),
  })
  .strict();

export const memberDeleteSubEntitySchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    memberId: z.string().uuid(),
    id: z.string().uuid(),
  })
  .strict();

export const geoFilterSchema = z
  .object({
    countryId: z.string().uuid().optional(),
    governorateId: z.string().uuid().optional(),
  })
  .strict();
