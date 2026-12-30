import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Globe, Plus } from "lucide-react";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { ProtectedRoute } from "@/components/auth/permission-guard";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import { getLocalizedErrorMessage } from "@/lib/i18n-utils";
import { translateValidationError } from "@/lib/i18n/validation";
import { programKeys } from "@/lib/query-keys";
import { createExerciseCatalogItemFn } from "@/server/functions/training-exercises";
import { listTrainingGoalsFn } from "@/server/functions/training-program-versions";

export const Route = createFileRoute("/_app/training-programs/goals")({
  head: () => ({ meta: [{ title: `Training Goals · ${APP_NAME}` }] }),
  component: TrainingGoalsPage,
});

function TrainingGoalsPage() {
  const { t, locale } = useI18n();
  useDocumentTitle("training.goals.pageTitle");

  const qc = useQueryClient();
  const q = useQuery({
    queryKey: programKeys.goals(),
    queryFn: () => listTrainingGoalsFn({ data: {} }),
  });

  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [nameAr, setNameAr] = useState("");

  const mut = useMutation({
    mutationFn: () =>
      createExerciseCatalogItemFn({
        data: {
          kind: "goal",
          code: code.trim().toLowerCase(),
          name: name.trim(),
          nameAr: nameAr.trim() || null,
          isGlobal: false,
          sortOrder: 50,
        },
      }),
    onSuccess: () => {
      toast.success(t("training.goals.createdToast"));
      setCode("");
      setName("");
      setNameAr("");
      void qc.invalidateQueries({ queryKey: programKeys.goals() });
    },
    onError: (err) => toast.error(translateValidationError(getLocalizedErrorMessage(err, locale), locale)),
  });

  return (
    <ProtectedRoute permission="training_programs.goals.manage" screenCode="SCR-PRG-07">
      <div className="space-y-6">
        <PageHeader
          title={t("training.goals.title")}
          description={t("training.goals.description")}
        />
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("training.goals.addCardTitle")}</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 md:grid-cols-4">
            <div className="space-y-1">
              <Label>{t("training.goals.code")}</Label>
              <Input
                dir="ltr"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder={t("training.goals.codePlaceholder")}
              />
            </div>
            <div className="space-y-1">
              <Label>{t("training.goals.nameEn")}</Label>
              <Input dir="ltr" value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label>{t("training.goals.nameAr")}</Label>
              <Input dir="rtl" value={nameAr} onChange={(e) => setNameAr(e.target.value)} />
            </div>
            <div className="flex items-end">
              <Button
                className="w-full"
                disabled={mut.isPending || !code.trim() || !name.trim()}
                onClick={() => mut.mutate()}
              >
                <Plus className="size-4" aria-hidden="true" /> {t("training.goals.addBtn")}
              </Button>
            </div>
          </CardContent>
        </Card>

        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
          {(q.data ?? []).map((g) => (
            <div key={g.id} className="flex items-center justify-between rounded-md border p-3 text-sm">
              <div>
                <div className="font-medium">{locale === "ar" && g.nameAr ? g.nameAr : g.name}</div>
                <div dir="ltr" className="text-muted-foreground text-start font-mono text-xs">
                  {g.code}
                </div>
              </div>
              {g.isGlobal ? (
                <Badge variant="secondary" className="gap-1">
                  <Globe className="size-3" aria-hidden="true" /> {t("training.badge.global")}
                </Badge>
              ) : (
                <Badge variant="outline">{t("training.badge.custom")}</Badge>
              )}
            </div>
          ))}
        </div>
      </div>
    </ProtectedRoute>
  );
}
