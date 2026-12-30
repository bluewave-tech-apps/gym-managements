/**
 * Query-key conventions (TanStack Query).
 *
 * Every feature owns a key factory under `src/features/<feature>/queries.ts`
 * built from `entityKey`. Rules:
 * - Keys are arrays starting with the resource name.
 * - List/detail/summary variants nest under the resource key so invalidation
 *   is hierarchical: invalidating `['members']` refreshes every member query.
 * - Query parameters that change identity (ids, filters, pagination) are
 *   included in the key so the cache never serves the wrong shape.
 */

export type QueryKey = readonly unknown[];

/** Base key for a resource, e.g. `entityKey('members')` → `['members']`. */
export function entityKey(resource: string): QueryKey {
  return [resource] as const;
}

/** List query key: `entityKey('members')` + `list` + params. */
export function listKey(resource: string, params?: unknown): QueryKey {
  return params === undefined ? [resource, "list"] : [resource, "list", params];
}

/** Detail query key: `entityKey('members')` + `detail` + id. */
export function detailKey(resource: string, id: string): QueryKey {
  return [resource, "detail", id];
}

/** Summary/aggregate query key: `entityKey('dashboard')` + `summary`. */
export function summaryKey(resource: string): QueryKey {
  return [resource, "summary"];
}

/** Canonical query keys for organization profile, settings, and currency impact. */
export const organizationKeys = {
  all: () => entityKey("organization"),
  details: (orgId?: string | null) =>
    ["organization", "details", orgId ?? "active"] as const,
  currencyImpact: (orgId?: string | null) =>
    ["organization", "currency-impact", orgId ?? "active"] as const,
} as const;

