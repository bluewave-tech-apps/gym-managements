import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { APP_NAME } from "@/config/app";
import { DataTable } from "@/components/shared/data-table";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { listEmployeesFn, type EmployeeRow } from "@/server/functions/employees";

export const Route = createFileRoute("/_app/employees/")({
  head: () => ({ meta: [{ title: `Employees · ${APP_NAME}` }] }),
  component: EmployeesPage,
});

const columns: ColumnDef<EmployeeRow>[] = [
  { accessorKey: "employeeNumber", header: "Emp #" },
  { accessorKey: "fullName", header: "Name" },
  { accessorKey: "jobTitle", header: "Job Title" },
  { accessorKey: "primaryBranchName", header: "Primary Branch", cell: ({ row }) => row.original.primaryBranchName ?? "—" },
  { accessorKey: "branchCount", header: "Branches" },
  {
    accessorKey: "status",
    header: "Status",
    cell: ({ row }) => (
      <Badge variant={row.original.status === "active" ? "default" : "secondary"} className="capitalize">
        {row.original.status}
      </Badge>
    ),
  },
];

function EmployeesPage() {
  const query = useQuery({
    queryKey: ["employees", "list"],
    queryFn: () => listEmployeesFn({ data: { page: 1, pageSize: 50 } }),
  });

  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  return (
    <div className="space-y-6">
      <PageHeader title="Employees" description="Manage staff records, onboarding, and branch assignments." />
      <DataTable columns={columns} data={query.data?.items ?? []} isLoading={query.isPending} emptyMessage="No employees found." />
    </div>
  );
}
