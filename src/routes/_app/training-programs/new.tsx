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
import { getErrorMessage } from "@/lib/errors";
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
      toast.success("Training program created");
      await qc.invalidateQueries({ queryKey: programKeys.all() });
      await navigate({ to: "/training-programs/$programId", params: { programId: res.id } });
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  const seedCatM = useMutation({
    mutationFn: () => ensureDefaultProgramCategoryFn({ data: { code: "group_fitness", name: "Group Fitness" } }),
    onSuccess: async (cat) => {
      await qc.invalidateQueries({ queryKey: programKeys.catalogs() });
      setCategoryId(cat.id);
      toast.success("Default category added");
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  const cats = catalogsQ.data?.categories ?? [];

  return (
    <ProtectedRoute permission="training_programs.create" screenCode="SCR-PRG-02">
      <div className="mx-auto max-w-2xl space-y-6">
        <PageHeader title="New Training Program" description="Create a training program that groups classes." />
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
                  <Label>Category</Label>
                  {cats.length === 0 && (
                    <Button type="button" size="sm" variant="outline" onClick={() => seedCatM.mutate()}>
                      Create default category
                    </Button>
                  )}
                </div>
                <Select value={categoryId} onValueChange={setCategoryId}>
                  <SelectTrigger><SelectValue placeholder="Select category" /></SelectTrigger>
                  <SelectContent>
                    {cats.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label>Code</Label>
                  <Input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="YOGA-PRG" required />
                </div>
                <div className="space-y-1.5">
                  <Label>Name</Label>
                  <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Yoga & Mobility" required />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label>Description</Label>
                <Input value={description} onChange={(e) => setDescription(e.target.value)} />
              </div>
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => void navigate({ to: "/training-programs" })}>Cancel</Button>
                <Button type="submit" disabled={createM.isPending || !categoryId}>Create program</Button>
              </div>
            </form>
          </CardContent>
        </Card>
      </div>
    </ProtectedRoute>
  );
}
