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
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import { formatLocaleNumber, formatStatusLabel, getLocalizedErrorMessage } from "@/lib/i18n-utils";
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
  const { t, locale } = useI18n();
  useDocumentTitle("exercises.list.pageTitle");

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
      toast.success(t("exercises.list.clonedToast"));
      void qc.invalidateQueries({ queryKey: exerciseKeys.all() });
      void navigate({ to: "/exercises/$exerciseId", params: { exerciseId: res.id } });
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;

  return (
    <ProtectedRoute
      anyOf={["training_programs.exercises.view", "training_programs.view"]}
      screenCode="SCR-EX-01"
    >
      <div className="space-y-6">
        <PageHeader
          title={t("exercises.list.title")}
          description={t("exercises.list.description")}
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
                    {t("exercises.list.catalogsBtn")}
                  </Link>
                </Button>
              </PermissionGuard>
              <PermissionGuard
                anyOf={["training_programs.exercises.create", "training_programs.create"]}
              >
                <Button asChild size="sm">
                  <Link to="/exercises/new">
                    <Plus className="size-4" aria-hidden="true" />
                    {t("exercises.list.newExerciseBtn")}
                  </Link>
                </Button>
              </PermissionGuard>
            </div>
          }
        />

        <div className="grid gap-3 md:grid-cols-5">
          <div className="relative md:col-span-2">
            <Search className="text-muted-foreground absolute start-3 top-2.5 size-4" aria-hidden="true" />
            <Input
              className="ps-9"
              placeholder={t("exercises.list.searchPlaceholder")}
              aria-label={t("exercises.list.searchAria")}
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
              <SelectValue placeholder={t("exercises.list.scopePlaceholder")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("exercises.list.scopeAll")}</SelectItem>
              <SelectItem value="global">{t("exercises.list.scopeGlobal")}</SelectItem>
              <SelectItem value="custom">{t("exercises.list.scopeCustom")}</SelectItem>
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
              <SelectValue placeholder={t("exercises.list.categoryPlaceholder")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("exercises.list.categoryAll")}</SelectItem>
              {(catalogsQ.data?.categories ?? []).map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {locale === "ar" && c.nameAr ? c.nameAr : c.name}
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
                <SelectValue placeholder={t("exercises.list.typePlaceholder")} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t("exercises.list.typeAll")}</SelectItem>
                <SelectItem value="strength">{t("exercises.type.strength")}</SelectItem>
                <SelectItem value="cardio">{t("exercises.type.cardio")}</SelectItem>
                <SelectItem value="bodyweight">{t("exercises.type.bodyweight")}</SelectItem>
                <SelectItem value="mobility">{t("exercises.type.mobility")}</SelectItem>
                <SelectItem value="flexibility">{t("exercises.type.flexibility")}</SelectItem>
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
                <SelectItem value="active">{t("exercises.status.active")}</SelectItem>
                <SelectItem value="archived">{t("exercises.status.archived")}</SelectItem>
                <SelectItem value="all">{t("exercises.list.statusAll")}</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        <DataTable
          data={q.data?.items ?? []}
          isLoading={q.isPending}
          emptyMessage={t("exercises.list.empty")}
          columns={[
            {
              accessorKey: "name",
              header: t("exercises.list.col.exercise"),
              cell: ({ row }) => (
                <div className="space-y-0.5">
                  <Link
                    to="/exercises/$exerciseId"
                    params={{ exerciseId: row.original.id }}
                    className="font-medium hover:underline"
                  >
                    {locale === "ar" && row.original.nameAr ? row.original.nameAr : row.original.name}
                  </Link>
                  <div dir="ltr" className="text-muted-foreground text-start font-mono text-xs">
                    {row.original.code}
                  </div>
                </div>
              ),
            },
            {
              accessorKey: "isGlobal",
              header: t("exercises.list.col.scope"),
              cell: ({ row }) =>
                row.original.isGlobal ? (
                  <Badge variant="secondary" className="gap-1">
                    <Globe className="size-3" aria-hidden="true" /> {t("training.badge.global")}
                  </Badge>
                ) : (
                  <Badge variant="outline">{t("training.badge.gymCustom")}</Badge>
                ),
            },
            { accessorKey: "categoryName", header: t("exercises.list.col.category") },
            {
              accessorKey: "exerciseType",
              header: t("exercises.list.col.type"),
              cell: ({ row }) => (
                <span>{formatStatusLabel(row.original.exerciseType, locale, "exercises.type")}</span>
              ),
            },
            {
              accessorKey: "primaryMuscles",
              header: t("exercises.list.col.primaryMuscles"),
              cell: ({ row }) => row.original.primaryMuscles.join(", ") || "—",
            },
            {
              accessorKey: "equipmentName",
              header: t("exercises.list.col.equipment"),
              cell: ({ row }) => row.original.equipmentName ?? "—",
            },
            {
              accessorKey: "status",
              header: t("exercises.list.col.status"),
              cell: ({ row }) => (
                <Badge variant={row.original.status === "active" ? "outline" : "secondary"}>
                  {formatStatusLabel(row.original.status, locale, "exercises.status")}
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
                      <Copy className="size-4" aria-hidden="true" />
                      {t("exercises.list.clone")}
                    </Button>
                  </PermissionGuard>
                ) : null,
            },
          ]}
        />

        {(q.data?.totalPages ?? 1) > 1 ? (
          <div className="flex items-center justify-end gap-2 text-sm">
            <span className="text-muted-foreground">
              {t("exercises.list.pageSummary", {
                page: formatLocaleNumber(page, locale),
                total: formatLocaleNumber(q.data?.totalPages ?? 1, locale),
              })}
            </span>
            <Button
              size="sm"
              variant="outline"
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
            >
              {t("exercises.list.previous")}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={page >= (q.data?.totalPages ?? 1)}
              onClick={() => setPage((p) => p + 1)}
            >
              {t("exercises.list.next")}
            </Button>
          </div>
        ) : null}
      </div>
    </ProtectedRoute>
  );
}
