import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, Globe, Plus } from "lucide-react";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { ProtectedRoute } from "@/components/auth/permission-guard";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import { formatLocaleNumber, getLocalizedErrorMessage } from "@/lib/i18n-utils";
import { translateValidationError } from "@/lib/i18n/validation";
import { exerciseKeys } from "@/lib/query-keys";
import {
  createExerciseCatalogItemFn,
  listExerciseCatalogsFn,
} from "@/server/functions/training-exercises";

export const Route = createFileRoute("/_app/exercises/catalogs")({
  head: () => ({ meta: [{ title: `Exercise Catalogs · ${APP_NAME}` }] }),
  component: ExerciseCatalogsPage,
});

function ExerciseCatalogsPage() {
  const { t, locale } = useI18n();
  useDocumentTitle("exercises.catalogs.pageTitle");

  const qc = useQueryClient();
  const q = useQuery({
    queryKey: exerciseKeys.catalogs(),
    queryFn: () => listExerciseCatalogsFn({ data: {} }),
  });

  const [tab, setTab] = useState<"category" | "muscle_group" | "equipment">("category");
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [nameAr, setNameAr] = useState("");

  const mut = useMutation({
    mutationFn: () =>
      createExerciseCatalogItemFn({
        data: {
          kind: tab,
          code: code.trim().toLowerCase(),
          name: name.trim(),
          nameAr: nameAr.trim() || null,
          isGlobal: false,
          sortOrder: 50,
        },
      }),
    onSuccess: () => {
      toast.success(t("exercises.catalogs.addedToast"));
      setCode("");
      setName("");
      setNameAr("");
      void qc.invalidateQueries({ queryKey: exerciseKeys.catalogs() });
    },
    onError: (err) => toast.error(translateValidationError(getLocalizedErrorMessage(err, locale), locale)),
  });

  const addLabel =
    tab === "category"
      ? t("exercises.catalogs.addToCategory")
      : tab === "muscle_group"
        ? t("exercises.catalogs.addToMuscleGroup")
        : t("exercises.catalogs.addToEquipment");

  const renderList = (
    items: Array<{ id: string; code: string; name: string; nameAr: string | null; isGlobal: boolean }>,
  ) => (
    <div className="grid gap-2 md:grid-cols-2 lg:grid-cols-3">
      {items.map((item) => (
        <div key={item.id} className="flex items-center justify-between rounded-md border p-3 text-sm">
          <div>
            <div className="font-medium">{locale === "ar" && item.nameAr ? item.nameAr : item.name}</div>
            <div dir="ltr" className="text-muted-foreground text-start font-mono text-xs">
              {item.code}
            </div>
          </div>
          {item.isGlobal ? (
            <Badge variant="secondary" className="gap-1">
              <Globe className="size-3" aria-hidden="true" /> {t("training.badge.global")}
            </Badge>
          ) : (
            <Badge variant="outline">{t("training.badge.custom")}</Badge>
          )}
        </div>
      ))}
    </div>
  );

  return (
    <ProtectedRoute
      anyOf={[
        "training_programs.exercises.manage_categories",
        "training_programs.exercises.manage_equipment",
        "training_programs.exercises.manage_muscles",
      ]}
      screenCode="SCR-EX-04"
    >
      <div className="space-y-6">
        <PageHeader
          title={t("exercises.catalogs.title")}
          description={t("exercises.catalogs.description")}
          actions={
            <Button asChild variant="outline" size="sm">
              <Link to="/exercises">
                <ArrowLeft className="size-4 rtl:rotate-180" aria-hidden="true" /> {t("exercises.catalogs.backToLibrary")}
              </Link>
            </Button>
          }
        />

        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("exercises.catalogs.addCardTitle")}</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 md:grid-cols-4">
            <div className="space-y-1">
              <Label>{t("exercises.catalogs.code")}</Label>
              <Input
                dir="ltr"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder={t("exercises.catalogs.codePlaceholder")}
              />
            </div>
            <div className="space-y-1">
              <Label>{t("exercises.catalogs.nameEn")}</Label>
              <Input dir="ltr" value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label>{t("exercises.catalogs.nameAr")}</Label>
              <Input dir="rtl" value={nameAr} onChange={(e) => setNameAr(e.target.value)} />
            </div>
            <div className="flex items-end">
              <Button
                className="w-full"
                disabled={mut.isPending || !code.trim() || !name.trim()}
                onClick={() => mut.mutate()}
              >
                <Plus className="size-4" aria-hidden="true" /> {addLabel}
              </Button>
            </div>
          </CardContent>
        </Card>

        <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)}>
          <TabsList>
            <TabsTrigger value="category">
              {t("exercises.catalogs.tabCategories", {
                count: formatLocaleNumber(q.data?.categories.length ?? 0, locale),
              })}
            </TabsTrigger>
            <TabsTrigger value="muscle_group">
              {t("exercises.catalogs.tabMuscleGroups", {
                count: formatLocaleNumber(q.data?.muscleGroups.length ?? 0, locale),
              })}
            </TabsTrigger>
            <TabsTrigger value="equipment">
              {t("exercises.catalogs.tabEquipment", {
                count: formatLocaleNumber(q.data?.equipment.length ?? 0, locale),
              })}
            </TabsTrigger>
          </TabsList>
          <TabsContent value="category" className="pt-4">
            {renderList(q.data?.categories ?? [])}
          </TabsContent>
          <TabsContent value="muscle_group" className="pt-4">
            {renderList(q.data?.muscleGroups ?? [])}
          </TabsContent>
          <TabsContent value="equipment" className="pt-4">
            {renderList(q.data?.equipment ?? [])}
          </TabsContent>
        </Tabs>
      </div>
    </ProtectedRoute>
  );
}
