import { queryOptions } from "@tanstack/react-query";
import type { ListEmployeesParams } from "@/features/employees/schemas";
import {
  getEmployeeDetailFn,
  getEmployeeFormOptionsFn,
  getNextEmployeeNumberFn,
  listEmployeesFn,
  listInvitationsFn,
  listRegistrationRequestsFn,
} from "@/server/functions/employees";

export const employeeKeys = {
  all: ["employees"] as const,
  lists: () => [...employeeKeys.all, "list"] as const,
  list: (params: Partial<ListEmployeesParams>) => [...employeeKeys.lists(), params] as const,
  details: () => [...employeeKeys.all, "detail"] as const,
  detail: (employeeId: string) => [...employeeKeys.details(), employeeId] as const,
  formOptions: () => [...employeeKeys.all, "form-options"] as const,
  nextNumber: () => [...employeeKeys.all, "next-number"] as const,
  invitations: (params: Record<string, unknown>) => [...employeeKeys.all, "invitations", params] as const,
  requests: (status?: string) => [...employeeKeys.all, "requests", status ?? "all"] as const,
};

export const employeesListQueryOptions = (params: Partial<ListEmployeesParams> = {}) =>
  queryOptions({
    queryKey: employeeKeys.list(params),
    queryFn: () => listEmployeesFn({ data: params }),
  });

export const employeeDetailQueryOptions = (employeeId: string) =>
  queryOptions({
    queryKey: employeeKeys.detail(employeeId),
    queryFn: () => getEmployeeDetailFn({ data: { employeeId } }),
  });

export const employeeFormOptionsQueryOptions = () =>
  queryOptions({
    queryKey: employeeKeys.formOptions(),
    queryFn: () => getEmployeeFormOptionsFn({ data: {} }),
    staleTime: 60_000,
  });

export const nextEmployeeNumberQueryOptions = () =>
  queryOptions({
    queryKey: employeeKeys.nextNumber(),
    queryFn: () => getNextEmployeeNumberFn({ data: {} }),
    staleTime: 0,
  });

export const invitationsListQueryOptions = (params: {
  query?: string;
  status?: "pending" | "accepted" | "expired" | "revoked";
  page?: number;
  pageSize?: number;
} = {}) =>
  queryOptions({
    queryKey: employeeKeys.invitations(params),
    queryFn: () => listInvitationsFn({ data: params }),
  });

export const registrationRequestsQueryOptions = (status?: string) =>
  queryOptions({
    queryKey: employeeKeys.requests(status),
    queryFn: () => listRegistrationRequestsFn({ data: status ? { status } : {} }),
  });
