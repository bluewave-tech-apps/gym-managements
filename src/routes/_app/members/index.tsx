import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import type { ColumnDef, PaginationState, SortingState } from "@tanstack/react-table";
import {
  Download,
  Edit,
  Eye,
  GitMerge,
  LayoutDashboard,
  Plus,
  Settings,
  Tags,
  Upload,
} from "lucide-react";
import { APP_NAME } from "@/config/app";
import { PermissionGuard, ProtectedRoute } from "@/components/auth/permission-guard";
import { DataTable, DataTableColumnHeader } from "@/components/shared/data-table";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { MemberExportDialog } from "@/features/members/components/member-export-dialog";
import { MembersTourMenu } from "@/features/members/onboarding/members-tour-menu";
import { MEMBERS_TOURS } from "@/features/members/onboarding/members-tours";
import { useModuleTour } from "@/components/onboarding/use-module-tour";
import {
  membersListQueryOptions,
  memberTagsQueryOptions,
} from "@/features/members/queries";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useAuthorization } from "@/hooks/use-permission";
import { useI18n } from "@/lib/i18n";
import { formatLocaleDate } from "@/lib/i18n-utils";
import { formatStatusLabel } from "@/lib/i18n/index";
import type { MemberRow } from "@/server/functions/members";

export const Route = createFileRoute("/_app/members/")({
  head: () => ({ meta: [{ title: `Members · ${APP_NAME}` }] }),
  component: MembersListPage,
});

function statusVariant(status: string): "default" | "secondary" | "destructive" | "outline" {
  switch (status) {
    case "active":
      return "default";
    case "suspended":
    case "blocked":
      return "destructive";
    case "pending":
      return "secondary";
    default:
      return "outline";
  }
}

