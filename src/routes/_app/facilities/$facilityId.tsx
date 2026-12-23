import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Plus, Trash2 } from "lucide-react";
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
import { facilityKeys } from "@/lib/query-keys";
import {
  addFacilityAvailabilityFn,
  deleteFacilityAvailabilityFn,
  getFacilityFn,
  updateFacilityFn,
} from "@/server/functions/facilities";

export const Route = createFileRoute("/_app/facilities/$facilityId")({
  head: () => ({ meta: [{ title: `Facility Details · ${APP_NAME}` }] }),
  component: FacilityDetailPage,
});

function FacilityDetailPage() {
  const { facilityId } = Route.useParams();
  const queryClient = useQueryClient();
  const [blockStart, setBlockStart] = React.useState("");
  const [blockEnd, setBlockEnd] = React.useState("");
  const [blockType, setBlockType] = React.useState<"blocked" | "maintenance">("blocked");
  const [blockReason, setBlockReason] = React.useState("");

  const q = useQuery({
    queryKey: facilityKeys.detail(facilityId),
    queryFn: () => getFacilityFn({ data: { facilityId } }),
  });

  const statusM = useMutation({
    mutationFn: updateFacilityFn,
    onSuccess: async () => {
      toast.success("Facility updated");
      await queryClient.invalidateQueries({ queryKey: facilityKeys.detail(facilityId) });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const addBlockM = useMutation({
    mutationFn: addFacilityAvailabilityFn,
    onSuccess: async () => {
      toast.success("Availability block added");
      setBlockReason("");
      await queryClient.invalidateQueries({ queryKey: facilityKeys.detail(facilityId) });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const delBlockM = useMutation({
    mutationFn: deleteFacilityAvailabilityFn,
    onSuccess: async () => {
      toast.success("Block removed");
      await queryClient.invalidateQueries({ queryKey: facilityKeys.detail(facilityId) });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const f = q.data;

  return (
    <ProtectedRoute permission="facilities.view" screenCode="SCR-FAC-03">
      <div className="space-y-6">
        <PageHeader
          title={f ? f.name : "Facility"}
          description={f ? `${f.branchName} · ${f.facilityTypeName} · Capacity ${f.capacity}` : ""}
          actions={
            f && (
              <PermissionGuard permission="facilities.update">
                <Select
                  value={f.status}
                  onValueChange={(status) =>
                    statusM.mutate({ data: { facilityId: f.id, status: status as "active" | "maintenance" | "unavailable" | "archived" } })
                  }
                >
                  <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="active">Active</SelectItem>
                    <SelectItem value="maintenance">Maintenance</SelectItem>
                    <SelectItem value="unavailable">Unavailable</SelectItem>
                    <SelectItem value="archived">Archived</SelectItem>
                  </SelectContent>
                </Select>
              </PermissionGuard>
            )
          }
        />

        <Card>
          <CardHeader><CardTitle className="text-base">Availability Blocks &amp; Maintenance Windows</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <PermissionGuard permission="facilities.manage_availability">
              <form
                className="grid grid-cols-1 items-end gap-3 md:grid-cols-5"
                onSubmit={(e) => {
                  e.preventDefault();
                  addBlockM.mutate({
                    data: {
                      facilityId,
                      startsAt: new Date(blockStart).toISOString(),
                      endsAt: new Date(blockEnd).toISOString(),
                      availabilityType: blockType,
                      reason: blockReason || undefined,
                    },
                  });
                }}
              >
                <div className="space-y-1">
                  <Label>Type</Label>
                  <Select value={blockType} onValueChange={(v) => setBlockType(v as typeof blockType)}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="blocked">Blocked</SelectItem>
                      <SelectItem value="maintenance">Maintenance</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label>Starts at</Label>
                  <Input type="datetime-local" value={blockStart} onChange={(e) => setBlockStart(e.target.value)} required />
                </div>
                <div className="space-y-1">
                  <Label>Ends at</Label>
                  <Input type="datetime-local" value={blockEnd} onChange={(e) => setBlockEnd(e.target.value)} required />
                </div>
                <div className="space-y-1">
                  <Label>Reason</Label>
                  <Input value={blockReason} onChange={(e) => setBlockReason(e.target.value)} placeholder="Deep cleaning" />
                </div>
                <Button type="submit" disabled={addBlockM.isPending}>
                  <Plus className="size-4" aria-hidden="true" />
                  Block
                </Button>
              </form>
            </PermissionGuard>
            <DataTable
              data={f?.availabilities ?? []}
              isLoading={q.isPending}
              emptyMessage="No blocked windows."
              columns={[
                { accessorKey: "availabilityType", header: "Type", cell: ({ row }) => <Badge variant="outline" className="capitalize">{row.original.availabilityType}</Badge> },
                { accessorKey: "startsAt", header: "Starts" },
                { accessorKey: "endsAt", header: "Ends" },
                { accessorKey: "reason", header: "Reason", cell: ({ row }) => row.original.reason ?? "—" },
                {
                  id: "del",
                  header: "",
                  cell: ({ row }) => (
                    <PermissionGuard permission="facilities.manage_availability">
                      <Button size="sm" variant="ghost" onClick={() => delBlockM.mutate({ data: { id: row.original.id } })}>
                        <Trash2 className="size-4 text-destructive" aria-hidden="true" />
                      </Button>
                    </PermissionGuard>
                  ),
                },
              ]}
            />
          </CardContent>
        </Card>
      </div>
    </ProtectedRoute>
  );
}
