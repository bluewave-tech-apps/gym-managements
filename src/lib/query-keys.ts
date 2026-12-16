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
