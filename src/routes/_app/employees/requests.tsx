import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { APP_NAME } from "@/config/app";
import { DataTable } from "@/components/shared/data-table";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { listRegistrationRequestsFn } from "@/server/functions/employees";

export const Route = createFileRoute("/_app/employees/requests")({
  head: () => ({ meta: [{ title: `Registration Requests · ${APP_NAME}` }] }),
  component: RegistrationRequestsPage,
});

interface ReqRow {
  id: string;
  applicantName: string;
  applicantEmail: string;
  requestedJobTitle: string;
  requestedBranchName: string | null;
  status: string;
  createdAt: string;
}

const columns: ColumnDef<ReqRow>[] = [
  { accessorKey: "applicantName", header: "Applicant" },
  { accessorKey: "applicantEmail", header: "Email" },
  { accessorKey: "requestedJobTitle", header: "Requested Role" },
  { accessorKey: "requestedBranchName", header: "Branch", cell: ({ row }) => row.original.requestedBranchName ?? "—" },
  {
    accessorKey: "status",
    header: "Status",
    cell: ({ row }) => (
      <Badge variant={row.original.status === "pending" ? "secondary" : "outline"} className="capitalize">
        {row.original.status}
      </Badge>
    ),
  },
];

function RegistrationRequestsPage() {
  const query = useQuery({
    queryKey: ["registration-requests", "list"],
    queryFn: () => listRegistrationRequestsFn({ data: {} }),
  });

  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  return (
    <div className="space-y-6">
      <PageHeader title="Registration Requests" description="Review pending staff self-registration requests." />
      <DataTable columns={columns} data={query.data ?? []} isLoading={query.isPending} emptyMessage="No registration requests found." />
    </div>
  );
}
