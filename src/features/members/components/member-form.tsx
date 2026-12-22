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
      toast.error("First name is required.");
      return;
    }
    if (mode === "create" && !effectiveBranchId) {
      toast.error("Please select a registration branch.");
      return;
    }
    if (values.sendInvitation && !values.email.trim()) {
      toast.error("Email is required to send a member portal invitation.");
      return;
    }
    onSubmit({ ...values, registrationBranchId: effectiveBranchId }, false);
  };

  return (
    <>
      <form onSubmit={handleSubmit} className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>Personal & Identity</CardTitle>
            <CardDescription>
              Walk-in members can be registered immediately without an Auth account or email invitation.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            {mode === "create" ? (
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="m-branch">Registration branch *</Label>
                <Select
                  value={effectiveBranchId}
                  onValueChange={(v) => set("registrationBranchId", v)}
                >
                  <SelectTrigger id="m-branch">
                    <SelectValue placeholder="Select branch" />
                  </SelectTrigger>
                  <SelectContent>
                    {branches.map((b) => (
                      <SelectItem key={b.id} value={b.id}>
                        {b.name} ({b.branchCode})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : null}

            <div className="space-y-1.5">
              <Label htmlFor="m-first">First name *</Label>
              <Input
                id="m-first"
                value={values.firstName}
                onChange={(e) => set("firstName", e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="m-last">Last name</Label>
              <Input
                id="m-last"
                value={values.lastName}
                onChange={(e) => set("lastName", e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="m-phone">Primary phone</Label>
              <Input
                id="m-phone"
                placeholder="+201001234567"
                value={values.primaryPhone}
                onChange={(e) => set("primaryPhone", e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="m-alt-phone">Alternative phone</Label>
              <Input
                id="m-alt-phone"
                value={values.alternativePhone}
                onChange={(e) => set("alternativePhone", e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="m-email">Email</Label>
              <Input
                id="m-email"
                type="email"
                value={values.email}
                onChange={(e) => set("email", e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="m-natid">National ID</Label>
              <Input
                id="m-natid"
                value={values.nationalId}
                onChange={(e) => set("nationalId", e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="m-dob">Date of birth</Label>
              <Input
                id="m-dob"
                type="date"
                value={values.dateOfBirth}
                onChange={(e) => set("dateOfBirth", e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="m-gender">Gender</Label>
              <Select
                value={values.gender || "unspecified"}
                onValueChange={(v) =>
                  set("gender", v === "unspecified" ? "" : (v as MemberFormValues["gender"]))
                }
              >
                <SelectTrigger id="m-gender">
                  <SelectValue placeholder="Select gender" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="unspecified">Not specified</SelectItem>
                  <SelectItem value="male">Male</SelectItem>
                  <SelectItem value="female">Female</SelectItem>
                  <SelectItem value="other">Other</SelectItem>
                  <SelectItem value="prefer_not_to_say">Prefer not to say</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="m-address">Address</Label>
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
            <CardTitle>Emergency Contact & Notes</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="m-em-name">Emergency contact name</Label>
              <Input
                id="m-em-name"
                value={values.emergencyContactName}
                onChange={(e) => set("emergencyContactName", e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="m-em-phone">Emergency contact phone</Label>
              <Input
                id="m-em-phone"
                value={values.emergencyContactPhone}
                onChange={(e) => set("emergencyContactPhone", e.target.value)}
              />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="m-notes">Notes</Label>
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
              <CardTitle>Credentials & Portal</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <Label htmlFor="m-qr">Issue opaque QR credential on registration</Label>
                  <p className="text-xs text-muted-foreground">
                    Zero-PII token shown once immediately after registration.
                  </p>
                </div>
                <Switch
                  id="m-qr"
                  checked={values.issueQrCredential}
                  onCheckedChange={(v) => set("issueQrCredential", v)}
                />
              </div>
              <div className="flex items-center justify-between gap-4">
                <div>
                  <Label htmlFor="m-inv">Send member portal email invitation</Label>
                  <p className="text-xs text-muted-foreground">
                    Optional. Requires a valid email address.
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
              Cancel
            </Button>
          ) : null}
          <Button type="submit" disabled={isPending}>
            {isPending ? "Saving…" : mode === "create" ? "Register Member" : "Save Changes"}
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
              Possible duplicate member found
            </DialogTitle>
            <DialogDescription>
              Organization policy allows overriding duplicate warnings after review.
            </DialogDescription>
          </DialogHeader>
          <ul className="space-y-2 text-sm">
            {duplicateWarnings.map((w) => (
              <li key={`${w.field}-${w.existingMemberId}`} className="rounded-md border p-2">
                <span className="font-medium capitalize">{w.field}:</span> matches{" "}
                <span className="font-medium">{w.existingFullName}</span> ({w.existingMemberNumber})
              </li>
            ))}
          </ul>
          <DialogFooter>
            <Button variant="outline" onClick={onClearWarnings}>
              Cancel
            </Button>
            <Button
              disabled={isPending}
              onClick={() => {
                onClearWarnings?.();
                onSubmit({ ...values, registrationBranchId: effectiveBranchId }, true);
              }}
            >
              Register anyway
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** One-time banner displaying a freshly issued opaque QR token. */
export function IssuedQrTokenBanner({ token, onDismiss }: { token: string; onDismiss?: () => void }) {
  return (
    <Card className="border-emerald-500/40 bg-emerald-500/5">
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-base">
          <CheckCircle2 className="size-5 text-emerald-600" aria-hidden="true" />
          Opaque QR Credential Issued (shown once)
        </CardTitle>
        <CardDescription>
          This token contains zero PII. Only its SHA-256 hash is stored in the database.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap items-center gap-2">
        <code className="flex-1 rounded bg-background px-3 py-2 font-mono text-xs break-all border">
          {token}
        </code>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => {
            void navigator.clipboard.writeText(token);
            toast.success("QR token copied to clipboard");
          }}
        >
          <Copy className="size-4" aria-hidden="true" />
          Copy
        </Button>
        {onDismiss ? (
          <Button type="button" size="sm" variant="ghost" onClick={onDismiss}>
            Dismiss
          </Button>
        ) : null}
      </CardContent>
    </Card>
  );
}
