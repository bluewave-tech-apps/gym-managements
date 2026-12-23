import { queryOptions } from "@tanstack/react-query";
import { membershipKeys } from "@/lib/query-keys";
import {
  getMemberProfileFn,
  getMembershipSettingsFn,
  listMembersFn,
} from "@/server/functions/members";
import {
  getMembersDashboardSummaryFn,
  listMemberImportJobsFn,
  listPotentialDuplicatesFn,
} from "@/server/functions/member-admin";
import {
  listMemberDocumentsFn,
  listMemberDocumentTypesFn,
} from "@/server/functions/member-documents";
import { getMemberMedicalProfileFn } from "@/server/functions/member-medical";
import {
  listEmergencyContactsFn,
  listGeoCitiesFn,
  listGeoCountriesFn,
  listGeoGovernoratesFn,
  listMemberAddressesFn,
  listMemberConsentsFn,
  listMemberContactsFn,
  listMemberGuardiansFn,
  listMemberNotesFn,
  listMemberStatusHistoryFn,
  listMemberTagsFn,
} from "@/server/functions/member-relations";

export interface MemberListParams {
  branchId?: string | null;
  query?: string;
  status?: "pending" | "active" | "inactive" | "blocked" | "suspended" | "archived";
  gender?: "male" | "female" | "other" | "prefer_not_to_say";
  tagIds?: string[];
  subscriptionStatus?: "any" | "none" | "active" | "frozen" | "expired" | "scheduled" | "pending_payment";
  registeredFrom?: string;
  registeredTo?: string;
  dobFrom?: string;
  dobTo?: string;
  sortBy?: "created_at" | "member_number" | "first_name" | "status" | "joined_at";
  sortDir?: "asc" | "desc";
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
          gender: params.gender,
          tagIds: params.tagIds,
          subscriptionStatus: params.subscriptionStatus,
          registeredFrom: params.registeredFrom,
          registeredTo: params.registeredTo,
          dobFrom: params.dobFrom,
          dobTo: params.dobTo,
          sortBy: params.sortBy ?? "created_at",
          sortDir: params.sortDir ?? "desc",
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

export const membersDashboardQueryOptions = queryOptions({
  queryKey: membershipKeys.members.dashboard(),
  queryFn: () => getMembersDashboardSummaryFn({ data: {} }),
  staleTime: 30_000,
});

export function memberContactsQueryOptions(memberId: string) {
  return queryOptions({
    queryKey: membershipKeys.members.contacts(memberId),
    queryFn: () => listMemberContactsFn({ data: { memberId } }),
    enabled: Boolean(memberId),
  });
}

export function memberAddressesQueryOptions(memberId: string) {
  return queryOptions({
    queryKey: membershipKeys.members.addresses(memberId),
    queryFn: () => listMemberAddressesFn({ data: { memberId } }),
    enabled: Boolean(memberId),
  });
}

export function memberEmergencyQueryOptions(memberId: string) {
  return queryOptions({
    queryKey: membershipKeys.members.emergency(memberId),
    queryFn: () => listEmergencyContactsFn({ data: { memberId } }),
    enabled: Boolean(memberId),
  });
}

export function memberGuardiansQueryOptions(memberId: string) {
  return queryOptions({
    queryKey: membershipKeys.members.guardians(memberId),
    queryFn: () => listMemberGuardiansFn({ data: { memberId } }),
    enabled: Boolean(memberId),
  });
}

export function memberMedicalQueryOptions(memberId: string, enabled = true) {
  return queryOptions({
    queryKey: membershipKeys.members.medical(memberId),
    queryFn: () => getMemberMedicalProfileFn({ data: { memberId } }),
    enabled: Boolean(memberId) && enabled,
  });
}

export function memberDocumentsQueryOptions(memberId: string) {
  return queryOptions({
    queryKey: membershipKeys.members.documents(memberId),
    queryFn: () => listMemberDocumentsFn({ data: { memberId } }),
    enabled: Boolean(memberId),
  });
}

export const memberDocumentTypesQueryOptions = queryOptions({
  queryKey: membershipKeys.members.documentTypes(),
  queryFn: () => listMemberDocumentTypesFn({ data: {} }),
  staleTime: 5 * 60_000,
});

export function memberConsentsQueryOptions(memberId: string) {
  return queryOptions({
    queryKey: membershipKeys.members.consents(memberId),
    queryFn: () => listMemberConsentsFn({ data: { memberId } }),
    enabled: Boolean(memberId),
  });
}

export function memberNotesQueryOptions(memberId: string) {
  return queryOptions({
    queryKey: membershipKeys.members.notes(memberId),
    queryFn: () => listMemberNotesFn({ data: { memberId } }),
    enabled: Boolean(memberId),
  });
}

export function memberStatusHistoryQueryOptions(memberId: string) {
  return queryOptions({
    queryKey: membershipKeys.members.history(memberId),
    queryFn: () => listMemberStatusHistoryFn({ data: { memberId } }),
    enabled: Boolean(memberId),
  });
}

export function memberTagsQueryOptions(includeInactive = false) {
  return queryOptions({
    queryKey: [...membershipKeys.members.tags(), includeInactive],
    queryFn: () => listMemberTagsFn({ data: { includeInactive } }),
    staleTime: 60_000,
  });
}

export const potentialDuplicatesQueryOptions = queryOptions({
  queryKey: membershipKeys.members.duplicates(),
  queryFn: () => listPotentialDuplicatesFn({ data: {} }),
  staleTime: 30_000,
});

export const memberImportJobsQueryOptions = queryOptions({
  queryKey: membershipKeys.members.importJobs(),
  queryFn: () => listMemberImportJobsFn({ data: {} }),
  staleTime: 15_000,
});

export const geoCountriesQueryOptions = queryOptions({
  queryKey: membershipKeys.members.geoCountries(),
  queryFn: () => listGeoCountriesFn(),
  staleTime: 60 * 60_000,
});

export function geoGovernoratesQueryOptions(countryId?: string) {
  return queryOptions({
    queryKey: membershipKeys.members.geoGovernorates(countryId),
    queryFn: () => listGeoGovernoratesFn({ data: { countryId } }),
    enabled: Boolean(countryId),
    staleTime: 60 * 60_000,
  });
}

export function geoCitiesQueryOptions(governorateId?: string) {
  return queryOptions({
    queryKey: membershipKeys.members.geoCities(governorateId),
    queryFn: () => listGeoCitiesFn({ data: { governorateId } }),
    enabled: Boolean(governorateId),
    staleTime: 60 * 60_000,
  });
}
