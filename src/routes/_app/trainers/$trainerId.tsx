import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { PermissionGuard, ProtectedRoute } from "@/components/auth/permission-guard";
import { DataTable } from "@/components/shared/data-table";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { getErrorMessage } from "@/lib/errors";
import { programKeys, trainerKeys } from "@/lib/query-keys";
import { listBranchesFn } from "@/server/functions/organization";
import { listTrainingProgramsFn } from "@/server/functions/training-programs";
import {
  addTrainerAvailabilityFn,
  addTrainerBranchFn,
  addTrainerQualificationFn,
  getTrainerDetailsFn,
} from "@/server/functions/trainers-admin";

export const Route = createFileRoute("/_app/trainers/$trainerId")({
  head: () => ({ meta: [{ title: `Trainer Details · ${APP_NAME}` }] }),
  component: TrainerDetailPage,
});

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function TrainerDetailPage() {
  const { trainerId } = Route.useParams();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: trainerKeys.detail(trainerId), queryFn: () => getTrainerDetailsFn({ data: { trainerId } }) });
  const branchesQ = useQuery({ queryKey: ["branches", "list"], queryFn: () => listBranchesFn({ data: { page: 1, pageSize: 100 } }) });
  const programsQ = useQuery({ queryKey: programKeys.list(), queryFn: () => listTrainingProgramsFn({ data: {} }) });

  const [branchId, setBranchId] = React.useState("");
  const [programId, setProgramId] = React.useState("");
  const [avType, setAvType] = React.useState<"available" | "unavailable">("available");
  const [avDay, setAvDay] = React.useState("0");
  const [avStart, setAvStart] = React.useState("09:00");
  const [avEnd, setAvEnd] = React.useState("17:00");

  const addBrM = useMutation({
    mutationFn: addTrainerBranchFn,
    onSuccess: async () => {
      toast.success("Branch assigned");
      await qc.invalidateQueries({ queryKey: trainerKeys.detail(trainerId) });
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });
  const addQualM = useMutation({
    mutationFn: addTrainerQualificationFn,
    onSuccess: async () => {
      toast.success("Program qualification added");
      await qc.invalidateQueries({ queryKey: trainerKeys.detail(trainerId) });
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });
  const addAvM = useMutation({
    mutationFn: addTrainerAvailabilityFn,
    onSuccess: async () => {
      toast.success("Availability window added");
      await qc.invalidateQueries({ queryKey: trainerKeys.detail(trainerId) });
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const t = q.data;

  return (
    <ProtectedRoute permission="trainers.view" screenCode="SCR-TRN-03">
      <div className="space-y-6">
        <PageHeader
          title={t?.name ?? "Trainer"}
          description={t ? `${t.specialization ?? "General"} · ${t.status}` : ""}
        />

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader><CardTitle className="text-base">Branch Assignments</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              <div className="flex flex-wrap gap-2">
                {(t?.branches ?? []).map((b) => (
                  <Badge key={b.id} variant={b.isPrimary ? "default" : "outline"}>
                    {b.branchName}{b.isPrimary ? " (Primary)" : ""}
                  </Badge>
                ))}
              </div>
              <PermissionGuard permission="trainers.assign_branch">
                <div className="flex gap-2">
                  <Select value={branchId} onValueChange={setBranchId}>
                    <SelectTrigger className="flex-1"><SelectValue placeholder="Assign branch" /></SelectTrigger>
                    <SelectContent>
                      {(branchesQ.data?.items ?? []).map((b) => (
                        <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button size="sm" disabled={!branchId || addBrM.isPending} onClick={() => addBrM.mutate({ data: { trainerId, branchId, isPrimary: false } })}>
                    <Plus className="size-4" aria-hidden="true" />
                    Add
                  </Button>
                </div>
              </PermissionGuard>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle className="text-base">Program Qualifications</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              <div className="flex flex-wrap gap-2">
                {(t?.qualifications ?? []).map((qu) => (
                  <Badge key={qu.id} variant="outline">{qu.programName}</Badge>
                ))}
              </div>
              <PermissionGuard permission="training_programs.assign_trainers">
                <div className="flex gap-2">
                  <Select value={programId} onValueChange={setProgramId}>
                    <SelectTrigger className="flex-1"><SelectValue placeholder="Add qualification" /></SelectTrigger>
                    <SelectContent>
                      {(programsQ.data ?? []).map((p) => (
                        <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button size="sm" disabled={!programId || addQualM.isPending} onClick={() => addQualM.mutate({ data: { trainerId, programId } })}>
                    <Plus className="size-4" aria-hidden="true" />
                    Add
                  </Button>
                </div>
              </PermissionGuard>
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader><CardTitle className="text-base">Weekly Availability &amp; Leave</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <PermissionGuard permission="trainers.manage_availability">
              <form
                className="grid grid-cols-1 items-end gap-3 md:grid-cols-5"
                onSubmit={(e) => {
                  e.preventDefault();
                  addAvM.mutate({
                    data: {
                      trainerId,
                      dayOfWeek: Number(avDay),
                      startTime: avStart,
                      endTime: avEnd,
                      availabilityType: avType,
                    },
                  });
                }}
              >
                <div className="space-y-1">
                  <Label>Day</Label>
                  <Select value={avDay} onValueChange={setAvDay}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {DAYS.map((d, i) => <SelectItem key={d} value={String(i)}>{d}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label>Type</Label>
                  <Select value={avType} onValueChange={(v) => setAvType(v as typeof avType)}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="available">Available</SelectItem>
                      <SelectItem value="unavailable">Unavailable</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label>Start</Label>
                  <Input type="time" value={avStart} onChange={(e) => setAvStart(e.target.value)} />
                </div>
                <div className="space-y-1">
                  <Label>End</Label>
                  <Input type="time" value={avEnd} onChange={(e) => setAvEnd(e.target.value)} />
                </div>
                <Button type="submit" disabled={addAvM.isPending}>
                  <Plus className="size-4" aria-hidden="true" />
                  Add
                </Button>
              </form>
            </PermissionGuard>
            <DataTable
              data={t?.availabilities ?? []}
              isLoading={q.isPending}
              emptyMessage="No availability windows configured."
              columns={[
                {
                  id: "when",
                  header: "Day / Date",
                  cell: ({ row }) =>
                    row.original.specificDate ?? (row.original.dayOfWeek !== null ? DAYS[row.original.dayOfWeek] : "—"),
                },
                { accessorKey: "availabilityType", header: "Type", cell: ({ row }) => <Badge variant={row.original.availabilityType === "available" ? "default" : "destructive"} className="capitalize">{row.original.availabilityType}</Badge> },
                { id: "window", header: "Window", cell: ({ row }) => `${row.original.startTime}–${row.original.endTime}` },
              ]}
            />
          </CardContent>
        </Card>

        <PermissionGuard permission="training_programs.assignments.view">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center justify-between text-base">
                <span>Assigned Member Training Programs</span>
                <Button asChild size="sm" variant="outline">
                  <a href="/program-assignments">View All Assignments</a>
                </Button>
              </CardTitle>
            </CardHeader>
            <CardContent className="text-muted-foreground text-sm">
              Manage active and supporting member training program assignments for this trainer in
              the Program Assignments module.
            </CardContent>
          </Card>
        </PermissionGuard>
      </div>
    </ProtectedRoute>
  );
}
