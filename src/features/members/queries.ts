import { queryOptions } from "@tanstack/react-query";
import { membershipKeys } from "@/lib/query-keys";
import {
  getMemberProfileFn,
  getMembershipSettingsFn,
  listMembersFn,
} from "@/server/functions/members";

export interface MemberListParams {
  branchId?: string | null;
  query?: string;
  status?: "pending" | "active" | "inactive" | "blocked" | "suspended" | "archived";
  page?: number;
  pageSize?: number;
}

export function membersListQueryOptions(params: MemberListParams = {}) {
  return queryOptions({
    queryKey: membershipKeys.members.list(params),
    queryFn: () =>
      listMembersFn({
        data: {
          branchId: params.branchId ?? null,
          query: params.query || undefined,
          status: params.status,
          page: params.page ?? 1,
          pageSize: params.pageSize ?? 25,
        },
      }),
    staleTime: 15_000,
  });
}

export function memberProfileQueryOptions(memberId: string) {
  return queryOptions({
    queryKey: membershipKeys.members.detail(memberId),
    queryFn: () => getMemberProfileFn({ data: { memberId } }),
    enabled: Boolean(memberId),
  });
}

export const membershipSettingsQueryOptions = queryOptions({
  queryKey: membershipKeys.membershipSettings(),
  queryFn: () => getMembershipSettingsFn({ data: {} }),
  staleTime: 30_000,
});
