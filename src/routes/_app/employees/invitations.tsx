import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { MailPlus } from "lucide-react";
import { APP_NAME } from "@/config/app";
import { ProtectedRoute } from "@/components/auth/permission-guard";
import { DataTable } from "@/components/shared/data-table";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  EmailDeliveryBadge,
  InvitationStatusBadge,
} from "@/features/employees/components/employee-status-badges";
import {
  ResendInvitationDialog,
  RevokeInvitationDialog,
} from "@/features/employees/components/invitation-actions-dialog";
import { employeeKeys, invitationsListQueryOptions } from "@/features/employees/queries";
import { useAuthorization } from "@/hooks/use-permission";
import { useI18n } from "@/lib/i18n";
import { formatLocaleDateTime } from "@/lib/i18n-utils";

export const Route = createFileRoute("/_app/employees/invitations")({
  head: () => ({ meta: [{ title: `Employee Invitations · ${APP_NAME}` }] }),
  component: () => (
    <ProtectedRoute permission="employees.invite">
      <InvitationsPage />
    </ProtectedRoute>
  ),
});

interface InvitationRow {
  id: string;
  employeeId: string | null;
  employeeNumber: string | null;
  inviteeFullName: string | null;
  email: string;
  status: string;
  expiresAt: string;
  resendCount: number;
  emailDeliveryStatus: string;
  emailLastError: string | null;
  invitedByName: string;
}

function InvitationsPage() {
  const { locale, t } = useI18n();
  const auth = useAuthorization();
  const queryClient = useQueryClient();
  const [statusTab, setStatusTab] = React.useState<"all" | "pending" | "accepted" | "expired" | "revoked">("all");
  const [search, setSearch] = React.useState("");
  const [resendTarget, setResendTarget] = React.useState<{ id: string; email: string } | null>(null);
  const [revokeTarget, setRevokeTarget] = React.useState<{ id: string; email: string } | null>(null);

  const query = useQuery(
    invitationsListQueryOptions({
      status: statusTab === "all" ? undefined : statusTab,
      query: search.trim() || undefined,
      pageSize: 50,
    }),
  );

  const columns = React.useMemo<ColumnDef<InvitationRow>[]>(
    () => [
      {
        accessorKey: "email",
        header: t("emp.wizard.email"),
        cell: ({ row }) => (
          <div>
            <div className="font-medium">{row.original.inviteeFullName ?? "—"}</div>
            <div className="text-xs text-muted-foreground" dir="ltr">
              {row.original.email}
            </div>
          </div>
        ),
      },
      {
        accessorKey: "employeeNumber",
        header: t("emp.colNumber"),
        cell: ({ row }) =>
          row.original.employeeId ? (
            <Link
              to="/employees/$employeeId"
              params={{ employeeId: row.original.employeeId }}
              className="font-mono text-xs text-primary hover:underline"
              dir="ltr"
            >
              {row.original.employeeNumber ?? "View"}
            </Link>
          ) : (
            "—"
          ),
      },
      {
        accessorKey: "status",
        header: t("emp.colStatus"),
        cell: ({ row }) => <InvitationStatusBadge status={row.original.status} />,
      },
      {
        accessorKey: "emailDeliveryStatus",
        header: locale === "ar" ? "تسليم البريد" : "Delivery",
        cell: ({ row }) => (
          <div className="space-y-0.5">
            <EmailDeliveryBadge status={row.original.emailDeliveryStatus} />
            {row.original.emailLastError ? (
              <div className="max-w-44 truncate text-[10px] text-destructive" title={row.original.emailLastError}>
                {row.original.emailLastError}
              </div>
            ) : null}
          </div>
        ),
      },
      {
        accessorKey: "invitedByName",
        header: locale === "ar" ? "أُرسلت بواسطة" : "Invited By",
      },
      {
        accessorKey: "expiresAt",
        header: locale === "ar" ? "تنتهي في" : "Expires",
        cell: ({ row }) => formatLocaleDateTime(row.original.expiresAt, locale),
      },
      {
        accessorKey: "resendCount",
        header: locale === "ar" ? "إعادة الإرسال" : "Resends",
      },
      {
        id: "actions",
        header: t("emp.colActions"),
        cell: ({ row }) => (
          <div className="flex gap-1">
            {row.original.status === "pending" || row.original.status === "expired" ? (
              <Button
                size="sm"
                variant="outline"
                onClick={() => setResendTarget({ id: row.original.id, email: row.original.email })}
              >
                {t("emp.invitations.resend")}
              </Button>
            ) : null}
            {row.original.status === "pending" ? (
              <Button
                size="sm"
                variant="destructive"
                onClick={() => setRevokeTarget({ id: row.original.id, email: row.original.email })}
              >
                {t("emp.invitations.revoke")}
              </Button>
            ) : null}
          </div>
        ),
      },
    ],
    [locale, t],
  );

  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  const counts = query.data?.counts;
  const refresh = () => void queryClient.invalidateQueries({ queryKey: employeeKeys.all });

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("emp.invitations.title")}
        description={t("emp.invitations.subtitle")}
        actions={
          auth.hasPermission("employees.create") ? (
            <Button asChild>
              <Link to="/employees/new" search={{ mode: "invite" }}>
                <MailPlus className="size-4" aria-hidden="true" />
                {t("emp.inviteButton")}
              </Link>
            </Button>
          ) : null
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs value={statusTab} onValueChange={(v) => setStatusTab(v as typeof statusTab)}>
          <TabsList>
            <TabsTrigger value="all">All {counts ? `(${counts.all})` : ""}</TabsTrigger>
            <TabsTrigger value="pending">
              {t("emp.inv.pending")} {counts ? `(${counts.pending})` : ""}
            </TabsTrigger>
            <TabsTrigger value="accepted">
              {t("emp.inv.accepted")} {counts ? `(${counts.accepted})` : ""}
            </TabsTrigger>
            <TabsTrigger value="expired">
              {t("emp.inv.expired")} {counts ? `(${counts.expired})` : ""}
            </TabsTrigger>
            <TabsTrigger value="revoked">
              {t("emp.inv.revoked")} {counts ? `(${counts.revoked})` : ""}
            </TabsTrigger>
          </TabsList>
        </Tabs>
        <Input
          className="max-w-xs"
          placeholder={t("emp.searchPlaceholder")}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      <DataTable
        columns={columns}
        data={query.data?.items ?? []}
        isLoading={query.isPending}
        emptyMessage={t("emp.empty")}
      />

      <ResendInvitationDialog
        invitation={resendTarget}
        onClose={() => setResendTarget(null)}
        onSuccess={refresh}
      />
      <RevokeInvitationDialog
        invitation={revokeTarget}
        onClose={() => setRevokeTarget(null)}
        onSuccess={refresh}
      />
    </div>
  );
}
