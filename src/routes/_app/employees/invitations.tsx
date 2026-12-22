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
import { getErrorMessage } from "@/lib/errors";
import { listInvitationsFn, revokeInvitationFn } from "@/server/functions/employees";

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
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ["invitations", "list"],
    queryFn: () => listInvitationsFn({ data: { page: 1, pageSize: 50 } }),
  });

  const revoke = useMutation({
    mutationFn: revokeInvitationFn,
    onSuccess: async () => {
      toast.success("Invitation revoked");
      await queryClient.invalidateQueries({ queryKey: ["invitations"] });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const columns: ColumnDef<InviteItem>[] = [
    { accessorKey: "email", header: "Email" },
    { accessorKey: "invitationType", header: "Type", cell: ({ row }) => <span className="capitalize">{row.original.invitationType}</span> },
    {
      accessorKey: "status",
      header: "Status",
      cell: ({ row }) => <Badge variant={row.original.status === "pending" ? "secondary" : "outline"} className="capitalize">{row.original.status}</Badge>,
    },
    { accessorKey: "expiresAt", header: "Expires", cell: ({ row }) => new Date(row.original.expiresAt).toLocaleDateString() },
    {
      id: "actions",
      header: "Actions",
      cell: ({ row }) =>
        row.original.status === "pending" ? (
          <Button
            size="sm"
            variant="outline"
            onClick={() => revoke.mutate({ data: { invitationId: row.original.id } })}
            disabled={revoke.isPending}
          >
            Revoke
          </Button>
        ) : null,
    },
  ];

  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  return (
    <div className="space-y-6">
      <PageHeader title="Employee Invitations" description="Monitor pending, accepted, expired, and revoked invitations." />
      <DataTable columns={columns} data={query.data ?? []} isLoading={query.isPending} emptyMessage="No invitations found." />
    </div>
  );
}
