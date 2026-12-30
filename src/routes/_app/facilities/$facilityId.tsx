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
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import {
  formatLocaleDateTime,
  formatLocaleNumber,
  formatStatusLabel,
  getLocalizedErrorMessage,
} from "@/lib/i18n-utils";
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
  useDocumentTitle("facilities.detail.title");
  const { locale, t } = useI18n();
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
      toast.success(t("facilities.toast.updated"));
      await queryClient.invalidateQueries({ queryKey: facilityKeys.detail(facilityId) });
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  const addBlockM = useMutation({
    mutationFn: addFacilityAvailabilityFn,
    onSuccess: async () => {
      toast.success(t("facilities.toast.blockAdded"));
      setBlockReason("");
      await queryClient.invalidateQueries({ queryKey: facilityKeys.detail(facilityId) });
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  const delBlockM = useMutation({
    mutationFn: deleteFacilityAvailabilityFn,
    onSuccess: async () => {
      toast.success(t("facilities.toast.blockRemoved"));
      await queryClient.invalidateQueries({ queryKey: facilityKeys.detail(facilityId) });
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const f = q.data;

  return (
    <ProtectedRoute permission="facilities.view" screenCode="SCR-FAC-03">
      <div className="space-y-6">
        <PageHeader
          title={f ? f.name : t("facilities.detail.fallbackTitle")}
          description={
            f
              ? t("facilities.detail.description", {
                  branch: f.branchName,
                  type: f.facilityTypeName,
                  capacity: formatLocaleNumber(f.capacity, locale),
                })
              : ""
          }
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
                    <SelectItem value="active">{t("facilities.status.active")}</SelectItem>
                    <SelectItem value="maintenance">{t("facilities.status.maintenance")}</SelectItem>
                    <SelectItem value="unavailable">{t("facilities.status.unavailable")}</SelectItem>
                    <SelectItem value="archived">{t("facilities.status.archived")}</SelectItem>
                  </SelectContent>
                </Select>
              </PermissionGuard>
            )
          }
        />

        <Card>
          <CardHeader><CardTitle className="text-base">{t("facilities.availability.title")}</CardTitle></CardHeader>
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
                  <Label>{t("facilities.availability.type")}</Label>
                  <Select value={blockType} onValueChange={(v) => setBlockType(v as typeof blockType)}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="blocked">{t("facilities.availabilityType.blocked")}</SelectItem>
                      <SelectItem value="maintenance">{t("facilities.availabilityType.maintenance")}</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label>{t("facilities.availability.startsAt")}</Label>
                  <Input dir="ltr" type="datetime-local" value={blockStart} onChange={(e) => setBlockStart(e.target.value)} required />
                </div>
                <div className="space-y-1">
                  <Label>{t("facilities.availability.endsAt")}</Label>
                  <Input dir="ltr" type="datetime-local" value={blockEnd} onChange={(e) => setBlockEnd(e.target.value)} required />
                </div>
                <div className="space-y-1">
                  <Label>{t("facilities.availability.reason")}</Label>
                  <Input value={blockReason} onChange={(e) => setBlockReason(e.target.value)} placeholder={t("facilities.availability.reasonPlaceholder")} />
                </div>
                <Button type="submit" disabled={addBlockM.isPending}>
                  <Plus className="size-4" aria-hidden="true" />
                  {t("facilities.availability.blockAction")}
                </Button>
              </form>
            </PermissionGuard>
            <DataTable
              data={f?.availabilities ?? []}
              isLoading={q.isPending}
              emptyMessage={t("facilities.availability.empty")}
              columns={[
                {
                  accessorKey: "availabilityType",
                  header: t("facilities.availability.type"),
                  cell: ({ row }) => (
                    <Badge variant="outline">
                      {formatStatusLabel(row.original.availabilityType, locale, "facilities.availabilityType")}
                    </Badge>
                  ),
                },
                {
                  accessorKey: "startsAt",
                  header: t("facilities.availability.starts"),
                  cell: ({ row }) => (
                    <span dir="ltr" className="inline-block tabular-nums">
                      {formatLocaleDateTime(row.original.startsAt, locale)}
                    </span>
                  ),
                },
                {
                  accessorKey: "endsAt",
                  header: t("facilities.availability.ends"),
                  cell: ({ row }) => (
                    <span dir="ltr" className="inline-block tabular-nums">
                      {formatLocaleDateTime(row.original.endsAt, locale)}
                    </span>
                  ),
                },
                { accessorKey: "reason", header: t("facilities.availability.reason"), cell: ({ row }) => row.original.reason ?? "—" },
                {
                  id: "del",
                  header: "",
                  cell: ({ row }) => (
                    <PermissionGuard permission="facilities.manage_availability">
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={t("facilities.availability.removeAria")}
                        onClick={() => delBlockM.mutate({ data: { id: row.original.id } })}
                      >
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
