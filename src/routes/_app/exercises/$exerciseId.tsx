import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Archive, ArrowLeft, Copy, Globe, RotateCcw, Upload } from "lucide-react";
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
import { Textarea } from "@/components/ui/textarea";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import { formatLocaleNumber, formatStatusLabel, getLocalizedErrorMessage } from "@/lib/i18n-utils";
import { translateValidationError } from "@/lib/i18n/validation";
import { exerciseKeys } from "@/lib/query-keys";
import {
  cloneGlobalExerciseFn,
  getExerciseFn,
  setExerciseStatusFn,
  updateExerciseFn,
  uploadExerciseMediaFn,
} from "@/server/functions/training-exercises";

export const Route = createFileRoute("/_app/exercises/$exerciseId")({
  head: () => ({ meta: [{ title: `Exercise Details · ${APP_NAME}` }] }),
  component: ExerciseDetailPage,
});

function ExerciseDetailPage() {
  const { t, locale } = useI18n();
  useDocumentTitle("exercises.detail.pageTitle");

  const { exerciseId } = Route.useParams();
  const qc = useQueryClient();
  const navigate = useNavigate();

  const q = useQuery({
    queryKey: exerciseKeys.detail(exerciseId),
    queryFn: () => getExerciseFn({ data: { exerciseId } }),
  });

  const [editMode, setEditMode] = useState(false);
  const [name, setName] = useState("");
  const [instructions, setInstructions] = useState("");
  const [safetyInstructions, setSafetyInstructions] = useState("");
  const [videoUrl, setVideoUrl] = useState("");

  const statusMut = useMutation({
    mutationFn: (status: "active" | "archived") =>
      setExerciseStatusFn({ data: { exerciseId, status } }),
    onSuccess: () => {
      toast.success(t("exercises.detail.statusUpdatedToast"));
      void qc.invalidateQueries({ queryKey: exerciseKeys.all() });
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  const cloneMut = useMutation({
    mutationFn: () => cloneGlobalExerciseFn({ data: { globalExerciseId: exerciseId } }),
    onSuccess: (res) => {
      toast.success(t("exercises.detail.clonedToast"));
      void qc.invalidateQueries({ queryKey: exerciseKeys.all() });
      void navigate({ to: "/exercises/$exerciseId", params: { exerciseId: res.id } });
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  const updateMut = useMutation({
    mutationFn: () =>
      updateExerciseFn({
        data: {
          exerciseId,
          name: name.trim() || undefined,
          instructions: instructions || null,
          safetyInstructions: safetyInstructions || null,
          videoUrl: videoUrl.trim() || null,
        },
      }),
    onSuccess: () => {
      toast.success(t("exercises.detail.updatedToast"));
      setEditMode(false);
      void qc.invalidateQueries({ queryKey: exerciseKeys.all() });
    },
    onError: (err) => toast.error(translateValidationError(getLocalizedErrorMessage(err, locale), locale)),
  });

  const uploadMut = useMutation({
    mutationFn: async (file: File) => {
      const allowedImages = ["image/jpeg", "image/png", "image/webp"];
      const allowedVideos = ["video/mp4", "video/webm"];
      const isImage = allowedImages.includes(file.type);
      const isVideo = allowedVideos.includes(file.type);
      if (!isImage && !isVideo) {
        throw new Error(t("exercises.detail.errFileType"));
      }
      const maxBytes = isVideo ? 50 * 1024 * 1024 : 10 * 1024 * 1024;
      if (file.size > maxBytes) {
        throw new Error(
          t("exercises.detail.errFileSize", { max: formatLocaleNumber(isVideo ? 50 : 10, locale) }),
        );
      }
      const buf = await file.arrayBuffer();
      const bytes = new Uint8Array(buf);
      let bin = "";
      for (let i = 0; i < bytes.length; i += 0x8000) {
        bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      }
      const base64Content = btoa(bin);
      return uploadExerciseMediaFn({
        data: { exerciseId, fileName: file.name, mimeType: file.type, base64Content },
      });
    },
    onSuccess: () => {
      toast.success(t("exercises.detail.mediaUploadedToast"));
      void qc.invalidateQueries({ queryKey: exerciseKeys.detail(exerciseId) });
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const ex = q.data;
  const displayName = ex ? (locale === "ar" && ex.nameAr ? ex.nameAr : ex.name) : t("exercises.detail.fallbackTitle");

  return (
    <ProtectedRoute
      anyOf={["training_programs.exercises.view", "training_programs.view"]}
      screenCode="SCR-EX-03"
    >
      <div className="space-y-6">
        <PageHeader
          title={displayName}
          description={ex ? `${ex.code} · ${ex.categoryName}` : t("exercises.detail.loading")}
          actions={
            <div className="flex flex-wrap gap-2">
              <Button asChild variant="outline" size="sm">
                <Link to="/exercises">
                  <ArrowLeft className="size-4 rtl:rotate-180" aria-hidden="true" />
                  {t("exercises.detail.back")}
                </Link>
              </Button>
              {ex?.isGlobal ? (
                <PermissionGuard
                  anyOf={["training_programs.exercises.create", "training_programs.create"]}
                >
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={cloneMut.isPending}
                    onClick={() => cloneMut.mutate()}
                  >
                    <Copy className="size-4" aria-hidden="true" /> {t("exercises.detail.cloneToGym")}
                  </Button>
                </PermissionGuard>
              ) : null}
              {ex?.canEdit ? (
                <>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setName(ex.name);
                      setInstructions(ex.instructions ?? "");
                      setSafetyInstructions(ex.safetyInstructions ?? "");
                      setVideoUrl(ex.videoUrl ?? "");
                      setEditMode((v) => !v);
                    }}
                  >
                    {editMode ? t("exercises.detail.cancelEdit") : t("exercises.detail.edit")}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={statusMut.isPending}
                    onClick={() =>
                      statusMut.mutate(ex.status === "active" ? "archived" : "active")
                    }
                  >
                    {ex.status === "active" ? (
                      <>
                        <Archive className="size-4" aria-hidden="true" /> {t("exercises.detail.archive")}
                      </>
                    ) : (
                      <>
                        <RotateCcw className="size-4" aria-hidden="true" /> {t("exercises.detail.restore")}
                      </>
                    )}
                  </Button>
                </>
              ) : null}
            </div>
          }
        />

        {ex ? (
          <div className="grid gap-6 lg:grid-cols-3">
            <div className="space-y-4 lg:col-span-2">
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-base">
                    {t("exercises.detail.detailsTitle")}
                    {ex.isGlobal ? (
                      <Badge variant="secondary" className="gap-1">
                        <Globe className="size-3" aria-hidden="true" /> {t("training.badge.global")}
                      </Badge>
                    ) : (
                      <Badge variant="outline">{t("training.badge.gymCustom")}</Badge>
                    )}
                    <Badge variant="outline">
                      {formatStatusLabel(ex.status, locale, "exercises.status")}
                    </Badge>
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-4 text-sm">
                  {editMode ? (
                    <div className="space-y-3">
                      <div className="space-y-1">
                        <Label>{t("exercises.detail.name")}</Label>
                        <Input value={name} onChange={(e) => setName(e.target.value)} />
                      </div>
                      <div className="space-y-1">
                        <Label>{t("exercises.detail.instructions")}</Label>
                        <Textarea
                          rows={4}
                          value={instructions}
                          onChange={(e) => setInstructions(e.target.value)}
                        />
                      </div>
                      <div className="space-y-1">
                        <Label>{t("exercises.detail.safetyInstructions")}</Label>
                        <Textarea
                          rows={3}
                          value={safetyInstructions}
                          onChange={(e) => setSafetyInstructions(e.target.value)}
                        />
                      </div>
                      <div className="space-y-1">
                        <Label>{t("exercises.detail.videoUrl")}</Label>
                        <Input dir="ltr" value={videoUrl} onChange={(e) => setVideoUrl(e.target.value)} />
                      </div>
                      <Button disabled={updateMut.isPending} onClick={() => updateMut.mutate()}>
                        {updateMut.isPending ? t("exercises.detail.saving") : t("exercises.detail.saveChanges")}
                      </Button>
                    </div>
                  ) : (
                    <>
                      <p>{ex.description ?? t("exercises.detail.noDescription")}</p>
                      <div>
                        <div className="text-muted-foreground mb-1 font-medium">
                          {t("exercises.detail.instructions")}
                        </div>
                        <p className="whitespace-pre-line">{ex.instructions ?? "—"}</p>
                      </div>
                      <div>
                        <div className="text-muted-foreground mb-1 font-medium">
                          {t("exercises.detail.safetyInstructions")}
                        </div>
                        <p className="whitespace-pre-line">{ex.safetyInstructions ?? "—"}</p>
                      </div>
                    </>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-base">{t("exercises.detail.mediaTitle")}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  {ex.imageUrl ? (
                    <img
                      src={ex.imageUrl}
                      alt={displayName}
                      className="max-h-72 rounded-md border object-cover"
                    />
                  ) : null}
                  {ex.videoSignedUrl ? (
                    <video
                      src={ex.videoSignedUrl}
                      controls
                      className="max-h-72 w-full rounded-md border"
                    />
                  ) : ex.videoUrl ? (
                    <a
                      href={ex.videoUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-primary text-sm underline"
                    >
                      {t("exercises.detail.openDemoVideo", { url: ex.videoUrl })}
                    </a>
                  ) : null}
                  {ex.canEdit ? (
                    <div className="space-y-2">
                      <Label className="flex items-center gap-2">
                        <Upload className="size-4" aria-hidden="true" /> {t("exercises.detail.uploadLabel")}
                      </Label>
                      <Input
                        type="file"
                        accept="image/jpeg,image/png,image/webp,video/mp4,video/webm"
                        disabled={uploadMut.isPending}
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) uploadMut.mutate(file);
                        }}
                      />
                    </div>
                  ) : null}
                </CardContent>
              </Card>
            </div>

            <Card className="h-fit">
              <CardHeader>
                <CardTitle className="text-base">{t("exercises.detail.metadataTitle")}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{t("exercises.detail.type")}</span>
                  <span>{formatStatusLabel(ex.exerciseType, locale, "exercises.type")}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{t("exercises.detail.difficulty")}</span>
                  <span>{formatStatusLabel(ex.difficultyLevel, locale, "exercises.difficulty")}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{t("exercises.detail.measurement")}</span>
                  <span>{formatStatusLabel(ex.defaultMeasurementType, locale, "exercises.measurement")}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{t("exercises.detail.equipment")}</span>
                  <span>{ex.equipmentName ?? "—"}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{t("exercises.detail.primaryMuscles")}</span>
                  <span className="text-end">{ex.primaryMuscles.join(", ") || "—"}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{t("exercises.detail.secondaryMuscles")}</span>
                  <span className="text-end">{ex.secondaryMuscles.join(", ") || "—"}</span>
                </div>
                <div className="flex justify-between border-t pt-2">
                  <span className="text-muted-foreground">{t("exercises.detail.historicalUsage")}</span>
                  <span>
                    {t("exercises.detail.usageCount", { count: formatLocaleNumber(ex.usageCount, locale) })}
                  </span>
                </div>
              </CardContent>
            </Card>
          </div>
        ) : null}
      </div>
    </ProtectedRoute>
  );
}