/** Canonical query keys for authorization & Membership Lifecycle domains. */
export const membershipKeys = {
  authorization: (orgId?: string | null, branchId?: string | null) =>
    ["authorization", orgId ?? "active", branchId ?? "all"] as const,
  membershipSettings: (orgId?: string | null) =>
    ["membership_settings", orgId ?? "active"] as const,
  members: {
    all: () => entityKey("members"),
    list: (params?: unknown) => listKey("members", params),
    detail: (id: string) => detailKey("members", id),
    dashboard: () => ["members", "dashboard"] as const,
    contacts: (id: string) => ["members", "detail", id, "contacts"] as const,
    addresses: (id: string) => ["members", "detail", id, "addresses"] as const,
    emergency: (id: string) => ["members", "detail", id, "emergency"] as const,
    guardians: (id: string) => ["members", "detail", id, "guardians"] as const,
    medical: (id: string) => ["members", "detail", id, "medical"] as const,
    documents: (id: string) => ["members", "detail", id, "documents"] as const,
    documentTypes: () => ["members", "document_types"] as const,
    consents: (id: string) => ["members", "detail", id, "consents"] as const,
    notes: (id: string) => ["members", "detail", id, "notes"] as const,
    history: (id: string) => ["members", "detail", id, "history"] as const,
    tags: () => ["members", "tags"] as const,
    duplicates: () => ["members", "duplicates"] as const,
    importJobs: () => ["members", "import_jobs"] as const,
    geoCountries: () => ["geo", "countries"] as const,
    geoGovernorates: (countryId?: string) => ["geo", "governorates", countryId ?? "all"] as const,
    geoCities: (govId?: string) => ["geo", "cities", govId ?? "all"] as const,
  },
  plans: {
    all: () => entityKey("membership_plans"),
    list: (params?: unknown) => listKey("membership_plans", params),
    detail: (id: string) => detailKey("membership_plans", id),
    benefitTypes: () => ["membership_benefit_types"] as const,
  },
  subscriptions: {
    all: () => entityKey("subscriptions"),
    list: (params?: unknown) => listKey("subscriptions", params),
    detail: (id: string) => detailKey("subscriptions", id),
    dashboard: (branchId?: string | null) => ["subscriptions", "dashboard", branchId ?? "all"] as const,
    entitlements: (id: string) => ["subscriptions", "detail", id, "entitlements"] as const,
    usage: (id: string, params?: unknown) => ["subscriptions", "detail", id, "usage", params ?? {}] as const,
    branchAccess: (id: string) => ["subscriptions", "detail", id, "branch_access"] as const,
    guestPasses: (id: string) => ["subscriptions", "detail", id, "guest_passes"] as const,
    freezes: (params?: unknown) => ["subscriptions", "freezes", params ?? {}] as const,
    freezeDetail: (id: string) => ["subscriptions", "freezes", "detail", id] as const,
    cancellations: (params?: unknown) => ["subscriptions", "cancellations", params ?? {}] as const,
    cancellationDetail: (id: string) => ["subscriptions", "cancellations", "detail", id] as const,
    allGuestPasses: (params?: unknown) => ["subscriptions", "guest_passes", params ?? {}] as const,
  },
  payments: {
    all: () => entityKey("payments"),
    list: (params?: unknown) => listKey("payments", params),
    detail: (id: string) => detailKey("payments", id),
    methods: () => ["payment_methods"] as const,
  },
  access: {
    all: () => entityKey("membership_access"),
    attempts: (params?: unknown) => ["membership_access", "attempts", params] as const,
    points: (params?: unknown) => ["membership_access", "points", params ?? {}] as const,
    devices: (params?: unknown) => ["membership_access", "devices", params ?? {}] as const,
    policies: (branchId?: string | null) => ["membership_access", "policies", branchId ?? "org_default"] as const,
  },
  attendance: {
    all: () => entityKey("attendance"),
    list: (params?: unknown) => listKey("attendance", params),
    detail: (id: string) => detailKey("attendance", id),
    dailyReport: (params?: unknown) => ["attendance", "daily_report", params] as const,
    analytics: (params?: unknown) => ["attendance", "analytics", params ?? {}] as const,
    staleSessions: (params?: unknown) => ["attendance", "stale_sessions", params ?? {}] as const,
    corrections: (params?: unknown) => ["attendance", "corrections", params ?? {}] as const,
    memberSummary: (memberId: string) => ["attendance", "member_summary", memberId] as const,
    memberQrCredentials: (memberId: string) => ["qr_credentials", "member", memberId] as const,
  },
  reports: {
    all: () => entityKey("membership_reports"),
    dashboard: (branchId?: string | null) => ["membership_reports", "dashboard", branchId ?? "all"] as const,
    financial: (params?: unknown) => ["membership_reports", "financial", params] as const,
    expiring: (params?: unknown) => ["membership_reports", "expiring", params] as const,
  },
  notifications: {
    all: () => entityKey("notifications"),
    list: (params?: unknown) => listKey("notifications", params),
    definitions: () => ["notification_definitions"] as const,
  },
} as const;

export const financeKeys = {
  overview: (params?: unknown) => ["finance", "overview", params ?? {}] as const,
  verifications: (params?: unknown) => ["finance", "verifications", params ?? {}] as const,
  invoices: {
    all: () => ["invoices"] as const,
    list: (params?: unknown) => listKey("invoices", params),
    detail: (id: string) => detailKey("invoices", id),
  },
  receipts: {
    all: () => ["receipts"] as const,
    list: (params?: unknown) => listKey("receipts", params),
    detail: (id: string) => detailKey("receipts", id),
  },
  refunds: {
    all: () => ["refunds"] as const,
    list: (params?: unknown) => listKey("refunds", params),
    approvals: (params?: unknown) => ["refunds", "approvals", params ?? {}] as const,
    detail: (id: string) => detailKey("refunds", id),
  },
  cashRegisters: {
    all: () => ["cash_registers"] as const,
    list: (params?: unknown) => listKey("cash_registers", params),
  },
  cashShifts: {
    all: () => ["cash_shifts"] as const,
    list: (params?: unknown) => listKey("cash_shifts", params),
    detail: (id: string) => detailKey("cash_shifts", id),
    active: (branchId?: string | null) => ["cash_shifts", "active", branchId ?? "all"] as const,
  },
  reconciliations: {
    all: () => ["cash_reconciliations"] as const,
    list: (params?: unknown) => listKey("cash_reconciliations", params),
  },
  discounts: {
    all: () => ["discounts"] as const,
    list: (params?: unknown) => listKey("discounts", params),
    usage: (id: string) => ["discounts", "detail", id, "usage"] as const,
  },
  settings: (orgId?: string | null) => ["financial_settings", orgId ?? "active"] as const,
  reports: (reportType: string, params?: unknown) => ["financial_reports", reportType, params ?? {}] as const,
  integrations: (params?: unknown) => ["financial_integrations", params ?? {}] as const,
} as const;

