import { queryOptions, type QueryClient } from "@tanstack/react-query";
import { entityKey, detailKey, membershipKeys } from "@/lib/query-keys";
import {
  getInvitationPreviewFn,
  getMfaFactorsFn,
  getMyRegistrationRequestsFn,
  getSessionFn,
} from "@/server/functions/auth";
import { getMyAuthorizationContextFn } from "@/server/functions/rbac";

export const sessionQueryOptions = queryOptions({
  queryKey: entityKey("session"),
  queryFn: () => getSessionFn(),
  staleTime: 60_000,
});

export function authorizationQueryOptions(branchId?: string | null) {
  return queryOptions({
    queryKey: membershipKeys.authorization(null, branchId ?? null),
    queryFn: () => getMyAuthorizationContextFn({ data: { branchId: branchId ?? null } }),
    staleTime: 30_000,
  });
}

export async function invalidateAuthorization(queryClient: QueryClient): Promise<void> {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: ["authorization"] }),
    queryClient.invalidateQueries({ queryKey: ["navigation"] }),
  ]);
}

export const mfaFactorsQueryOptions = queryOptions({
  queryKey: entityKey("mfa-factors"),
  queryFn: () => getMfaFactorsFn(),
  staleTime: 10_000,
});

export const myRegistrationRequestsQueryOptions = queryOptions({
  queryKey: entityKey("my-registration-requests"),
  queryFn: () => getMyRegistrationRequestsFn(),
});

export function invitationPreviewQueryOptions(token: string) {
  return queryOptions({
    queryKey: detailKey("invitation-preview", token),
    queryFn: () => getInvitationPreviewFn({ data: { token } }),
    enabled: token.length >= 20,
    retry: false,
  });
}
