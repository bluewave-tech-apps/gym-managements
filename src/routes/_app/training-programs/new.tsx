import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { ProtectedRoute } from "@/components/auth/permission-guard";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import { getLocalizedErrorMessage } from "@/lib/i18n-utils";
import { translateValidationError } from "@/lib/i18n/validation";
import { programKeys } from "@/lib/query-keys";
import {
  createTrainingProgramFn,
  ensureDefaultProgramCategoryFn,
  listProgramCatalogsFn,
} from "@/server/functions/training-programs";

export const Route = createFileRoute("/_app/training-programs/new")({
  head: () => ({ meta: [{ title: `New Program · ${APP_NAME}` }] }),
  component: NewProgramPage,
});

function NewProgramPage() {
  const { t, locale } = useI18n();
  useDocumentTitle("training.new.pageTitle");

  const navigate = useNavigate();
  const qc = useQueryClient();
  const catalogsQ = useQuery({ queryKey: programKeys.catalogs(), queryFn: () => listProgramCatalogsFn({ data: {} }) });

  const [categoryId, setCategoryId] = React.useState("");
  const [code, setCode] = React.useState("");
  const [name, setName] = React.useState("");
  const [description, setDescription] = React.useState("");

  const createM = useMutation({
    mutationFn: createTrainingProgramFn,
    onSuccess: async (res) => {
      toast.success(t("training.new.createdToast"));
      await qc.invalidateQueries({ queryKey: programKeys.all() });
      await navigate({ to: "/training-programs/$programId", params: { programId: res.id } });
    },
    onError: (e) => toast.error(translateValidationError(getLocalizedErrorMessage(e, locale), locale)),
  });

  const seedCatM = useMutation({
    mutationFn: () => ensureDefaultProgramCategoryFn({ data: { code: "group_fitness", name: "Group Fitness" } }),
    onSuccess: async (cat) => {
      await qc.invalidateQueries({ queryKey: programKeys.catalogs() });
      setCategoryId(cat.id);
      toast.success(t("training.new.defaultCategoryAdded"));
    },
    onError: (e) => toast.error(translateValidationError(getLocalizedErrorMessage(e, locale), locale)),
  });

  const cats = catalogsQ.data?.categories ?? [];

  return (
    <ProtectedRoute permission="training_programs.create" screenCode="SCR-PRG-02">
      <div className="mx-auto max-w-2xl space-y-6">
        <PageHeader title={t("training.new.title")} description={t("training.new.description")} />
        <Card>
          <CardContent className="pt-6">
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                createM.mutate({ data: { categoryId, code: code.toUpperCase(), name, description: description || undefined, publishImmediately: true } });
              }}
            >
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label>{t("training.new.category")}</Label>
                  {cats.length === 0 && (
                    <Button type="button" size="sm" variant="outline" onClick={() => seedCatM.mutate()}>
                      {t("training.new.createDefaultCategory")}
                    </Button>
                  )}
                </div>
                <Select value={categoryId} onValueChange={setCategoryId}>
                  <SelectTrigger><SelectValue placeholder={t("training.new.categoryPlaceholder")} /></SelectTrigger>
                  <SelectContent>
                    {cats.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label>{t("training.new.code")}</Label>
                  <Input
                    dir="ltr"
                    value={code}
                    onChange={(e) => setCode(e.target.value.toUpperCase())}
                    placeholder={t("training.new.codePlaceholder")}
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>{t("training.new.name")}</Label>
                  <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={t("training.new.namePlaceholder")} required />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label>{t("training.new.descriptionLabel")}</Label>
                <Input value={description} onChange={(e) => setDescription(e.target.value)} />
              </div>
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => void navigate({ to: "/training-programs" })}>
                  {t("training.new.cancel")}
                </Button>
                <Button type="submit" disabled={createM.isPending || !categoryId}>
                  {t("training.new.submit")}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      </div>
    </ProtectedRoute>
  );
}
