import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Copy, Globe, Layers, Plus, Search } from "lucide-react";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { PermissionGuard, ProtectedRoute } from "@/components/auth/permission-guard";
import { DataTable } from "@/components/shared/data-table";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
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
import { getErrorMessage } from "@/lib/errors";
import { exerciseKeys } from "@/lib/query-keys";
import {
  cloneGlobalExerciseFn,
  listExerciseCatalogsFn,
  listExercisesFn,
} from "@/server/functions/training-exercises";

export const Route = createFileRoute("/_app/exercises/")({
  head: () => ({ meta: [{ title: `Exercise Library · ${APP_NAME}` }] }),
  component: ExercisesListPage,
});

function ExercisesListPage() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [search, setSearch] = useState("");
  const [scope, setScope] = useState<"all" | "global" | "custom">("all");
  const [status, setStatus] = useState<"active" | "archived" | "all">("active");
  const [categoryId, setCategoryId] = useState<string>("all");
  const [exerciseType, setExerciseType] = useState<string>("all");
  const [page, setPage] = useState(1);

  const catalogsQ = useQuery({
    queryKey: exerciseKeys.catalogs(),
    queryFn: () => listExerciseCatalogsFn({ data: {} }),
  });

  const listParams = {
    search: search.trim() || undefined,
    scope,
    status,
    categoryId: categoryId === "all" ? undefined : categoryId,
    exerciseType: exerciseType === "all" ? undefined : exerciseType,
    page,
    pageSize: 20,
  };

  const q = useQuery({
    queryKey: exerciseKeys.list(listParams),
    queryFn: () => listExercisesFn({ data: listParams }),
  });

  const cloneMut = useMutation({
    mutationFn: (globalExerciseId: string) =>
      cloneGlobalExerciseFn({ data: { globalExerciseId } }),
    onSuccess: (res) => {
      toast.success("Cloned global exercise as a custom gym copy.");
      void qc.invalidateQueries({ queryKey: exerciseKeys.all() });
      void navigate({ to: "/exercises/$exerciseId", params: { exerciseId: res.id } });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;

  return (
    <ProtectedRoute
      anyOf={["training_programs.exercises.view", "training_programs.view"]}
      screenCode="SCR-EX-01"
    >
      <div className="space-y-6">
        <PageHeader
          title="Exercise Library"
          description="Global reference exercises and gym-specific custom exercises."
          actions={
            <div className="flex flex-wrap gap-2">
              <PermissionGuard
                anyOf={[
                  "training_programs.exercises.manage_categories",
                  "training_programs.exercises.manage_equipment",
                  "training_programs.exercises.manage_muscles",
                ]}
              >
                <Button asChild variant="outline" size="sm">
                  <Link to="/exercises/catalogs">
                    <Layers className="size-4" aria-hidden="true" />
                    Catalogs
                  </Link>
                </Button>
              </PermissionGuard>
              <PermissionGuard
                anyOf={["training_programs.exercises.create", "training_programs.create"]}
              >
                <Button asChild size="sm">
                  <Link to="/exercises/new">
                    <Plus className="size-4" aria-hidden="true" />
                    New exercise
                  </Link>
                </Button>
              </PermissionGuard>
            </div>
          }
        />

        <div className="grid gap-3 md:grid-cols-5">
          <div className="relative md:col-span-2">
            <Search className="text-muted-foreground absolute start-3 top-2.5 size-4" />
            <Input
              className="ps-9"
              placeholder="Search exercises by name or code..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <Select
            value={scope}
            onValueChange={(v) => {
              setScope(v as "all" | "global" | "custom");
              setPage(1);
            }}
          >
            <SelectTrigger>
              <SelectValue placeholder="Scope" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All scopes</SelectItem>
              <SelectItem value="global">Global</SelectItem>
              <SelectItem value="custom">Gym custom</SelectItem>
            </SelectContent>
          </Select>
          <Select
            value={categoryId}
            onValueChange={(v) => {
              setCategoryId(v);
              setPage(1);
            }}
          >
            <SelectTrigger>
              <SelectValue placeholder="Category" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All categories</SelectItem>
              {(catalogsQ.data?.categories ?? []).map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <div className="flex gap-2">
            <Select
              value={exerciseType}
              onValueChange={(v) => {
                setExerciseType(v);
                setPage(1);
              }}
            >
              <SelectTrigger>
                <SelectValue placeholder="Type" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All types</SelectItem>
                <SelectItem value="strength">Strength</SelectItem>
                <SelectItem value="cardio">Cardio</SelectItem>
                <SelectItem value="bodyweight">Bodyweight</SelectItem>
                <SelectItem value="mobility">Mobility</SelectItem>
                <SelectItem value="flexibility">Flexibility</SelectItem>
              </SelectContent>
            </Select>
            <Select
              value={status}
              onValueChange={(v) => {
                setStatus(v as "active" | "archived" | "all");
                setPage(1);
              }}
            >
              <SelectTrigger className="w-28">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="active">Active</SelectItem>
                <SelectItem value="archived">Archived</SelectItem>
                <SelectItem value="all">All</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        <DataTable
          data={q.data?.items ?? []}
          isLoading={q.isPending}
          emptyMessage="No exercises match the selected filters."
          columns={[
            {
              accessorKey: "name",
              header: "Exercise",
              cell: ({ row }) => (
                <div className="space-y-0.5">
                  <Link
                    to="/exercises/$exerciseId"
                    params={{ exerciseId: row.original.id }}
                    className="font-medium hover:underline"
                  >
                    {row.original.name}
                  </Link>
                  <div className="text-muted-foreground text-xs">{row.original.code}</div>
                </div>
              ),
            },
            {
              accessorKey: "isGlobal",
              header: "Scope",
              cell: ({ row }) =>
                row.original.isGlobal ? (
                  <Badge variant="secondary" className="gap-1">
                    <Globe className="size-3" /> Global
                  </Badge>
                ) : (
                  <Badge variant="outline">Gym Custom</Badge>
                ),
            },
            { accessorKey: "categoryName", header: "Category" },
            {
              accessorKey: "exerciseType",
              header: "Type",
              cell: ({ row }) => <span className="capitalize">{row.original.exerciseType}</span>,
            },
            {
              accessorKey: "primaryMuscles",
              header: "Primary Muscles",
              cell: ({ row }) => row.original.primaryMuscles.join(", ") || "—",
            },
            {
              accessorKey: "equipmentName",
              header: "Equipment",
              cell: ({ row }) => row.original.equipmentName ?? "—",
            },
            {
              accessorKey: "status",
              header: "Status",
              cell: ({ row }) => (
                <Badge
                  variant={row.original.status === "active" ? "outline" : "secondary"}
                  className="capitalize"
                >
                  {row.original.status}
                </Badge>
              ),
            },
            {
              id: "actions",
              header: "",
              cell: ({ row }) =>
                row.original.isGlobal ? (
                  <PermissionGuard
                    anyOf={["training_programs.exercises.create", "training_programs.create"]}
                  >
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={cloneMut.isPending}
                      onClick={() => cloneMut.mutate(row.original.id)}
                    >
                      <Copy className="size-4" />
                      Clone
                    </Button>
                  </PermissionGuard>
                ) : null,
            },
          ]}
        />

        {(q.data?.totalPages ?? 1) > 1 ? (
          <div className="flex items-center justify-end gap-2 text-sm">
            <span className="text-muted-foreground">
              Page {page} of {q.data?.totalPages}
            </span>
            <Button
              size="sm"
              variant="outline"
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
            >
              Previous
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={page >= (q.data?.totalPages ?? 1)}
              onClick={() => setPage((p) => p + 1)}
            >
              Next
            </Button>
          </div>
        ) : null}
      </div>
    </ProtectedRoute>
  );
}
