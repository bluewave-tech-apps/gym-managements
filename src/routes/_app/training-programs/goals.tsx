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
import { getErrorMessage } from "@/lib/errors";
import { programKeys } from "@/lib/query-keys";
import { createExerciseCatalogItemFn } from "@/server/functions/training-exercises";
import { listTrainingGoalsFn } from "@/server/functions/training-program-versions";

export const Route = createFileRoute("/_app/training-programs/goals")({
  head: () => ({ meta: [{ title: `Training Goals · ${APP_NAME}` }] }),
  component: TrainingGoalsPage,
});

function TrainingGoalsPage() {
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
      toast.success("Training goal created.");
      setCode("");
      setName("");
      setNameAr("");
      void qc.invalidateQueries({ queryKey: programKeys.goals() });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  return (
    <ProtectedRoute permission="training_programs.goals.manage" screenCode="SCR-PRG-07">
      <div className="space-y-6">
        <PageHeader
          title="Training Goals"
          description="Global and custom goals used in program templates and member assessments."
        />
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Add Custom Goal</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 md:grid-cols-4">
            <div className="space-y-1">
              <Label>Code</Label>
              <Input value={code} onChange={(e) => setCode(e.target.value)} placeholder="marathon_prep" />
            </div>
            <div className="space-y-1">
              <Label>Name (EN)</Label>
              <Input value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label>Name (AR)</Label>
              <Input dir="rtl" value={nameAr} onChange={(e) => setNameAr(e.target.value)} />
            </div>
            <div className="flex items-end">
              <Button
                className="w-full"
                disabled={mut.isPending || !code.trim() || !name.trim()}
                onClick={() => mut.mutate()}
              >
                <Plus className="size-4" /> Add Goal
              </Button>
            </div>
          </CardContent>
        </Card>

        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
          {(q.data ?? []).map((g) => (
            <div key={g.id} className="flex items-center justify-between rounded-md border p-3 text-sm">
              <div>
                <div className="font-medium">{g.name}</div>
                <div className="text-muted-foreground text-xs">{g.code}</div>
              </div>
              {g.isGlobal ? (
                <Badge variant="secondary" className="gap-1">
                  <Globe className="size-3" /> Global
                </Badge>
              ) : (
                <Badge variant="outline">Custom</Badge>
              )}
            </div>
          ))}
        </div>
      </div>
    </ProtectedRoute>
  );
}
