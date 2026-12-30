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
import {
  membersListQueryOptions,
  memberTagsQueryOptions,
} from "@/features/members/queries";
import { useAuthorization } from "@/hooks/use-permission";
import { useI18n } from "@/lib/i18n";
import { formatLocaleDate } from "@/lib/i18n-utils";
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
      gender: gender !== "all" ? (gender as "male" | "female" | "other" | "prefer_not_to_say") : undefined,
      tagIds: tagId !== "all" ? [tagId] : undefined,
      subscriptionStatus: subStatus !== "any" ? (subStatus as "none" | "active" | "frozen" | "expired" | "scheduled" | "pending_payment") : undefined,
      sortBy: sortCol ?? "created_at",
      sortDir,
      page: pagination.pageIndex + 1,
      pageSize: pagination.pageSize,
    }),
  );

  const canViewSensitive = auth.hasPermission("members.view_sensitive");

  const columns = React.useMemo<ColumnDef<MemberRow>[]>(
    () => [
      {
        id: "member_number",
        accessorKey: "memberNumber",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("members.col.code", "Member Code")} />
        ),
        cell: ({ row }) => (
          <span className="font-mono text-xs font-medium">{row.original.memberNumber}</span>
        ),
      },
      {
        id: "first_name",
        accessorKey: "fullName",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("members.col.name", "Full Name")} />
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
        header: t("members.col.phone", "Primary Phone"),
        cell: ({ row }) => <span className="font-mono text-xs">{row.original.primaryPhone ?? "—"}</span>,
      },
      {
        id: "email",
        accessorKey: "email",
        enableSorting: false,
        header: t("members.col.email", "Email"),
        cell: ({ row }) => <span className="text-xs text-muted-foreground">{row.original.email ?? "—"}</span>,
      },
      {
        id: "branch",
        accessorKey: "registrationBranchName",
        enableSorting: false,
        header: t("members.col.branch", "Registration Branch"),
        cell: ({ row }) => <span className="text-xs">{row.original.registrationBranchName ?? "—"}</span>,
      },
      {
        id: "created_at",
        accessorKey: "createdAt",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("members.col.date", "Registered")} />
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
          <DataTableColumnHeader column={column} title={t("members.col.status", "Status")} />
        ),
        cell: ({ row }) => (
          <Badge variant={statusVariant(row.original.status)}>
            {t(`members.status.${row.original.status}`, row.original.status)}
          </Badge>
        ),
      },
      {
        id: "subscription",
        accessorKey: "currentSubscriptionStatus",
        enableSorting: false,
        header: t("members.col.subscription", "Subscription"),
        cell: ({ row }) =>
          row.original.currentSubscriptionStatus === null ? (
            <span className="text-xs text-muted-foreground">—</span>
          ) : row.original.currentSubscriptionStatus === "none" ? (
            <span className="text-xs text-muted-foreground">{t("members.noSubscription", "No subscription")}</span>
          ) : (
            <Badge variant="outline">
              {t(`members.subStatus.${row.original.currentSubscriptionStatus}`, row.original.currentSubscriptionStatus)}
            </Badge>
          ),
      },
      {
        id: "actions",
        enableHiding: false,
        enableSorting: false,
        header: t("common.actions", "Actions"),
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
          title={t("members.title", "Members")}
          description={t("members.subtitle", "Master member profiles, contacts, documents, consents, and status history.")}
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" size="sm" asChild>
                <Link to="/members/dashboard">
                  <LayoutDashboard className="size-4" />
                  {t("members.dashboard", "Dashboard")}
                </Link>
              </Button>
              <PermissionGuard permission="members.manage_tags">
                <Button variant="outline" size="sm" asChild>
                  <Link to="/members/tags">
                    <Tags className="size-4" />
                    {t("members.tags", "Tags")}
                  </Link>
                </Button>
              </PermissionGuard>
              <PermissionGuard permission="members.merge">
                <Button variant="outline" size="sm" asChild>
                  <Link to="/members/duplicates">
                    <GitMerge className="size-4" />
                    {t("members.duplicates", "Duplicates")}
                  </Link>
                </Button>
              </PermissionGuard>
              <PermissionGuard permission="members.import">
                <Button variant="outline" size="sm" asChild>
                  <Link to="/members/import">
                    <Upload className="size-4" />
                    {t("members.import", "Import")}
                  </Link>
                </Button>
              </PermissionGuard>
              <PermissionGuard permission="members.export">
                <Button variant="outline" size="sm" onClick={() => setExportOpen(true)}>
                  <Download className="size-4" />
                  {t("members.export", "Export")}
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
                <Button size="sm" asChild>
                  <Link to="/members/new">
                    <Plus className="size-4" />
                    {t("members.register", "Register Member")}
                  </Link>
                </Button>
              </PermissionGuard>
            </div>
          }
        />

        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-6">
          <Input
            className="sm:col-span-2"
            placeholder={t("members.searchPlaceholder", "Search code, name, phone, email…")}
            value={rawSearch}
            onChange={(e) => setRawSearch(e.target.value)}
          />
          <Select value={status} onValueChange={(v) => { setStatus(v); setPagination((p) => ({ ...p, pageIndex: 0 })); }}>
            <SelectTrigger><SelectValue placeholder="Status" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Statuses</SelectItem>
              <SelectItem value="active">Active</SelectItem>
              <SelectItem value="pending">Pending</SelectItem>
              <SelectItem value="inactive">Inactive</SelectItem>
              <SelectItem value="suspended">Suspended</SelectItem>
              <SelectItem value="blocked">Blocked</SelectItem>
              <SelectItem value="archived">Archived</SelectItem>
            </SelectContent>
          </Select>
          <Select value={branchId} onValueChange={(v) => { setBranchId(v); setPagination((p) => ({ ...p, pageIndex: 0 })); }}>
            <SelectTrigger><SelectValue placeholder="Branch" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Accessible Branches</SelectItem>
              {auth.accessibleBranches.map((b) => (
                <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={gender} onValueChange={(v) => { setGender(v); setPagination((p) => ({ ...p, pageIndex: 0 })); }}>
            <SelectTrigger><SelectValue placeholder="Gender" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Genders</SelectItem>
              <SelectItem value="male">Male</SelectItem>
              <SelectItem value="female">Female</SelectItem>
              <SelectItem value="other">Other</SelectItem>
            </SelectContent>
          </Select>
          <Select value={tagId} onValueChange={(v) => { setTagId(v); setPagination((p) => ({ ...p, pageIndex: 0 })); }}>
            <SelectTrigger><SelectValue placeholder="Tag" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Tags</SelectItem>
              {(tagsQ.data ?? []).map((tag) => (
                <SelectItem key={tag.id} value={tag.id}>
                  {locale === "ar" ? tag.nameAr : tag.nameEn}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <PermissionGuard permission="subscriptions.view">
          <div className="flex items-center gap-2 text-xs">
            <span className="text-muted-foreground">Subscription filter:</span>
            {["any", "none", "active", "frozen", "expired", "scheduled"].map((s) => (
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
                {s === "any" ? "Any" : s}
              </Button>
            ))}
          </div>
        </PermissionGuard>

        {listQ.error ? (
          <ErrorState error={listQ.error} onRetry={() => void listQ.refetch()} />
        ) : (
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
            emptyMessage={t("members.empty", "No members match the current filters.")}
          />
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