function MembersListPage() {
  const auth = useAuthorization();
  const { t, locale } = useI18n();
  useDocumentTitle("members.title");

  const [rawSearch, setRawSearch] = React.useState("");
  const [debouncedSearch, setDebouncedSearch] = React.useState("");
  const [status, setStatus] = React.useState<string>("all");
  const [branchId, setBranchId] = React.useState<string>("all");
  const [gender, setGender] = React.useState<string>("all");
  const [tagId, setTagId] = React.useState<string>("all");
  const [subStatus, setSubStatus] = React.useState<string>("any");
  const [pagination, setPagination] = React.useState<PaginationState>({
    pageIndex: 0,
    pageSize: 25,
  });
  const [sorting, setSorting] = React.useState<SortingState>([
    { id: "created_at", desc: true },
  ]);
  const [exportOpen, setExportOpen] = React.useState(false);

  React.useEffect(() => {
    const id = setTimeout(() => {
      setDebouncedSearch(rawSearch);
      setPagination((p) => ({ ...p, pageIndex: 0 }));
    }, 300);
    return () => clearTimeout(id);
  }, [rawSearch]);

  const sortCol = sorting[0]?.id as
    | "created_at"
    | "member_number"
    | "first_name"
    | "status"
    | "joined_at"
    | undefined;
  const sortDir = sorting[0]?.desc ? "desc" : "asc";

  const tagsQ = useQuery(memberTagsQueryOptions());
  const listQ = useQuery(
    membersListQueryOptions({
      query: debouncedSearch || undefined,
      status: status !== "all" ? (status as MemberRow["status"] & "pending") : undefined,
      branchId: branchId !== "all" ? branchId : null,
      gender:
        gender !== "all"
          ? (gender as "male" | "female" | "other" | "prefer_not_to_say")
          : undefined,
      tagIds: tagId !== "all" ? [tagId] : undefined,
      subscriptionStatus:
        subStatus !== "any"
          ? (subStatus as
              | "none"
              | "active"
              | "frozen"
              | "expired"
              | "scheduled"
              | "pending_payment")
          : undefined,
      sortBy: sortCol ?? "created_at",
      sortDir,
      page: pagination.pageIndex + 1,
      pageSize: pagination.pageSize,
    }),
  );

  const canViewSensitive = auth.hasPermission("members.view_sensitive");

  const tour = useModuleTour({
    definition: MEMBERS_TOURS["members-directory"],
    ready: !listQ.isLoading,
  });

  const columns = React.useMemo<ColumnDef<MemberRow>[]>(
    () => [
      {
        id: "member_number",
        accessorKey: "memberNumber",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("members.col.code")} />
        ),
        cell: ({ row }) => (
          <span className="font-mono text-xs font-medium" dir="ltr">
            {row.original.memberNumber}
          </span>
        ),
      },
      {
        id: "first_name",
        accessorKey: "fullName",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("members.col.name")} />
        ),
        cell: ({ row }) => {
          const initials = row.original.fullName
            .split(" ")
            .filter(Boolean)
            .slice(0, 2)
            .map((p) => p[0]?.toUpperCase() ?? "")
            .join("");
          return (
            <div className="flex items-center gap-2.5">
              <Avatar className="size-8 border">
                <AvatarFallback className="text-xs">{initials || "M"}</AvatarFallback>
              </Avatar>
              <div className="min-w-0">
                <Link
                  to="/members/$memberId"
                  params={{ memberId: row.original.id }}
                  className="block truncate font-medium hover:underline"
                >
                  {row.original.fullName}
                </Link>
                {row.original.tags.length > 0 ? (
                  <div className="mt-0.5 flex flex-wrap gap-1">
                    {row.original.tags.slice(0, 2).map((tag) => (
                      <Badge
                        key={tag.id}
                        variant="outline"
                        className="px-1.5 py-0 text-[10px]"
                        style={{ borderColor: tag.color, color: tag.color }}
                      >
                        {locale === "ar" ? tag.nameAr : tag.nameEn}
                      </Badge>
                    ))}
                  </div>
                ) : null}
              </div>
            </div>
          );
        },
      },
      {
        id: "primaryPhone",
        accessorKey: "primaryPhone",
        enableSorting: false,
        header: t("members.col.phone"),
        cell: ({ row }) => (
          <span className="font-mono text-xs" dir="ltr">
            {row.original.primaryPhone ?? "—"}
          </span>
        ),
      },
      {
        id: "email",
        accessorKey: "email",
        enableSorting: false,
        header: t("members.col.email"),
        cell: ({ row }) => (
          <span className="text-xs text-muted-foreground" dir="ltr">
            {row.original.email ?? "—"}
          </span>
        ),
      },
      {
        id: "branch",
        accessorKey: "registrationBranchName",
        enableSorting: false,
        header: t("members.col.branch"),
        cell: ({ row }) => (
          <span className="text-xs">{row.original.registrationBranchName ?? "—"}</span>
        ),
      },
      {
        id: "created_at",
        accessorKey: "createdAt",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("members.col.date")} />
        ),
        cell: ({ row }) => (
          <span className="text-xs text-muted-foreground">
            {formatLocaleDate(row.original.joinedAt ?? row.original.createdAt, locale)}
          </span>
        ),
      },
      {
        id: "status",
        accessorKey: "status",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("members.col.status")} />
        ),
        cell: ({ row }) => (
          <Badge variant={statusVariant(row.original.status)}>
            {formatStatusLabel(row.original.status, locale, "members.status")}
          </Badge>
        ),
      },
      {
        id: "subscription",
        accessorKey: "currentSubscriptionStatus",
        enableSorting: false,
        header: t("members.col.subscription"),
        cell: ({ row }) =>
          row.original.currentSubscriptionStatus === null ? (
            <span className="text-xs text-muted-foreground">—</span>
          ) : row.original.currentSubscriptionStatus === "none" ? (
            <span className="text-xs text-muted-foreground">{t("members.noSubscription")}</span>
          ) : (
            <Badge variant="outline">
              {formatStatusLabel(
                row.original.currentSubscriptionStatus,
                locale,
                "members.subStatus",
              )}
            </Badge>
          ),
      },
      {
        id: "actions",
        enableHiding: false,
        enableSorting: false,
        header: t("common.actions"),
        cell: ({ row }) => (
          <div className="flex items-center gap-1">
            <Button variant="ghost" size="icon-sm" asChild aria-label={t("members.viewProfile")}>
              <Link to="/members/$memberId" params={{ memberId: row.original.id }}>
                <Eye className="size-4" />
              </Link>
            </Button>
            <PermissionGuard permission="members.update">
              <Button variant="ghost" size="icon-sm" asChild aria-label={t("members.edit")}>
                <Link to="/members/$memberId/edit" params={{ memberId: row.original.id }}>
                  <Edit className="size-4" />
                </Link>
              </Button>
            </PermissionGuard>
          </div>
        ),
      },
    ],
    [t, locale],
  );

  return (
    <ProtectedRoute permission="members.view" screenCode="SCR-MEM-01">
      <div className="space-y-6">
        <PageHeader
          title={t("members.title")}
          description={t("members.subtitle")}
          actions={
            <div className="flex flex-wrap items-center gap-2" data-tour="members-actions">
              <MembersTourMenu
                currentTourId="members-directory"
                userId={tour.userId}
                onStartCurrent={() => tour.startTour({ startIndex: 0 })}
              />
              <Button variant="outline" size="sm" asChild>
                <Link to="/members/dashboard">
                  <LayoutDashboard className="size-4" />
                  {t("members.dashboard")}
                </Link>
              </Button>
              <PermissionGuard permission="members.manage_tags">
                <Button variant="outline" size="sm" asChild>
                  <Link to="/members/tags">
                    <Tags className="size-4" />
                    {t("members.tags")}
                  </Link>
                </Button>
              </PermissionGuard>
              <PermissionGuard permission="members.merge">
                <Button variant="outline" size="sm" asChild>
                  <Link to="/members/duplicates">
                    <GitMerge className="size-4" />
                    {t("members.duplicates")}
                  </Link>
                </Button>
              </PermissionGuard>
              <PermissionGuard permission="members.import">
                <Button variant="outline" size="sm" asChild>
                  <Link to="/members/import">
                    <Upload className="size-4" />
                    {t("members.import")}
                  </Link>
                </Button>
              </PermissionGuard>
              <PermissionGuard permission="members.export">
                <Button variant="outline" size="sm" onClick={() => setExportOpen(true)}>
                  <Download className="size-4" />
                  {t("members.export")}
                </Button>
              </PermissionGuard>
              <PermissionGuard permission="settings.view">
                <Button variant="outline" size="icon-sm" asChild aria-label={t("members.settings")}>
                  <Link to="/members/settings">
                    <Settings className="size-4" />
                  </Link>
                </Button>
              </PermissionGuard>
              <PermissionGuard permission="members.create">
                <Button size="sm" asChild data-tour="members-register-btn">
                  <Link to="/members/new">
                    <Plus className="size-4" />
                    {t("members.register")}
                  </Link>
                </Button>
              </PermissionGuard>
            </div>
          }
        />

        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-6" data-tour="members-filters">
          <Input
            className="sm:col-span-2"
            data-tour="members-search"
            placeholder={t("members.searchPlaceholder")}
            value={rawSearch}
            onChange={(e) => setRawSearch(e.target.value)}
          />
          <Select
            value={status}
            onValueChange={(v) => {
              setStatus(v);
              setPagination((p) => ({ ...p, pageIndex: 0 }));
            }}
          >
            <SelectTrigger>
              <SelectValue placeholder={t("members.filter.statusPlaceholder")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("members.filter.allStatuses")}</SelectItem>
              <SelectItem value="active">{t("members.status.active")}</SelectItem>
              <SelectItem value="pending">{t("members.status.pending")}</SelectItem>
              <SelectItem value="inactive">{t("members.status.inactive")}</SelectItem>
              <SelectItem value="suspended">{t("members.status.suspended")}</SelectItem>
              <SelectItem value="blocked">{t("members.status.blocked")}</SelectItem>
              <SelectItem value="archived">{t("members.status.archived")}</SelectItem>
            </SelectContent>
          </Select>
          <Select
            value={branchId}
            onValueChange={(v) => {
              setBranchId(v);
              setPagination((p) => ({ ...p, pageIndex: 0 }));
            }}
          >
            <SelectTrigger>
              <SelectValue placeholder={t("members.filter.branchPlaceholder")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("members.filter.allAccessibleBranches")}</SelectItem>
              {auth.accessibleBranches.map((b) => (
                <SelectItem key={b.id} value={b.id}>
                  {b.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select
            value={gender}
            onValueChange={(v) => {
              setGender(v);
              setPagination((p) => ({ ...p, pageIndex: 0 }));
            }}
          >
            <SelectTrigger>
              <SelectValue placeholder={t("members.filter.genderPlaceholder")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("members.filter.allGenders")}</SelectItem>
              <SelectItem value="male">{t("members.gender.male")}</SelectItem>
              <SelectItem value="female">{t("members.gender.female")}</SelectItem>
              <SelectItem value="other">{t("members.gender.other")}</SelectItem>
            </SelectContent>
          </Select>
          <Select
            value={tagId}
            onValueChange={(v) => {
              setTagId(v);
              setPagination((p) => ({ ...p, pageIndex: 0 }));
            }}
          >
            <SelectTrigger>
              <SelectValue placeholder={t("members.filter.tagPlaceholder")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("members.filter.allTags")}</SelectItem>
              {(tagsQ.data ?? []).map((tag) => (
                <SelectItem key={tag.id} value={tag.id}>
                  {locale === "ar" ? tag.nameAr : tag.nameEn}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <PermissionGuard permission="subscriptions.view">
          <div className="flex flex-wrap items-center gap-2 text-xs" data-tour="members-sub-filters">
            <span className="text-muted-foreground">{t("members.filter.subscriptionLabel")}</span>
            {(["any", "none", "active", "frozen", "expired", "scheduled"] as const).map((s) => (
              <Button
                key={s}
                variant={subStatus === s ? "default" : "outline"}
                size="sm"
                className="h-7 px-2.5 text-xs"
                onClick={() => {
                  setSubStatus(s);
                  setPagination((p) => ({ ...p, pageIndex: 0 }));
                }}
              >
                {s === "any" ? t("members.filter.any") : t(`members.subStatus.${s}`)}
              </Button>
            ))}
          </div>
        </PermissionGuard>

        {listQ.error ? (
          <ErrorState error={listQ.error} onRetry={() => void listQ.refetch()} />
        ) : (
          <div data-tour="members-table">
            <DataTable
              columns={columns}
              data={listQ.data?.items ?? []}
              getRowId={(r) => r.id}
              isLoading={listQ.isLoading}
              manualPagination
              manualSorting
              manualFiltering
              pageCount={listQ.data?.pagination.totalPages ?? 1}
              rowCount={listQ.data?.pagination.totalItems ?? 0}
              pagination={pagination}
              onPaginationChange={setPagination}
              sorting={sorting}
              onSortingChange={setSorting}
              emptyMessage={t("members.empty")}
            />
          </div>
        )}

        <MemberExportDialog
          open={exportOpen}
          onOpenChange={setExportOpen}
          branchId={branchId !== "all" ? branchId : null}
          status={status !== "all" ? (status as "active") : undefined}
          canViewSensitive={canViewSensitive}
        />
      </div>
    </ProtectedRoute>
  );
}
