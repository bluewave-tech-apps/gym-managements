import type { ClientErrorBody } from "@/lib/errors";

/**
 * Standard envelope for server-function responses.
 *
 * Server functions return their payload directly on success (typed), and
 * throw `AppError` on failure; `toClientError` maps failures into
 * `ApiFailure` when an HTTP-shaped payload is needed.
 */
export interface ApiSuccess<TData> {
  success: true;
  data: TData;
  error: null;
}

export interface ApiFailure {
  success: false;
  data: null;
  error: ClientErrorBody;
}

export type ApiResponse<TData> = ApiSuccess<TData> | ApiFailure;

/** Pagination metadata returned by list endpoints (server-side paging). */
export interface PaginationMeta {
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
}

/** A page of results plus its metadata. */
export interface PaginatedResult<TItem> {
  items: TItem[];
  pagination: PaginationMeta;
}

/** Sort direction shared by list screens and server functions. */
export type SortDirection = "asc" | "desc";

/** Common list request parameters (validated with Zod on the server). */
export interface ListParams {
  page: number;
  pageSize: number;
  query?: string;
  sortBy?: string;
  sortDir?: SortDirection;
}

/** JSON-serializable types compatible with TanStack Start server functions. */
export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonObject | JsonValue[];
export type JsonObject = { [key: string]: JsonValue };
