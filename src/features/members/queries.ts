import { queryOptions } from "@tanstack/react-query";
import { listMembers, type ListMembersInput } from "@/server/functions/members";
import { listKey } from "@/lib/query-keys";

/**
 * Members list query options (server-side pagination/filtering/sorting).
 * The full params object is part of the key, so every page/filter
 * combination caches independently and invalidates with the list prefix.
 */
export function membersQueryOptions(params: ListMembersInput) {
  return queryOptions({
    queryKey: listKey("members", params),
    queryFn: () => listMembers({ data: params }),
  });
}
