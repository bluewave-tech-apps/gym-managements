import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { DataTable } from "@/components/shared/data-table";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import {
  formatLocaleDate,
  formatStatusLabel,
  getLocalizedErrorMessage,
} from "@/lib/i18n-utils";
import {
  listInvitationsFn,
  revokeInvitationFn,
} from "@/server/functions/employees";

export const Route = createFileRoute("/_app/employees/invitations")({
  head: () => ({ meta: [{ title: `Employee Invitations · ${APP_NAME}` }] }),
  component: InvitationsPage,
});

interface InviteItem {
  id: string;
  email: string;
  invitationType: string;
  status: string;
  expiresAt: string;
  resendCount: number;
}

function InvitationsPage() {
  useDocumentTitle("employees.invitations.title");
  const { locale, t } = useI18n();
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ["invitations", "list"],
    queryFn: () => listInvitationsFn({ data: { page: 1, pageSize: 50 } }),
  });

  const revoke = useMutation({
    mutationFn: revokeInvitationFn,
    onSuccess: async () => {
      toast.success(t("employees.invitations.revokedToast"));
      await queryClient.invalidateQueries({ queryKey: ["invitations"] });
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  const columns = React.useMemo<ColumnDef<InviteItem>[]>(
    () => [
      {
        accessorKey: "email",
        header: t("employees.invitations.colEmail"),
        cell: ({ row }) => <span dir="ltr">{row.original.email}</span>,
      },
      {
        accessorKey: "invitationType",
        header: t("employees.invitations.colType"),
        cell: ({ row }) =>
          formatStatusLabel(
            row.original.invitationType,
            locale,
            "employees.invitationType",
          ),
      },
      {
        accessorKey: "status",
        header: t("employees.invitations.colStatus"),
        cell: ({ row }) => (
          <Badge
            variant={
              row.original.status === "pending" ? "secondary" : "outline"
            }
          >
            {formatStatusLabel(
              row.original.status,
              locale,
              "employees.invitationStatus",
            )}
          </Badge>
        ),
      },
      {
        accessorKey: "expiresAt",
        header: t("employees.invitations.colExpires"),
        cell: ({ row }) => formatLocaleDate(row.original.expiresAt, locale),
      },
      {
        id: "actions",
        header: t("employees.invitations.colActions"),
        cell: ({ row }) =>
          row.original.status === "pending" ? (
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                revoke.mutate({ data: { invitationId: row.original.id } })
              }
              disabled={revoke.isPending}
            >
              {t("employees.invitations.revoke")}
            </Button>
          ) : null,
      },
    ],
    [locale, revoke, t],
  );

  if (query.isError) {
    return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("employees.invitations.title")}
        description={t("employees.invitations.subtitle")}
      />
      <DataTable
        columns={columns}
        data={query.data ?? []}
        isLoading={query.isPending}
        emptyMessage={t("employees.invitations.empty")}
      />
    </div>
  );
}
