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
import { getErrorMessage } from "@/lib/errors";
import { classKeys, programKeys } from "@/lib/query-keys";
import { createClassFn, listClassCatalogsFn } from "@/server/functions/classes";
import { listTrainingProgramsFn } from "@/server/functions/training-programs";

export const Route = createFileRoute("/_app/classes/new")({
  head: () => ({ meta: [{ title: `New Class · ${APP_NAME}` }] }),
  component: NewClassPage,
});

function NewClassPage() {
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
      toast.success("Class created");
      await qc.invalidateQueries({ queryKey: classKeys.all() });
      await navigate({ to: "/classes/$classId", params: { classId: res.id } });
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  return (
    <ProtectedRoute permission="classes.create" screenCode="SCR-CLS-02">
      <div className="mx-auto max-w-2xl space-y-6">
        <PageHeader title="New Class Definition" description="Configure defaults used when creating schedules and sessions." />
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
                  <Label>Training Program</Label>
                  <Select value={programId} onValueChange={setProgramId}>
                    <SelectTrigger><SelectValue placeholder="Program" /></SelectTrigger>
                    <SelectContent>
                      {(programsQ.data ?? []).map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label>Category</Label>
                  <Select value={categoryId} onValueChange={setCategoryId}>
                    <SelectTrigger><SelectValue placeholder="Category" /></SelectTrigger>
                    <SelectContent>
                      {(catalogsQ.data?.categories ?? []).map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label>Class Type</Label>
                  <Select value={classTypeId} onValueChange={setClassTypeId}>
                    <SelectTrigger><SelectValue placeholder="Type" /></SelectTrigger>
                    <SelectContent>
                      {(catalogsQ.data?.types ?? []).map((t) => <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label>Code</Label>
                  <Input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="YOGA-101" required />
                </div>
                <div className="space-y-1.5">
                  <Label>Name</Label>
                  <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Vinyasa Yoga" required />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-4">
                <div className="space-y-1.5">
                  <Label>Duration (min)</Label>
                  <Input type="number" min={5} max={480} value={durationMinutes} onChange={(e) => setDurationMinutes(Number(e.target.value))} required />
                </div>
                <div className="space-y-1.5">
                  <Label>Min Capacity</Label>
                  <Input type="number" min={1} max={1000} value={minCapacity} onChange={(e) => setMinCapacity(Number(e.target.value))} required />
                </div>
                <div className="space-y-1.5">
                  <Label>Max Capacity</Label>
                  <Input type="number" min={1} max={1000} value={maxCapacity} onChange={(e) => setMaxCapacity(Number(e.target.value))} required />
                </div>
              </div>
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={requiresFacility} onCheckedChange={(c) => setRequiresFacility(Boolean(c))} />
                <span>Requires facility / room assignment when scheduling</span>
              </label>
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => void navigate({ to: "/classes" })}>Cancel</Button>
                <Button type="submit" disabled={createM.isPending || !programId || !categoryId || !classTypeId}>Create class</Button>
              </div>
            </form>
          </CardContent>
        </Card>
      </div>
    </ProtectedRoute>
  );
}
