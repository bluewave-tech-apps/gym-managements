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
import { facilityKeys } from "@/lib/query-keys";
import { listBranchesFn } from "@/server/functions/organization";
import { createFacilityFn, listFacilityTypesFn } from "@/server/functions/facilities";

export const Route = createFileRoute("/_app/facilities/new")({
  head: () => ({ meta: [{ title: `New Facility · ${APP_NAME}` }] }),
  component: NewFacilityPage,
});

function NewFacilityPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const branchesQ = useQuery({
    queryKey: ["branches", "list"],
    queryFn: () => listBranchesFn({ data: { page: 1, pageSize: 100 } }),
  });
  const typesQ = useQuery({
    queryKey: facilityKeys.types(),
    queryFn: () => listFacilityTypesFn({ data: {} }),
  });

  const [branchId, setBranchId] = React.useState("");
  const [facilityTypeId, setFacilityTypeId] = React.useState("");
  const [code, setCode] = React.useState("");
  const [name, setName] = React.useState("");
  const [capacity, setCapacity] = React.useState(20);
  const [areaSqm, setAreaSqm] = React.useState("");

  const createM = useMutation({
    mutationFn: createFacilityFn,
    onSuccess: async (res) => {
      toast.success("Facility created");
      await queryClient.invalidateQueries({ queryKey: facilityKeys.all() });
      await navigate({ to: "/facilities/$facilityId", params: { facilityId: res.id } });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  return (
    <ProtectedRoute permission="facilities.create" screenCode="SCR-FAC-02">
      <div className="mx-auto max-w-2xl space-y-6">
        <PageHeader title="New Facility" description="Add a room, studio, pool, or training zone." />
        <Card>
          <CardContent className="pt-6">
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                createM.mutate({
                  data: {
                    branchId,
                    facilityTypeId,
                    code: code.toUpperCase(),
                    name,
                    capacity,
                    areaSqm: areaSqm ? Number(areaSqm) : null,
                    status: "active",
                  },
                });
              }}
            >
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>Branch</Label>
                  <Select value={branchId} onValueChange={setBranchId}>
                    <SelectTrigger><SelectValue placeholder="Select branch" /></SelectTrigger>
                    <SelectContent>
                      {(branchesQ.data?.items ?? []).map((b) => (
                        <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label>Facility Type</Label>
                  <Select value={facilityTypeId} onValueChange={setFacilityTypeId}>
                    <SelectTrigger><SelectValue placeholder="Select type" /></SelectTrigger>
                    <SelectContent>
                      {(typesQ.data ?? []).map((t) => (
                        <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>Code</Label>
                  <Input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="STUDIO-A" required />
                </div>
                <div className="space-y-1.5">
                  <Label>Name</Label>
                  <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Studio A" required />
                </div>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>Max Capacity</Label>
                  <Input type="number" min={1} max={2000} value={capacity} onChange={(e) => setCapacity(Number(e.target.value))} required />
                </div>
                <div className="space-y-1.5">
                  <Label>Area (sqm, optional)</Label>
                  <Input type="number" step="0.1" value={areaSqm} onChange={(e) => setAreaSqm(e.target.value)} />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="outline" onClick={() => void navigate({ to: "/facilities" })}>Cancel</Button>
                <Button type="submit" disabled={createM.isPending || !branchId || !facilityTypeId}>
                  {createM.isPending ? "Creating…" : "Create facility"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      </div>
    </ProtectedRoute>
  );
}
