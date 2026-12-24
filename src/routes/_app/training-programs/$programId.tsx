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
import { getErrorMessage } from "@/lib/errors";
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
          title: newTitle.trim() || `${q.data?.name ?? "Program"} Draft`,
          durationWeeks: Math.max(1, Number(durationWeeks) || 4),
        },
      }),
    onSuccess: (res) => {
      toast.success(`Created draft Version ${res.versionNumber}.`);
      setNewTitle("");
      void qc.invalidateQueries({ queryKey: programKeys.versions(programId) });
      void navigate({
        to: "/training-programs/$programId/builder",
        params: { programId },
        search: { versionId: res.id },
      });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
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
          title={p?.name ?? "Program"}
          description={p ? `${p.code} · ${p.categoryName}` : "Loading..."}
          actions={
            <div className="flex flex-wrap gap-2">
              <Button asChild variant="outline" size="sm">
                <Link to="/training-programs">
                  <ArrowLeft className="size-4 rtl:rotate-180" /> Back
                </Link>
              </Button>
              {versions.length >= 2 ? (
                <Button asChild variant="outline" size="sm">
                  <Link to="/training-programs/$programId/compare" params={{ programId }}>
                    <GitCompare className="size-4" /> Compare Versions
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
                  <span>Program Versions</span>
                  <Badge variant="outline" className="capitalize">
                    {p.status}
                  </Badge>
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <PermissionGuard
                  anyOf={["training_programs.versions.manage", "training_programs.update"]}
                >
                  <div className="grid gap-2 rounded-md border p-3 md:grid-cols-4">
                    <div className="space-y-1 md:col-span-2">
                      <Label className="text-xs">New Version Title</Label>
                      <Input
                        placeholder="e.g. V2 Strength Focus"
                        value={newTitle}
                        onChange={(e) => setNewTitle(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">Weeks</Label>
                      <Input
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
                        <Plus className="size-4" />
                        {versions.length > 0 ? "New Version" : "Create V1"}
                      </Button>
                    </div>
                  </div>
                </PermissionGuard>

                {versions.length === 0 ? (
                  <p className="text-muted-foreground text-sm">
                    No template versions yet. Create V1 to open the Program Builder.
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
                              V{v.versionNumber} — {v.title}
                            </span>
                            <Badge
                              variant={v.status === "published" ? "default" : "outline"}
                              className="capitalize"
                            >
                              {v.status}
                            </Badge>
                          </div>
                          <div className="text-muted-foreground text-xs">
                            {v.durationWeeks} weeks · {v.weekCount} built weeks · {v.sessionCount}{" "}
                            sessions · {v.assignmentCount} member snapshots
                          </div>
                        </div>
                        <Button asChild size="sm" variant="outline">
                          <Link
                            to="/training-programs/$programId/builder"
                            params={{ programId }}
                            search={{ versionId: v.id }}
                          >
                            <Wrench className="size-4" />
                            {v.status === "draft" ? "Edit in Builder" : "View Snapshot"}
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
                <CardTitle className="text-base">Linked Group Classes ({p.classes.length})</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                <p className="text-muted-foreground text-xs">{p.description ?? "No description."}</p>
                {p.classes.map((c) => (
                  <div key={c.id} className="flex justify-between rounded border px-2 py-1.5">
                    <span>{c.name}</span>
                    <Badge variant="outline" className="capitalize">
                      {c.status}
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
