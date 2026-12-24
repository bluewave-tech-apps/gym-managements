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
import { getErrorMessage } from "@/lib/errors";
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
      toast.success("Catalog item added.");
      setCode("");
      setName("");
      setNameAr("");
      void qc.invalidateQueries({ queryKey: exerciseKeys.catalogs() });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const renderList = (
    items: Array<{ id: string; code: string; name: string; nameAr: string | null; isGlobal: boolean }>,
  ) => (
    <div className="grid gap-2 md:grid-cols-2 lg:grid-cols-3">
      {items.map((item) => (
        <div key={item.id} className="flex items-center justify-between rounded-md border p-3 text-sm">
          <div>
            <div className="font-medium">{item.name}</div>
            <div className="text-muted-foreground text-xs">{item.code}</div>
          </div>
          {item.isGlobal ? (
            <Badge variant="secondary" className="gap-1">
              <Globe className="size-3" /> Global
            </Badge>
          ) : (
            <Badge variant="outline">Custom</Badge>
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
          title="Exercise Catalogs"
          description="Manage categories, muscle groups, and abstract exercise equipment."
          actions={
            <Button asChild variant="outline" size="sm">
              <Link to="/exercises">
                <ArrowLeft className="size-4 rtl:rotate-180" /> Back to Library
              </Link>
            </Button>
          }
        />

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Add Custom Item</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 md:grid-cols-4">
            <div className="space-y-1">
              <Label>Code</Label>
              <Input value={code} onChange={(e) => setCode(e.target.value)} placeholder="kettlebell_flow" />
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
                <Plus className="size-4" /> Add to {tab.replace("_", " ")}
              </Button>
            </div>
          </CardContent>
        </Card>

        <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)}>
          <TabsList>
            <TabsTrigger value="category">Categories ({q.data?.categories.length ?? 0})</TabsTrigger>
            <TabsTrigger value="muscle_group">Muscle Groups ({q.data?.muscleGroups.length ?? 0})</TabsTrigger>
            <TabsTrigger value="equipment">Equipment ({q.data?.equipment.length ?? 0})</TabsTrigger>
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
