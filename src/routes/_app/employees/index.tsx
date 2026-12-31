import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { Eye, MailPlus, UserPlus } from "lucide-react";
import { APP_NAME } from "@/config/app";
import { ProtectedRoute } from "@/components/auth/permission-guard";
import { DataTable } from "@/components/shared/data-table";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  ApprovalStatusBadge,
  EmployeeStatusBadge,
  InvitationStatusBadge,
  MfaStatusBadge,
} from "@/features/employees/components/employee-status-badges";
import {
  employeeFormOptionsQueryOptions,
  employeesListQueryOptions,
} from "@/features/employees/queries";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useAuthorization } from "@/hooks/use-permission";
import { useI18n } from "@/lib/i18n";
import { formatLocaleDate, formatLocaleDateTime } from "@/lib/i18n-utils";
import type { EmployeeRow } from "@/server/functions/employees";

export const Route = createFileRoute("/_app/employees/")({
  head: () => ({ meta: [{ title: `Employees · ${APP_NAME}` }] }),
  component: () => (
    <ProtectedRoute permission="employees.view">
      <EmployeesPage />
    </ProtectedRoute>
  ),
});

function EmployeesPage() {
  useDocumentTitle("emp.title");
  const { locale, t } = useI18n();
  const auth = useAuthorization();

  const [search, setSearch] = React.useState("");
  const [branchId, setBranchId] = React.useState("all");
  const [roleId, setRoleId] = React.useState("all");
  const [status, setStatus] = React.useState("all");
  const [approvalStatus, setApprovalStatus] = React.useState("all");
  const [mfaStatus, setMfaStatus] = React.useState("all");
  const [sortBy, setSortBy] = React.useState<
    "created_at" | "employee_number" | "full_name" | "status" | "hire_date"
  >("created_at");
  const [page, setPage] = React.useState(1);

  const optionsQuery = useQuery(employeeFormOptionsQueryOptions());
  const query = useQuery(
    employeesListQueryOptions({
      query: search.trim() || undefined,
      branchId: branchId === "all" ? undefined : branchId,
      roleId: roleId === "all" ? undefined : roleId,
      status:
        status === "all"
          ? undefined
          : (status as "pending" | "active" | "suspended" | "terminated"),
      approvalStatus:
        approvalStatus === "all"
          ? undefined
          : (approvalStatus as "pending" | "approved" | "rejected"),
      mfaStatus: mfaStatus === "all" ? undefined : (mfaStatus as "enrolled" | "not_enrolled"),
      sortBy,
      sortDir: sortBy === "created_at" ? "desc" : "asc",
      page,
      pageSize: 20,
    }),
  );

  const canCreate = auth.hasPermission("employees.create");
  const canInvite = auth.hasPermission("employees.invite");

  const columns = React.useMemo<ColumnDef<EmployeeRow>[]>(
    () => [
      {
        accessorKey: "employeeNumber",
        header: t("emp.colNumber"),
        cell: ({ row }) => (
          <Link
            to="/employees/$employeeId"
            params={{ employeeId: row.original.id }}
            className="font-mono text-xs font-medium text-primary hover:underline"
            dir="ltr"
          >
            {row.original.employeeNumber}
          </Link>
        ),
      },
      {
        accessorKey: "fullName",
        header: t("emp.colName"),
        cell: ({ row }) => (
          <div>
            <div className="font-medium">{row.original.fullName}</div>
            <div className="text-xs text-muted-foreground">
              {row.original.email ?? row.original.jobTitle}
            </div>
          </div>
        ),
      },
      {
        id: "roles",
        header: t("emp.colRole"),
        cell: ({ row }) => (
          <div className="flex max-w-44 flex-wrap gap-1">
            {row.original.roles.length > 0 ? (
              row.original.roles.map((r, i) => (
                <Badge key={`${r.id}-${i}`} variant="outline" className="text-[10px]">
                  {r.name}
                </Badge>
              ))
            ) : (
              <span className="text-xs text-muted-foreground">—</span>
            )}
          </div>
        ),
      },
      {
        accessorKey: "primaryBranchName",
        header: t("emp.colBranch"),
        cell: ({ row }) => (
          <div className="text-xs">
            <div>{row.original.primaryBranchName ?? "—"}</div>
            {row.original.branchCount > 1 ? (
              <span className="text-muted-foreground">+{row.original.branchCount - 1}</span>
            ) : null}
          </div>
        ),
      },
      {
        accessorKey: "status",
        header: t("emp.colStatus"),
        cell: ({ row }) => <EmployeeStatusBadge status={row.original.status} />,
      },
      {
        accessorKey: "approvalStatus",
        header: t("emp.colApproval"),
        cell: ({ row }) => <ApprovalStatusBadge status={row.original.approvalStatus} />,
      },
      {
        accessorKey: "invitationStatus",
        header: t("emp.colInvitation"),
        cell: ({ row }) => <InvitationStatusBadge status={row.original.invitationStatus} />,
      },
      {
        id: "mfa",
        header: t("emp.colMfa"),
        cell: ({ row }) => (
          <MfaStatusBadge
            enrolled={row.original.mfaEnrolled}
            hasAccount={Boolean(row.original.userId)}
          />
        ),
      },
      {
        accessorKey: "lastLoginAt",
        header: t("emp.colLastLogin"),
        cell: ({ row }) =>
          row.original.lastLoginAt
            ? formatLocaleDateTime(row.original.lastLoginAt, locale)
            : "—",
      },
      {
        accessorKey: "createdAt",
        header: t("emp.colCreated"),
        cell: ({ row }) => formatLocaleDate(row.original.createdAt, locale),
      },
      {
        id: "actions",
        header: t("emp.colActions"),
        cell: ({ row }) => (
          <Button asChild size="sm" variant="ghost">
            <Link to="/employees/$employeeId" params={{ employeeId: row.original.id }}>
              <Eye className="size-4" aria-hidden="true" />
              <span className="sr-only">{t("emp.viewDetails")}</span>
            </Link>
          </Button>
        ),
      },
    ],
    [locale, t],
  );

  if (query.isError) {
    return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  }

  const summary = query.data?.summary;
  const pagination = query.data?.pagination;

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("emp.title")}
        description={t("emp.subtitle")}
        actions={
          <div className="flex flex-wrap gap-2">
            {canCreate && canInvite ? (
              <Button asChild variant="outline">
                <Link to="/employees/new" search={{ mode: "invite" }}>
                  <MailPlus className="size-4" aria-hidden="true" />
                  {t("emp.inviteButton")}
                </Link>
              </Button>
            ) : null}
            {canCreate ? (
              <Button asChild>
                <Link to="/employees/new" search={{ mode: "direct" }}>
                  <UserPlus className="size-4" aria-hidden="true" />
                  {t("emp.addButton")}
                </Link>
              </Button>
            ) : null}
          </div>
        }
      />

      {summary ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {[
            { label: t("emp.kpiTotal"), value: summary.total },
            { label: t("emp.kpiActive"), value: summary.active },
            { label: t("emp.kpiPending"), value: summary.pending },
            { label: t("emp.kpiSuspended"), value: summary.suspended },
            { label: t("emp.kpiMfaPending"), value: summary.mfaPending },
          ].map((item) => (
            <Card key={item.label}>
              <CardContent className="p-4">
                <div className="text-xs text-muted-foreground">{item.label}</div>
                <div className="mt-1 text-2xl font-semibold tabular-nums">{item.value}</div>
              </CardContent>
            </Card>
          ))}
        </div>
      ) : null}

      <div className="grid gap-3 md:grid-cols-3 lg:grid-cols-6">
        <Input
          className="md:col-span-2"
          placeholder={t("emp.searchPlaceholder")}
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
        />
        <Select
          value={branchId}
          onValueChange={(v) => {
            setBranchId(v);
            setPage(1);
          }}
        >
          <SelectTrigger>
            <SelectValue placeholder={t("emp.allBranches")} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("emp.allBranches")}</SelectItem>
            {(optionsQuery.data?.branches ?? []).map((b) => (
              <SelectItem key={b.id} value={b.id}>
                {b.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={roleId}
          onValueChange={(v) => {
            setRoleId(v);
            setPage(1);
          }}
        >
          <SelectTrigger>
            <SelectValue placeholder={t("emp.allRoles")} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("emp.allRoles")}</SelectItem>
            {(optionsQuery.data?.roles ?? []).map((r) => (
              <SelectItem key={r.id} value={r.id}>
                {r.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={status}
          onValueChange={(v) => {
            setStatus(v);
            setPage(1);
          }}
        >
          <SelectTrigger>
            <SelectValue placeholder={t("emp.allStatuses")} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("emp.allStatuses")}</SelectItem>
            <SelectItem value="active">{t("emp.status.active")}</SelectItem>
            <SelectItem value="pending">{t("emp.status.pending")}</SelectItem>
            <SelectItem value="suspended">{t("emp.status.suspended")}</SelectItem>
            <SelectItem value="terminated">{t("emp.status.terminated")}</SelectItem>
          </SelectContent>
        </Select>
        <Select
          value={mfaStatus}
          onValueChange={(v) => {
            setMfaStatus(v);
            setPage(1);
          }}
        >
          <SelectTrigger>
            <SelectValue placeholder={t("emp.allMfa")} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("emp.allMfa")}</SelectItem>
            <SelectItem value="enrolled">{t("emp.mfa.enrolled")}</SelectItem>
            <SelectItem value="not_enrolled">{t("emp.mfa.required")}</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <div className="flex items-center gap-2">
          <Select
            value={approvalStatus}
            onValueChange={(v) => {
              setApprovalStatus(v);
              setPage(1);
            }}
          >
            <SelectTrigger className="h-8 w-44 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("emp.allApproval")}</SelectItem>
              <SelectItem value="pending">{t("emp.approval.pending")}</SelectItem>
              <SelectItem value="approved">{t("emp.approval.approved")}</SelectItem>
              <SelectItem value="rejected">{t("emp.approval.rejected")}</SelectItem>
            </SelectContent>
          </Select>
          <Select
            value={sortBy}
            onValueChange={(v) => setSortBy(v as typeof sortBy)}
          >
            <SelectTrigger className="h-8 w-44 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="created_at">{t("emp.colCreated")}</SelectItem>
              <SelectItem value="full_name">{t("emp.colName")}</SelectItem>
              <SelectItem value="employee_number">{t("emp.colNumber")}</SelectItem>
              <SelectItem value="status">{t("emp.colStatus")}</SelectItem>
              <SelectItem value="hire_date">{t("emp.wizard.hireDate")}</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      <DataTable
        columns={columns}
        data={query.data?.items ?? []}
        isLoading={query.isPending}
        emptyMessage={t("emp.empty")}
      />

      {pagination && pagination.totalPages > 1 ? (
        <div className="flex items-center justify-between text-sm text-muted-foreground">
          <span>
            {locale === "ar"
              ? `صفحة ${pagination.page} من ${pagination.totalPages} (${pagination.totalItems})`
              : `Page ${pagination.page} of ${pagination.totalPages} (${pagination.totalItems} total)`}
          </span>
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={!pagination.hasPreviousPage}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              {locale === "ar" ? "السابق" : "Previous"}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={!pagination.hasNextPage}
              onClick={() => setPage((p) => p + 1)}
            >
              {locale === "ar" ? "التالي" : "Next"}
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