export const schedulingKeys = {
  all: () => entityKey("class_scheduling"),
  dashboard: (branchId?: string | null) => ["class_scheduling", "dashboard", branchId ?? "all"] as const,
  sessions: {
    all: () => ["class_scheduling", "sessions"] as const,
    list: (params?: unknown) => ["class_scheduling", "sessions", "list", params ?? {}] as const,
    detail: (id: string) => ["class_scheduling", "sessions", "detail", id] as const,
  },
  series: {
    all: () => ["class_scheduling", "series"] as const,
    list: (params?: unknown) => ["class_scheduling", "series", "list", params ?? {}] as const,
    detail: (id: string) => ["class_scheduling", "series", "detail", id] as const,
  },
  conflicts: (params?: unknown) => ["class_scheduling", "conflicts", params ?? {}] as const,
  exceptions: (params?: unknown) => ["class_scheduling", "exceptions", params ?? {}] as const,
  history: (params?: unknown) => ["class_scheduling", "history", params ?? {}] as const,
  settings: (branchId?: string | null) => ["class_scheduling", "settings", branchId ?? "org_default"] as const,
  closures: (branchId?: string | null) => ["branches", "closures", branchId ?? "all"] as const,
} as const;

export const facilityKeys = {
  all: () => entityKey("facilities"),
  list: (params?: unknown) => listKey("facilities", params),
  detail: (id: string) => detailKey("facilities", id),
  types: () => ["facilities", "types"] as const,
  equipment: (params?: unknown) => ["facilities", "equipment", params ?? {}] as const,
  maintenance: (params?: unknown) => ["facilities", "maintenance", params ?? {}] as const,
} as const;

export const trainerKeys = {
  all: () => entityKey("trainers"),
  list: (params?: unknown) => listKey("trainers", params),
  detail: (id: string) => detailKey("trainers", id),
  employees: () => ["trainers", "employees"] as const,
} as const;

export const classKeys = {
  all: () => entityKey("classes"),
  list: (params?: unknown) => listKey("classes", params),
  detail: (id: string) => detailKey("classes", id),
  catalogs: () => ["classes", "catalogs"] as const,
} as const;

export const programKeys = {
  all: () => entityKey("training_programs"),
  list: (params?: unknown) => listKey("training_programs", params),
  detail: (id: string) => detailKey("training_programs", id),
  catalogs: () => ["training_programs", "catalogs"] as const,
  versions: (programId: string) => ["training_programs", "versions", programId] as const,
  versionDetail: (versionId: string) => ["training_programs", "version", versionId] as const,
  goals: () => ["training_programs", "goals"] as const,
  settings: (branchId?: string | null) =>
    ["training_programs", "settings", branchId ?? "org_default"] as const,
  audit: (params?: unknown) => ["training_programs", "audit", params ?? {}] as const,
} as const;

export const exerciseKeys = {
  all: () => entityKey("exercises"),
  list: (params?: unknown) => listKey("exercises", params),
  detail: (id: string) => detailKey("exercises", id),
  catalogs: () => ["exercises", "catalogs"] as const,
} as const;

export const assessmentKeys = {
  all: () => entityKey("assessments"),
  list: (params?: unknown) => listKey("assessments", params),
  detail: (id: string) => detailKey("assessments", id),
  validForMember: (memberId: string) => ["assessments", "valid", memberId] as const,
} as const;

export const assignmentKeys = {
  all: () => entityKey("program_assignments"),
  list: (params?: unknown) => listKey("program_assignments", params),
  detail: (id: string) => detailKey("program_assignments", id),
  snapshot: (id: string) => ["program_assignments", "snapshot", id] as const,
  audit: (id: string) => ["program_assignments", "audit", id] as const,
} as const;
