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
  },
  attendance: {
    all: () => entityKey("attendance"),
    list: (params?: unknown) => listKey("attendance", params),
    dailyReport: (params?: unknown) => ["attendance", "daily_report", params] as const,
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
