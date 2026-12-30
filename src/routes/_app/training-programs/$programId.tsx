import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, GitCompare, Plus, Wrench } from "lucide-react";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { PermissionGuard, ProtectedRoute } from "@/components/auth/permission-guard";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import { formatLocaleNumber, formatStatusLabel, getLocalizedErrorMessage } from "@/lib/i18n-utils";
import { programKeys } from "@/lib/query-keys";
import { getTrainingProgramFn } from "@/server/functions/training-programs";
import {
  createProgramVersionFn,
  listProgramVersionsFn,
} from "@/server/functions/training-program-versions";

export const Route = createFileRoute("/_app/training-programs/$programId")({
  head: () => ({ meta: [{ title: `Program Details · ${APP_NAME}` }] }),
  component: ProgramDetailPage,
});

function ProgramDetailPage() {
  const { t, locale } = useI18n();
  useDocumentTitle("training.detail.pageTitle");

  const { programId } = Route.useParams();
  const qc = useQueryClient();
  const navigate = useNavigate();

  const q = useQuery({
    queryKey: programKeys.detail(programId),
    queryFn: () => getTrainingProgramFn({ data: { programId } }),
  });

  const versionsQ = useQuery({
    queryKey: programKeys.versions(programId),
    queryFn: () => listProgramVersionsFn({ data: { programId } }),
  });

  const [newTitle, setNewTitle] = useState("");
  const [durationWeeks, setDurationWeeks] = useState("4");

  const createVerMut = useMutation({
    mutationFn: (sourceVersionId?: string) =>
      createProgramVersionFn({
        data: {
          programId,
          sourceVersionId,
          title:
            newTitle.trim() ||
            t("training.detail.defaultDraftTitle", { name: q.data?.name ?? t("training.detail.fallbackTitle") }),
          durationWeeks: Math.max(1, Number(durationWeeks) || 4),
        },
      }),
    onSuccess: (res) => {
      toast.success(t("training.detail.draftCreatedToast", { number: formatLocaleNumber(res.versionNumber, locale) }));
      setNewTitle("");
      void qc.invalidateQueries({ queryKey: programKeys.versions(programId) });
      void navigate({
        to: "/training-programs/$programId/builder",
        params: { programId },
        search: { versionId: res.id },
      });
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const p = q.data;
  const versions = versionsQ.data ?? [];

  return (
    <ProtectedRoute
      anyOf={["training_programs.programs.view", "training_programs.view"]}
      screenCode="SCR-PRG-03"
    >
      <div className="space-y-6">
        <PageHeader
          title={p?.name ?? t("training.detail.fallbackTitle")}
          description={p ? `${p.code} · ${p.categoryName}` : t("training.detail.loading")}
          actions={
            <div className="flex flex-wrap gap-2">
              <Button asChild variant="outline" size="sm">
                <Link to="/training-programs">
                  <ArrowLeft className="size-4 rtl:rotate-180" aria-hidden="true" /> {t("training.detail.back")}
                </Link>
              </Button>
              {versions.length >= 2 ? (
                <Button asChild variant="outline" size="sm">
                  <Link to="/training-programs/$programId/compare" params={{ programId }}>
                    <GitCompare className="size-4" aria-hidden="true" /> {t("training.detail.compareVersions")}
                  </Link>
                </Button>
              ) : null}
            </div>
          }
        />

        {p ? (
          <div className="grid gap-6 lg:grid-cols-3">
            <Card className="lg:col-span-2">
              <CardHeader>
                <CardTitle className="flex items-center justify-between text-base">
                  <span>{t("training.detail.versionsTitle")}</span>
                  <Badge variant="outline">
                    {formatStatusLabel(p.status, locale, "training.status")}
                  </Badge>
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <PermissionGuard
                  anyOf={["training_programs.versions.manage", "training_programs.update"]}
                >
                  <div className="grid gap-2 rounded-md border p-3 md:grid-cols-4">
                    <div className="space-y-1 md:col-span-2">
                      <Label className="text-xs">{t("training.detail.newVersionTitle")}</Label>
                      <Input
                        placeholder={t("training.detail.newVersionPlaceholder")}
                        value={newTitle}
                        onChange={(e) => setNewTitle(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">{t("training.detail.weeks")}</Label>
                      <Input
                        dir="ltr"
                        type="number"
                        min={1}
                        max={104}
                        value={durationWeeks}
                        onChange={(e) => setDurationWeeks(e.target.value)}
                      />
                    </div>
                    <div className="flex items-end">
                      <Button
                        size="sm"
                        className="w-full"
                        disabled={createVerMut.isPending}
                        onClick={() => createVerMut.mutate(versions[0]?.id)}
                      >
                        <Plus className="size-4" aria-hidden="true" />
                        {versions.length > 0 ? t("training.detail.newVersionBtn") : t("training.detail.createV1Btn")}
                      </Button>
                    </div>
                  </div>
                </PermissionGuard>

                {versions.length === 0 ? (
                  <p className="text-muted-foreground text-sm">
                    {t("training.detail.noVersions")}
                  </p>
                ) : (
                  <div className="space-y-2">
                    {versions.map((v) => (
                      <div
                        key={v.id}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-3 text-sm"
                      >
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-2 font-medium">
                            <span>
                              {t("training.detail.versionLabel", {
                                number: formatLocaleNumber(v.versionNumber, locale),
                                title: v.title,
                              })}
                            </span>
                            <Badge variant={v.status === "published" ? "default" : "outline"}>
                              {formatStatusLabel(v.status, locale, "training.status")}
                            </Badge>
                          </div>
                          <div className="text-muted-foreground text-xs">
                            {t("training.detail.versionMeta", {
                              durationWeeks: formatLocaleNumber(v.durationWeeks, locale),
                              weekCount: formatLocaleNumber(v.weekCount, locale),
                              sessionCount: formatLocaleNumber(v.sessionCount, locale),
                              assignmentCount: formatLocaleNumber(v.assignmentCount, locale),
                            })}
                          </div>
                        </div>
                        <Button asChild size="sm" variant="outline">
                          <Link
                            to="/training-programs/$programId/builder"
                            params={{ programId }}
                            search={{ versionId: v.id }}
                          >
                            <Wrench className="size-4" aria-hidden="true" />
                            {v.status === "draft" ? t("training.detail.editInBuilder") : t("training.detail.viewSnapshot")}
                          </Link>
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>

            <Card className="h-fit">
              <CardHeader>
                <CardTitle className="text-base">
                  {t("training.detail.linkedClassesTitle", { count: formatLocaleNumber(p.classes.length, locale) })}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                <p className="text-muted-foreground text-xs">{p.description ?? t("training.detail.noDescription")}</p>
                {p.classes.map((c) => (
                  <div key={c.id} className="flex justify-between rounded border px-2 py-1.5">
                    <span>{c.name}</span>
                    <Badge variant="outline">
                      {formatStatusLabel(c.status, locale, "training.status")}
                    </Badge>
                  </div>
                ))}
              </CardContent>
            </Card>
          </div>
        ) : null}
      </div>
    </ProtectedRoute>
  );
}
