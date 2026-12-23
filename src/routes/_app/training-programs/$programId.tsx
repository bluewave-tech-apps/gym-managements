import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { APP_NAME } from "@/config/app";
import { ProtectedRoute } from "@/components/auth/permission-guard";
import { DataTable } from "@/components/shared/data-table";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { programKeys } from "@/lib/query-keys";
import { getTrainingProgramFn } from "@/server/functions/training-programs";

export const Route = createFileRoute("/_app/training-programs/$programId")({
  head: () => ({ meta: [{ title: `Program Details · ${APP_NAME}` }] }),
  component: ProgramDetailPage,
});

function ProgramDetailPage() {
  const { programId } = Route.useParams();
  const q = useQuery({ queryKey: programKeys.detail(programId), queryFn: () => getTrainingProgramFn({ data: { programId } }) });
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;

  return (
    <ProtectedRoute permission="training_programs.view" screenCode="SCR-PRG-03">
      <div className="space-y-6">
        <PageHeader
          title={q.data?.name ?? "Program"}
          description={q.data ? `${q.data.code} · ${q.data.categoryName}` : ""}
          actions={<Button asChild size="sm"><Link to="/classes/new">Add class</Link></Button>}
        />
        <DataTable
          data={q.data?.classes ?? []}
          isLoading={q.isPending}
          emptyMessage="No classes linked yet."
          columns={[
            { accessorKey: "code", header: "Code" },
            { accessorKey: "name", header: "Class", cell: ({ row }) => <Link to="/classes/$classId" params={{ classId: row.original.id }} className="hover:underline">{row.original.name}</Link> },
            { accessorKey: "duration_minutes", header: "Duration (min)" },
            { accessorKey: "max_capacity", header: "Max Cap" },
            { accessorKey: "status", header: "Status" },
          ]}
        />
      </div>
    </ProtectedRoute>
  );
}
