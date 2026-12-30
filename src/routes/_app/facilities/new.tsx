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
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import { getLocalizedErrorMessage } from "@/lib/i18n-utils";
import { facilityKeys } from "@/lib/query-keys";
import { listBranchesFn } from "@/server/functions/organization";
import { createFacilityFn, listFacilityTypesFn } from "@/server/functions/facilities";

export const Route = createFileRoute("/_app/facilities/new")({
  head: () => ({ meta: [{ title: `New Facility · ${APP_NAME}` }] }),
  component: NewFacilityPage,
});

function NewFacilityPage() {
  useDocumentTitle("facilities.new.title");
  const { locale, t } = useI18n();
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
      toast.success(t("facilities.toast.created"));
      await queryClient.invalidateQueries({ queryKey: facilityKeys.all() });
      await navigate({ to: "/facilities/$facilityId", params: { facilityId: res.id } });
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  return (
    <ProtectedRoute permission="facilities.create" screenCode="SCR-FAC-02">
      <div className="mx-auto max-w-2xl space-y-6">
        <PageHeader title={t("facilities.new.title")} description={t("facilities.new.subtitle")} />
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
                  <Label>{t("facilities.form.branch")}</Label>
                  <Select value={branchId} onValueChange={setBranchId}>
                    <SelectTrigger><SelectValue placeholder={t("facilities.form.selectBranch")} /></SelectTrigger>
                    <SelectContent>
                      {(branchesQ.data?.items ?? []).map((b) => (
                        <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label>{t("facilities.form.facilityType")}</Label>
                  <Select value={facilityTypeId} onValueChange={setFacilityTypeId}>
                    <SelectTrigger><SelectValue placeholder={t("facilities.form.selectType")} /></SelectTrigger>
                    <SelectContent>
                      {(typesQ.data ?? []).map((ft) => (
                        <SelectItem key={ft.id} value={ft.id}>{ft.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>{t("facilities.form.code")}</Label>
                  <Input dir="ltr" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder={t("facilities.form.codePlaceholder")} required />
                </div>
                <div className="space-y-1.5">
                  <Label>{t("facilities.form.name")}</Label>
                  <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={t("facilities.form.namePlaceholder")} required />
                </div>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>{t("facilities.form.maxCapacity")}</Label>
                  <Input dir="ltr" type="number" min={1} max={2000} value={capacity} onChange={(e) => setCapacity(Number(e.target.value))} required />
                </div>
                <div className="space-y-1.5">
                  <Label>{t("facilities.form.areaSqm")}</Label>
                  <Input dir="ltr" type="number" step="0.1" value={areaSqm} onChange={(e) => setAreaSqm(e.target.value)} />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="outline" onClick={() => void navigate({ to: "/facilities" })}>
                  {t("common.cancel")}
                </Button>
                <Button type="submit" disabled={createM.isPending || !branchId || !facilityTypeId}>
                  {createM.isPending ? t("common.creating") : t("facilities.new.submit")}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      </div>
    </ProtectedRoute>
  );
}
