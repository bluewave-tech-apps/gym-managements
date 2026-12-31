import * as React from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  employeeFormOptionsQueryOptions,
  nextEmployeeNumberQueryOptions,
} from "@/features/employees/queries";
import { useI18n } from "@/lib/i18n";
import { getLocalizedErrorMessage } from "@/lib/i18n-utils";
import { reviewRegistrationRequestFn } from "@/server/functions/employees";

export interface RegistrationRequestItem {
  id: string;
  applicantUserId: string;
  applicantName: string;
  applicantEmail: string;
  requestedJobTitle: string;
  requestedBranchId: string | null;
  requestedBranchName: string | null;
}

export function ReviewRequestDialog({
  request,
  mode,
  onClose,
  onSuccess,
}: {
  request: RegistrationRequestItem | null;
  mode: "approve" | "reject";
  onClose: () => void;
  onSuccess: () => void;
}) {
  const { locale, t } = useI18n();
  const optionsQuery = useQuery({
    ...employeeFormOptionsQueryOptions(),
    enabled: Boolean(request) && mode === "approve",
  });
  const nextNumQuery = useQuery({
    ...nextEmployeeNumberQueryOptions(),
    enabled: Boolean(request) && mode === "approve",
  });

  const [employeeNumber, setEmployeeNumber] = React.useState("");
  const [primaryBranchId, setPrimaryBranchId] = React.useState("");
  const [jobTitle, setJobTitle] = React.useState("");
  const [selectedRoleIds, setSelectedRoleIds] = React.useState<string[]>([]);
  const [rejectionReason, setRejectionReason] = React.useState("");

  React.useEffect(() => {
    if (request) {
      setPrimaryBranchId(request.requestedBranchId ?? "");
      setJobTitle(request.requestedJobTitle);
      setSelectedRoleIds([]);
      setRejectionReason("");
    }
  }, [request]);

  React.useEffect(() => {
    if (nextNumQuery.data?.employeeNumber && !employeeNumber) {
      setEmployeeNumber(nextNumQuery.data.employeeNumber);
    }
  }, [nextNumQuery.data, employeeNumber]);

  const mutation = useMutation({
    mutationFn: reviewRegistrationRequestFn,
    onSuccess: (res) => {
      toast.success(
        res.status === "approved"
          ? locale === "ar"
            ? "تمت الموافقة على الطلب وإنشاء الموظف"
            : "Request approved and employee activated"
          : locale === "ar"
            ? "تم رفض الطلب"
            : "Request rejected",
      );
      onClose();
      onSuccess();
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  const toggleRole = (roleId: string) => {
    setSelectedRoleIds((prev) =>
      prev.includes(roleId) ? prev.filter((id) => id !== roleId) : [...prev, roleId],
    );
  };

  return (
    <Dialog open={Boolean(request)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {mode === "approve"
              ? locale === "ar"
                ? "اعتماد طلب تسجيل موظف"
                : "Approve Registration Request"
              : locale === "ar"
                ? "رفض طلب تسجيل موظف"
                : "Reject Registration Request"}
          </DialogTitle>
          <DialogDescription>
            {request ? `${request.applicantName} (${request.applicantEmail})` : ""}
          </DialogDescription>
        </DialogHeader>

        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!request) return;
            if (mode === "reject") {
              mutation.mutate({
                data: {
                  requestId: request.id,
                  decision: "reject",
                  rejectionReason,
                },
              });
            } else {
              mutation.mutate({
                data: {
                  requestId: request.id,
                  decision: "approve",
                  employeeNumber: employeeNumber.trim() || undefined,
                  primaryBranchId,
                  jobTitle,
                  roleAssignments: selectedRoleIds.map((roleId) => ({
                    roleId,
                    scopeType: "branch" as const,
                    branchId: primaryBranchId,
                  })),
                },
              });
            }
          }}
        >
          {mode === "reject" ? (
            <div className="space-y-1.5">
              <Label htmlFor="req-reject-reason">
                {locale === "ar" ? "سبب الرفض (إلزامي)" : "Rejection Reason (required)"}
              </Label>
              <Textarea
                id="req-reject-reason"
                value={rejectionReason}
                onChange={(e) => setRejectionReason(e.target.value)}
                minLength={3}
                required
                rows={3}
              />
            </div>
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="req-emp-num">{t("emp.wizard.employeeNumber")}</Label>
                  <Input
                    id="req-emp-num"
                    dir="ltr"
                    value={employeeNumber}
                    onChange={(e) => setEmployeeNumber(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="req-job-title">{t("emp.wizard.jobTitle")}</Label>
                  <Input
                    id="req-job-title"
                    value={jobTitle}
                    onChange={(e) => setJobTitle(e.target.value)}
                    required
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label>{t("emp.wizard.primaryBranch")}</Label>
                <Select value={primaryBranchId} onValueChange={setPrimaryBranchId} required>
                  <SelectTrigger>
                    <SelectValue placeholder={locale === "ar" ? "اختر الفرع" : "Select branch"} />
                  </SelectTrigger>
                  <SelectContent>
                    {(optionsQuery.data?.branches ?? []).map((b) => (
                      <SelectItem key={b.id} value={b.id}>
                        {b.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>{t("emp.colRole")}</Label>
                <div className="max-h-40 space-y-2 overflow-y-auto rounded-md border p-3">
                  {(optionsQuery.data?.roles ?? []).map((r) => (
                    <label key={r.id} className="flex cursor-pointer items-center gap-2 text-sm">
                      <Checkbox
                        checked={selectedRoleIds.includes(r.id)}
                        onCheckedChange={() => toggleRole(r.id)}
                      />
                      <span>{r.name}</span>
                    </label>
                  ))}
                </div>
              </div>
            </>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t("common.cancel")}
            </Button>
            <Button
              type="submit"
              variant={mode === "reject" ? "destructive" : "default"}
              disabled={
                mutation.isPending ||
                (mode === "reject" ? rejectionReason.trim().length < 3 : !primaryBranchId)
              }
            >
              {mutation.isPending
                ? t("common.saving")
                : mode === "approve"
                  ? t("emp.requests.approve")
                  : t("emp.requests.reject")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
