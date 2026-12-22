import { queryOptions } from "@tanstack/react-query";
import { entityKey, detailKey } from "@/lib/query-keys";
import {
  getInvitationPreviewFn,
  getMfaFactorsFn,
  getMyRegistrationRequestsFn,
  getSessionFn,
} from "@/server/functions/auth";

export const sessionQueryOptions = queryOptions({
  queryKey: entityKey("session"),
  queryFn: () => getSessionFn(),
  staleTime: 60_000,
});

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
