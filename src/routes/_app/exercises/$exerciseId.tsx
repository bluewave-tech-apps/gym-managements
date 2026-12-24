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
import { getErrorMessage } from "@/lib/errors";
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
      toast.success("Exercise status updated.");
      void qc.invalidateQueries({ queryKey: exerciseKeys.all() });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const cloneMut = useMutation({
    mutationFn: () => cloneGlobalExerciseFn({ data: { globalExerciseId: exerciseId } }),
    onSuccess: (res) => {
      toast.success("Cloned global exercise.");
      void qc.invalidateQueries({ queryKey: exerciseKeys.all() });
      void navigate({ to: "/exercises/$exerciseId", params: { exerciseId: res.id } });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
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
      toast.success("Exercise updated.");
      setEditMode(false);
      void qc.invalidateQueries({ queryKey: exerciseKeys.all() });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const uploadMut = useMutation({
    mutationFn: async (file: File) => {
      const allowedImages = ["image/jpeg", "image/png", "image/webp"];
      const allowedVideos = ["video/mp4", "video/webm"];
      const isImage = allowedImages.includes(file.type);
      const isVideo = allowedVideos.includes(file.type);
      if (!isImage && !isVideo) {
        throw new Error("Unsupported file type. Upload JPG, PNG, WEBP, MP4, or WEBM only.");
      }
      const maxBytes = isVideo ? 50 * 1024 * 1024 : 10 * 1024 * 1024;
      if (file.size > maxBytes) {
        throw new Error(
          `File is too large. Maximum size is ${isVideo ? "50 MB" : "10 MB"}.`,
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
      toast.success("Media uploaded.");
      void qc.invalidateQueries({ queryKey: exerciseKeys.detail(exerciseId) });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const ex = q.data;

  return (
    <ProtectedRoute
      anyOf={["training_programs.exercises.view", "training_programs.view"]}
      screenCode="SCR-EX-03"
    >
      <div className="space-y-6">
        <PageHeader
          title={ex?.name ?? "Exercise"}
          description={ex ? `${ex.code} · ${ex.categoryName}` : "Loading..."}
          actions={
            <div className="flex flex-wrap gap-2">
              <Button asChild variant="outline" size="sm">
                <Link to="/exercises">
                  <ArrowLeft className="size-4 rtl:rotate-180" />
                  Back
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
                    <Copy className="size-4" /> Clone to Gym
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
                    {editMode ? "Cancel Edit" : "Edit"}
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
                        <Archive className="size-4" /> Archive
                      </>
                    ) : (
                      <>
                        <RotateCcw className="size-4" /> Restore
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
                    Details
                    {ex.isGlobal ? (
                      <Badge variant="secondary" className="gap-1">
                        <Globe className="size-3" /> Global
                      </Badge>
                    ) : (
                      <Badge variant="outline">Gym Custom</Badge>
                    )}
                    <Badge variant="outline" className="capitalize">
                      {ex.status}
                    </Badge>
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-4 text-sm">
                  {editMode ? (
                    <div className="space-y-3">
                      <div className="space-y-1">
                        <Label>Name</Label>
                        <Input value={name} onChange={(e) => setName(e.target.value)} />
                      </div>
                      <div className="space-y-1">
                        <Label>Instructions</Label>
                        <Textarea
                          rows={4}
                          value={instructions}
                          onChange={(e) => setInstructions(e.target.value)}
                        />
                      </div>
                      <div className="space-y-1">
                        <Label>Safety Instructions</Label>
                        <Textarea
                          rows={3}
                          value={safetyInstructions}
                          onChange={(e) => setSafetyInstructions(e.target.value)}
                        />
                      </div>
                      <div className="space-y-1">
                        <Label>Video URL (https://)</Label>
                        <Input value={videoUrl} onChange={(e) => setVideoUrl(e.target.value)} />
                      </div>
                      <Button disabled={updateMut.isPending} onClick={() => updateMut.mutate()}>
                        {updateMut.isPending ? "Saving..." : "Save Changes"}
                      </Button>
                    </div>
                  ) : (
                    <>
                      <p>{ex.description ?? "No description provided."}</p>
                      <div>
                        <div className="text-muted-foreground mb-1 font-medium">Instructions</div>
                        <p className="whitespace-pre-line">{ex.instructions ?? "—"}</p>
                      </div>
                      <div>
                        <div className="text-muted-foreground mb-1 font-medium">
                          Safety Instructions
                        </div>
                        <p className="whitespace-pre-line">{ex.safetyInstructions ?? "—"}</p>
                      </div>
                    </>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Media</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  {ex.imageUrl ? (
                    <img
                      src={ex.imageUrl}
                      alt={ex.name}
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
                      Open demo video ({ex.videoUrl})
                    </a>
                  ) : null}
                  {ex.canEdit ? (
                    <div className="space-y-2">
                      <Label className="flex items-center gap-2">
                        <Upload className="size-4" /> Upload Image (JPG/PNG/WEBP) or Video (MP4/WEBM)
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
                <CardTitle className="text-base">Metadata</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Type</span>
                  <span className="capitalize">{ex.exerciseType}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Difficulty</span>
                  <span className="capitalize">{ex.difficultyLevel.replace("_", " ")}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Measurement</span>
                  <span>{ex.defaultMeasurementType.replace(/_/g, " ")}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Equipment</span>
                  <span>{ex.equipmentName ?? "—"}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Primary Muscles</span>
                  <span className="text-end">{ex.primaryMuscles.join(", ") || "—"}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Secondary Muscles</span>
                  <span className="text-end">{ex.secondaryMuscles.join(", ") || "—"}</span>
                </div>
                <div className="flex justify-between border-t pt-2">
                  <span className="text-muted-foreground">Historical Usage</span>
                  <span>{ex.usageCount} references</span>
                </div>
              </CardContent>
            </Card>
          </div>
        ) : null}
      </div>
    </ProtectedRoute>
  );
}
