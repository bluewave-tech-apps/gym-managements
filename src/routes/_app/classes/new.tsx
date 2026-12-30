import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { ProtectedRoute } from "@/components/auth/permission-guard";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import { getLocalizedErrorMessage } from "@/lib/i18n-utils";
import { classKeys, programKeys } from "@/lib/query-keys";
import { createClassFn, listClassCatalogsFn } from "@/server/functions/classes";
import { listTrainingProgramsFn } from "@/server/functions/training-programs";

export const Route = createFileRoute("/_app/classes/new")({
  head: () => ({ meta: [{ title: `New Class · ${APP_NAME}` }] }),
  component: NewClassPage,
});

function NewClassPage() {
  useDocumentTitle("classes.new.pageTitle");
  const { locale, t } = useI18n();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const catalogsQ = useQuery({ queryKey: classKeys.catalogs(), queryFn: () => listClassCatalogsFn({ data: {} }) });
  const programsQ = useQuery({ queryKey: programKeys.list(), queryFn: () => listTrainingProgramsFn({ data: {} }) });

  const [programId, setProgramId] = React.useState("");
  const [categoryId, setCategoryId] = React.useState("");
  const [classTypeId, setClassTypeId] = React.useState("");
  const [code, setCode] = React.useState("");
  const [name, setName] = React.useState("");
  const [durationMinutes, setDurationMinutes] = React.useState(60);
  const [minCapacity, setMinCapacity] = React.useState(1);
  const [maxCapacity, setMaxCapacity] = React.useState(20);
  const [requiresFacility, setRequiresFacility] = React.useState(true);

  const createM = useMutation({
    mutationFn: createClassFn,
    onSuccess: async (res) => {
      toast.success(t("classes.toast.created"));
      await qc.invalidateQueries({ queryKey: classKeys.all() });
      await navigate({ to: "/classes/$classId", params: { classId: res.id } });
    },
    onError: (e) => toast.error(getLocalizedErrorMessage(e, locale)),
  });

  return (
    <ProtectedRoute permission="classes.create" screenCode="SCR-CLS-02">
      <div className="mx-auto max-w-2xl space-y-6">
        <PageHeader title={t("classes.new.title")} description={t("classes.new.subtitle")} />
        <Card>
          <CardContent className="pt-6">
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                createM.mutate({
                  data: {
                    trainingProgramId: programId,
                    categoryId,
                    classTypeId,
                    code: code.toUpperCase(),
                    name,
                    durationMinutes,
                    minCapacity,
                    maxCapacity,
                    requiresFacility,
                    status: "active",
                  },
                });
              }}
            >
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label>{t("classes.form.trainingProgram")}</Label>
                  <Select value={programId} onValueChange={setProgramId}>
                    <SelectTrigger><SelectValue placeholder={t("classes.form.programPlaceholder")} /></SelectTrigger>
                    <SelectContent>
                      {(programsQ.data ?? []).map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label>{t("classes.form.category")}</Label>
                  <Select value={categoryId} onValueChange={setCategoryId}>
                    <SelectTrigger><SelectValue placeholder={t("classes.form.categoryPlaceholder")} /></SelectTrigger>
                    <SelectContent>
                      {(catalogsQ.data?.categories ?? []).map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label>{t("classes.form.classType")}</Label>
                  <Select value={classTypeId} onValueChange={setClassTypeId}>
                    <SelectTrigger><SelectValue placeholder={t("classes.form.typePlaceholder")} /></SelectTrigger>
                    <SelectContent>
                      {(catalogsQ.data?.types ?? []).map((ct) => <SelectItem key={ct.id} value={ct.id}>{ct.name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label>{t("classes.form.code")}</Label>
                  <Input dir="ltr" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder={t("classes.form.codePlaceholder")} required />
                </div>
                <div className="space-y-1.5">
                  <Label>{t("classes.form.name")}</Label>
                  <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={t("classes.form.namePlaceholder")} required />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-4">
                <div className="space-y-1.5">
                  <Label>{t("classes.form.duration")}</Label>
                  <Input dir="ltr" type="number" min={5} max={480} value={durationMinutes} onChange={(e) => setDurationMinutes(Number(e.target.value))} required />
                </div>
                <div className="space-y-1.5">
                  <Label>{t("classes.form.minCapacity")}</Label>
                  <Input dir="ltr" type="number" min={1} max={1000} value={minCapacity} onChange={(e) => setMinCapacity(Number(e.target.value))} required />
                </div>
                <div className="space-y-1.5">
                  <Label>{t("classes.form.maxCapacity")}</Label>
                  <Input dir="ltr" type="number" min={1} max={1000} value={maxCapacity} onChange={(e) => setMaxCapacity(Number(e.target.value))} required />
                </div>
              </div>
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={requiresFacility} onCheckedChange={(c) => setRequiresFacility(Boolean(c))} />
                <span>{t("classes.form.requiresFacility")}</span>
              </label>
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => void navigate({ to: "/classes" })}>
                  {t("common.cancel")}
                </Button>
                <Button type="submit" disabled={createM.isPending || !programId || !categoryId || !classTypeId}>
                  {createM.isPending ? t("common.creating") : t("classes.new.submit")}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      </div>
    </ProtectedRoute>
  );
}
