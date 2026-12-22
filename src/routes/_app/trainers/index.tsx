import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { APP_NAME } from "@/config/app";
import { DataTable } from "@/components/shared/data-table";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { listTrainersFn } from "@/server/functions/members";

export const Route = createFileRoute("/_app/trainers/")({
  head: () => ({ meta: [{ title: `Trainers · ${APP_NAME}` }] }),
  component: TrainersPage,
});

interface TrainerRow {
  id: string;
  employeeNumber: string;
  fullName: string;
  specialization: string | null;
  experienceYears: number | null;
  status: string;
}

const columns: ColumnDef<TrainerRow>[] = [
  { accessorKey: "employeeNumber", header: "Emp #" },
  { accessorKey: "fullName", header: "Trainer" },
  { accessorKey: "specialization", header: "Specialization", cell: ({ row }) => row.original.specialization ?? "—" },
  { accessorKey: "experienceYears", header: "Experience (yrs)", cell: ({ row }) => row.original.experienceYears ?? "—" },
  {
    accessorKey: "status",
    header: "Status",
    cell: ({ row }) => <Badge variant={row.original.status === "active" ? "default" : "secondary"} className="capitalize">{row.original.status}</Badge>,
  },
];

function TrainersPage() {
  const query = useQuery({
    queryKey: ["trainers", "list"],
    queryFn: () => listTrainersFn({ data: { page: 1, pageSize: 50 } }),
  });

  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  return (
    <div className="space-y-6">
      <PageHeader title="Trainers" description="Professional trainer profiles linked to existing employees." />
      <DataTable columns={columns} data={query.data ?? []} isLoading={query.isPending} emptyMessage="No trainers found." />
    </div>
  );
}
