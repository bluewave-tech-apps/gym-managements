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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import { getLocalizedErrorMessage } from "@/lib/i18n-utils";
import { trainerKeys } from "@/lib/query-keys";
import { listBranchesFn } from "@/server/functions/organization";
import {
  createTrainerProfileFn,
  listEmployeesForTrainerFn,
} from "@/server/functions/trainers-admin";

export const Route = createFileRoute("/_app/trainers/new")({
  head: () => ({ meta: [{ title: `New Trainer · ${APP_NAME}` }] }),
  component: NewTrainerPage,
});

function NewTrainerPage() {
  const { t, locale } = useI18n();
  useDocumentTitle("trainers.new.pageTitle");

  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const empsQ = useQuery({
    queryKey: trainerKeys.employees(),
    queryFn: () => listEmployeesForTrainerFn({ data: {} }),
  });
  const branchesQ = useQuery({
    queryKey: ["branches", "list"],
    queryFn: () => listBranchesFn({ data: { page: 1, pageSize: 100 } }),
  });

  const [employeeId, setEmployeeId] = React.useState("");
  const [branchIds, setBranchIds] = React.useState<string[]>([]);
  const [specialization, setSpecialization] = React.useState("");
  const [experienceYears, setExperienceYears] = React.useState("");

  const createM = useMutation({
    mutationFn: createTrainerProfileFn,
    onSuccess: async (res) => {
      toast.success(t("trainers.new.toast.created"));
      await queryClient.invalidateQueries({ queryKey: trainerKeys.all() });
      await navigate({ to: "/trainers/$trainerId", params: { trainerId: res.id } });
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  const toggleBranch = (id: string) =>
    setBranchIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  return (
    <ProtectedRoute permission="trainers.create" screenCode="SCR-TRN-02">
      <div className="mx-auto max-w-2xl space-y-6">
        <PageHeader title={t("trainers.new.title")} description={t("trainers.new.subtitle")} />
        <Card>
          <CardContent className="pt-6">
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                createM.mutate({
                  data: {
                    employeeId,
                    branchIds,
                    specialization: specialization || undefined,
                    experienceYears: experienceYears ? Number(experienceYears) : null,
                  },
                });
              }}
            >
              <div className="space-y-1.5">
                <Label>{t("trainers.new.field.employee")}</Label>
                <Select value={employeeId} onValueChange={setEmployeeId}>
                  <SelectTrigger>
                    <SelectValue placeholder={t("trainers.new.field.employeePlaceholder")} />
                  </SelectTrigger>
                  <SelectContent>
                    {(empsQ.data ?? []).map((e) => (
                      <SelectItem key={e.id} value={e.id}>
                        {e.name} (<span dir="ltr">{e.employeeNumber}</span>)
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>{t("trainers.new.field.branches")}</Label>
                <div className="grid grid-cols-1 gap-2 rounded-md border p-3 sm:grid-cols-2">
                  {(branchesQ.data?.items ?? []).map((b) => (
                    <label key={b.id} className="flex items-center gap-2 text-sm">
                      <Checkbox
                        checked={branchIds.includes(b.id)}
                        onCheckedChange={() => toggleBranch(b.id)}
                      />
                      <span>{b.name}</span>
                    </label>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>{t("trainers.new.field.specialization")}</Label>
                  <Input
                    value={specialization}
                    onChange={(e) => setSpecialization(e.target.value)}
                    placeholder={t("trainers.new.field.specializationPlaceholder")}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>{t("trainers.new.field.experienceYears")}</Label>
                  <Input
                    type="number"
                    dir="ltr"
                    min={0}
                    max={80}
                    value={experienceYears}
                    onChange={(e) => setExperienceYears(e.target.value)}
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void navigate({ to: "/trainers" })}
                >
                  {t("trainers.action.cancel")}
                </Button>
                <Button
                  type="submit"
                  disabled={createM.isPending || !employeeId || branchIds.length === 0}
                >
                  {createM.isPending
                    ? t("trainers.action.creating")
                    : t("trainers.action.create")}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      </div>
    </ProtectedRoute>
  );
}
