import * as React from "react";
import { AlertTriangle, CheckCircle2, Copy } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useI18n } from "@/lib/i18n";
import type { AuthorizationBranch } from "@/server/functions/rbac";
import type { DuplicateWarning } from "@/server/functions/members";

export interface MemberFormValues {
  registrationBranchId: string;
  firstName: string;
  lastName: string;
  primaryPhone: string;
  alternativePhone: string;
  email: string;
  nationalId: string;
  address: string;
  dateOfBirth: string;
  gender: "" | "male" | "female" | "other" | "prefer_not_to_say";
  emergencyContactName: string;
  emergencyContactPhone: string;
  notes: string;
  sendInvitation: boolean;
  issueQrCredential: boolean;
}

interface MemberFormProps {
  mode: "create" | "edit";
  branches: AuthorizationBranch[];
  initialValues?: Partial<MemberFormValues>;
  isPending: boolean;
  duplicateWarnings?: DuplicateWarning[];
  onClearWarnings?: () => void;
  onSubmit: (values: MemberFormValues, confirmDuplicateOverride: boolean) => void;
  onCancel?: () => void;
}

export function MemberForm({
  mode,
  branches,
  initialValues,
  isPending,
  duplicateWarnings = [],
  onClearWarnings,
  onSubmit,
  onCancel,
}: MemberFormProps) {
  const { t } = useI18n();
  const [values, setValues] = React.useState<MemberFormValues>({
    registrationBranchId: initialValues?.registrationBranchId ?? branches[0]?.id ?? "",
    firstName: initialValues?.firstName ?? "",
    lastName: initialValues?.lastName ?? "",
    primaryPhone: initialValues?.primaryPhone ?? "",
    alternativePhone: initialValues?.alternativePhone ?? "",
    email: initialValues?.email ?? "",
    nationalId: initialValues?.nationalId ?? "",
    address: initialValues?.address ?? "",
    dateOfBirth: initialValues?.dateOfBirth ?? "",
    gender: initialValues?.gender ?? "",
    emergencyContactName: initialValues?.emergencyContactName ?? "",
    emergencyContactPhone: initialValues?.emergencyContactPhone ?? "",
    notes: initialValues?.notes ?? "",
    sendInvitation: initialValues?.sendInvitation ?? false,
    issueQrCredential: initialValues?.issueQrCredential ?? true,
  });

  const effectiveBranchId = values.registrationBranchId || branches[0]?.id || "";

  const set = <K extends keyof MemberFormValues>(key: K, val: MemberFormValues[K]) =>
    setValues((prev) => ({ ...prev, [key]: val }));

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!values.firstName.trim()) {
      toast.error(t("members.form.errFirstName"));
      return;
    }
    if (mode === "create" && !effectiveBranchId) {
      toast.error(t("members.form.errBranch"));
      return;
    }
    if (values.sendInvitation && !values.email.trim()) {
      toast.error(t("members.form.errInvitationEmail"));
      return;
    }
    onSubmit({ ...values, registrationBranchId: effectiveBranchId }, false);
  };

  return (
    <>
      <form onSubmit={handleSubmit} className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>{t("members.form.personalTitle")}</CardTitle>
            <CardDescription>{t("members.form.personalDescription")}</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            {mode === "create" ? (
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="m-branch">{t("members.form.registrationBranch")}</Label>
                <Select
                  value={effectiveBranchId}
                  onValueChange={(v) => set("registrationBranchId", v)}
                >
                  <SelectTrigger id="m-branch">
                    <SelectValue placeholder={t("members.form.selectBranch")} />
                  </SelectTrigger>
                  <SelectContent>
                    {branches.map((b) => (
                      <SelectItem key={b.id} value={b.id}>
                        {b.name} (<span dir="ltr">{b.branchCode}</span>)
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : null}

            <div className="space-y-1.5">
              <Label htmlFor="m-first">{t("members.form.firstName")}</Label>
              <Input
                id="m-first"
                value={values.firstName}
                onChange={(e) => set("firstName", e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="m-last">{t("members.form.lastName")}</Label>
              <Input
                id="m-last"
                value={values.lastName}
                onChange={(e) => set("lastName", e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="m-phone">{t("members.form.primaryPhone")}</Label>
              <Input
                id="m-phone"
                dir="ltr"
                placeholder="+201001234567"
                value={values.primaryPhone}
                onChange={(e) => set("primaryPhone", e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="m-alt-phone">{t("members.form.alternativePhone")}</Label>
              <Input
                id="m-alt-phone"
                dir="ltr"
                value={values.alternativePhone}
                onChange={(e) => set("alternativePhone", e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="m-email">{t("members.form.email")}</Label>
              <Input
                id="m-email"
                dir="ltr"
                type="email"
                value={values.email}
                onChange={(e) => set("email", e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="m-natid">{t("members.form.nationalId")}</Label>
              <Input
                id="m-natid"
                dir="ltr"
                value={values.nationalId}
                onChange={(e) => set("nationalId", e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="m-dob">{t("members.form.dateOfBirth")}</Label>
              <Input
                id="m-dob"
                dir="ltr"
                type="date"
                value={values.dateOfBirth}
                onChange={(e) => set("dateOfBirth", e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="m-gender">{t("members.form.gender")}</Label>
              <Select
                value={values.gender || "unspecified"}
                onValueChange={(v) =>
                  set("gender", v === "unspecified" ? "" : (v as MemberFormValues["gender"]))
                }
              >
                <SelectTrigger id="m-gender">
                  <SelectValue placeholder={t("members.form.selectGender")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="unspecified">{t("members.gender.unspecified")}</SelectItem>
                  <SelectItem value="male">{t("members.gender.male")}</SelectItem>
                  <SelectItem value="female">{t("members.gender.female")}</SelectItem>
                  <SelectItem value="other">{t("members.gender.other")}</SelectItem>
                  <SelectItem value="prefer_not_to_say">
                    {t("members.gender.prefer_not_to_say")}
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="m-address">{t("members.form.address")}</Label>
              <Input
                id="m-address"
                value={values.address}
                onChange={(e) => set("address", e.target.value)}
              />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t("members.form.emergencyAndNotes")}</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="m-em-name">{t("members.form.emergencyName")}</Label>
              <Input
                id="m-em-name"
                value={values.emergencyContactName}
                onChange={(e) => set("emergencyContactName", e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="m-em-phone">{t("members.form.emergencyPhone")}</Label>
              <Input
                id="m-em-phone"
                dir="ltr"
                value={values.emergencyContactPhone}
                onChange={(e) => set("emergencyContactPhone", e.target.value)}
              />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="m-notes">{t("members.form.notes")}</Label>
              <Textarea
                id="m-notes"
                rows={3}
                value={values.notes}
                onChange={(e) => set("notes", e.target.value)}
              />
            </div>
          </CardContent>
        </Card>

        {mode === "create" ? (
          <Card>
            <CardHeader>
              <CardTitle>{t("members.form.credentialsAndPortal")}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <Label htmlFor="m-qr">{t("members.form.issueQrLabel")}</Label>
                  <p className="text-xs text-muted-foreground">{t("members.form.issueQrHint")}</p>
                </div>
                <Switch
                  id="m-qr"
                  checked={values.issueQrCredential}
                  onCheckedChange={(v) => set("issueQrCredential", v)}
                />
              </div>
              <div className="flex items-center justify-between gap-4">
                <div>
                  <Label htmlFor="m-inv">{t("members.form.sendInvitationLabel")}</Label>
                  <p className="text-xs text-muted-foreground">
                    {t("members.form.sendInvitationHint")}
                  </p>
                </div>
                <Switch
                  id="m-inv"
                  checked={values.sendInvitation}
                  onCheckedChange={(v) => set("sendInvitation", v)}
                />
              </div>
            </CardContent>
          </Card>
        ) : null}

        <div className="flex items-center justify-end gap-2">
          {onCancel ? (
            <Button type="button" variant="outline" onClick={onCancel}>
              {t("common.cancel")}
            </Button>
          ) : null}
          <Button type="submit" disabled={isPending}>
            {isPending
              ? t("members.form.saving")
              : mode === "create"
                ? t("members.form.registerButton")
                : t("members.form.saveChanges")}
          </Button>
        </div>
      </form>

      <Dialog
        open={duplicateWarnings.length > 0}
        onOpenChange={(open) => {
          if (!open) onClearWarnings?.();
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="size-5 text-amber-500" aria-hidden="true" />
              {t("members.form.duplicateTitle")}
            </DialogTitle>
            <DialogDescription>{t("members.form.duplicateDescription")}</DialogDescription>
          </DialogHeader>
          <ul className="space-y-2 text-sm">
            {duplicateWarnings.map((w) => (
              <li key={`${w.field}-${w.existingMemberId}`} className="rounded-md border p-2">
                {t("members.form.duplicateMatch", {
                  field: t(`members.duplicateField.${w.field}`, w.field),
                  name: w.existingFullName,
                  code: w.existingMemberNumber,
                })}
              </li>
            ))}
          </ul>
          <DialogFooter>
            <Button variant="outline" onClick={onClearWarnings}>
              {t("common.cancel")}
            </Button>
            <Button
              disabled={isPending}
              onClick={() => {
                onClearWarnings?.();
                onSubmit({ ...values, registrationBranchId: effectiveBranchId }, true);
              }}
            >
              {t("members.form.registerAnyway")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** One-time banner displaying a freshly issued opaque QR token. */
export function IssuedQrTokenBanner({ token, onDismiss }: { token: string; onDismiss?: () => void }) {
  const { t } = useI18n();
  return (
    <Card className="border-emerald-500/40 bg-emerald-500/5">
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-base">
          <CheckCircle2 className="size-5 text-emerald-600" aria-hidden="true" />
          {t("members.qr.bannerTitle")}
        </CardTitle>
        <CardDescription>{t("members.qr.bannerDescription")}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap items-center gap-2">
        <code
          dir="ltr"
          className="flex-1 rounded border bg-background px-3 py-2 font-mono text-xs break-all"
        >
          {token}
        </code>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => {
            void navigator.clipboard.writeText(token);
            toast.success(t("members.qr.tokenCopied"));
          }}
        >
          <Copy className="size-4" aria-hidden="true" />
          {t("members.qr.copyToken")}
        </Button>
        {onDismiss ? (
          <Button type="button" size="sm" variant="ghost" onClick={onDismiss}>
            {t("pwa.dismiss")}
          </Button>
        ) : null}
      </CardContent>
    </Card>
  );
}
