import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { CheckCircle2, Loader2, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { OneTimeSecretModal } from "@/features/employees/components/admin-security-action-dialogs";
import {
  employeeFormOptionsQueryOptions,
  employeeKeys,
  nextEmployeeNumberQueryOptions,
} from "@/features/employees/queries";
import {
  createEmployeeSchema,
  type PermissionOverrideInput,
  type RoleAssignmentInput,
} from "@/features/employees/schemas";
import { useAuthorization } from "@/hooks/use-permission";
import { useI18n } from "@/lib/i18n";
import { getLocalizedErrorMessage } from "@/lib/i18n-utils";
import { translateValidationError } from "@/lib/i18n/validation";
import { createEmployeeFn } from "@/server/functions/employees";

export function EmployeeOnboardingWizard({
  initialMode = "invite",
}: {
  initialMode?: "invite" | "direct";
}) {
  const { locale, t } = useI18n();
  const auth = useAuthorization();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const canInvite = auth.hasPermission("employees.invite");
  const canAssignRoles = auth.hasPermission("employees.roles.assign");
  const canOverridePerms = auth.hasPermission("permissions.override");

  const optionsQuery = useQuery(employeeFormOptionsQueryOptions());
  const nextNumQuery = useQuery(nextEmployeeNumberQueryOptions());

  // 1. Personal
  const [fullName, setFullName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [phone, setPhone] = React.useState("");

  // 2. Employment
  const [employeeNumber, setEmployeeNumber] = React.useState("");
  const [jobTitle, setJobTitle] = React.useState("");
  const [departmentId, setDepartmentId] = React.useState("__none__");
  const [jobTitleId, setJobTitleId] = React.useState("__none__");
  const [employmentType, setEmploymentType] = React.useState<
    "full_time" | "part_time" | "contract" | "intern"
  >("full_time");
  const [hireDate, setHireDate] = React.useState("");
  const [notes, setNotes] = React.useState("");

  // 3. Branches
  const [primaryBranchId, setPrimaryBranchId] = React.useState("");
  const [additionalBranchIds, setAdditionalBranchIds] = React.useState<string[]>([]);

  // 4. Scoped roles
  const [roleAssignments, setRoleAssignments] = React.useState<RoleAssignmentInput[]>([]);

  // 5. Optional overrides
  const [permissionOverrides, setPermissionOverrides] = React.useState<PermissionOverrideInput[]>([]);

  // 6. Activation
  const [activationMethod, setActivationMethod] = React.useState<
    "invite" | "email_setup_link" | "temp_password"
  >(initialMode === "direct" || !canInvite ? "email_setup_link" : "invite");
  const [saveAsPendingApproval, setSaveAsPendingApproval] = React.useState(false);
  const [invitationMessage, setInvitationMessage] = React.useState("");

  // Post-submit modal for one-time secret / fallback link
  const [postSubmitSecret, setPostSubmitSecret] = React.useState<{
    employeeId: string;
    title: string;
    label: string;
    value: string;
    warning: string;
    expiresAt?: string | null;
  } | null>(null);

  React.useEffect(() => {
    if (nextNumQuery.data?.employeeNumber && !employeeNumber) {
      setEmployeeNumber(nextNumQuery.data.employeeNumber);
    }
  }, [nextNumQuery.data, employeeNumber]);

  React.useEffect(() => {
    if (optionsQuery.data?.branches.length && !primaryBranchId) {
      setPrimaryBranchId(optionsQuery.data.branches[0]!.id);
    }
  }, [optionsQuery.data, primaryBranchId]);

  const createMutation = useMutation({
    mutationFn: createEmployeeFn,
    onSuccess: async (res) => {
      await queryClient.invalidateQueries({ queryKey: employeeKeys.all });

      if (res.temporaryPassword) {
        setPostSubmitSecret({
          employeeId: res.employeeId,
          title: t("emp.tempPw.title"),
          label: locale === "ar" ? "كلمة المرور المؤقتة" : "Temporary Password",
          value: res.temporaryPassword,
          warning: t("emp.tempPw.warning"),
          expiresAt: res.tempPasswordExpiresAt,
        });
        toast.success(locale === "ar" ? "تم إنشاء الموظف بنجاح" : "Employee registered successfully");
        return;
      }

      if (res.invitationPath && typeof window !== "undefined") {
        const fullUrl = `${window.location.origin}${res.invitationPath}`;
        setPostSubmitSecret({
          employeeId: res.employeeId,
          title: res.emailDelivered
            ? locale === "ar"
              ? "تم إرسال الدعوة (رابط احتياطي للبيئة المحلية)"
              : "Invitation Sent (Fallback Link)"
            : locale === "ar"
              ? "فشل إرسال البريد — رابط احتياطي"
              : "Email Failed — Copy Fallback Link",
          label: locale === "ar" ? "رابط قبول الدعوة" : "Invitation Link",
          value: fullUrl,
          warning: res.emailError
            ? `${res.emailError} — Share this single-use link securely.`
            : locale === "ar"
              ? "تم تسليم البريد بنجاح. يظهر هذا الرابط في بيئة التطوير فقط."
              : "Email was delivered. This single-use link is shown only in non-production environments.",
        });
        return;
      }

      if (res.setupLink) {
        setPostSubmitSecret({
          employeeId: res.employeeId,
          title: res.emailDelivered
            ? locale === "ar"
              ? "تم إرسال رابط الإعداد"
              : "Setup Link Sent (Fallback)"
            : locale === "ar"
              ? "فشل إرسال البريد — رابط الإعداد"
              : "Email Failed — Copy Setup Link",
          label: locale === "ar" ? "رابط إعداد الحساب" : "Account Setup Link",
          value: res.setupLink,
          warning: res.emailError
            ? `${res.emailError} — Share this one-time link securely.`
            : locale === "ar"
              ? "تم إرسال رابط الإعداد للموظف."
              : "Setup email delivered. Copyable link is shown only in non-production.",
        });
        return;
      }

      toast.success(
        activationMethod === "invite"
          ? locale === "ar"
            ? "تم إرسال دعوة الموظف"
            : "Invitation sent to employee"
          : locale === "ar"
            ? "تم تسجيل الموظف بنجاح"
            : "Employee registered successfully",
      );
      await navigate({ to: "/employees/$employeeId", params: { employeeId: res.employeeId } });
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  if (optionsQuery.isPending) return <Skeleton className="h-[32rem] w-full" />;
  const opts = optionsQuery.data;
  if (!opts) return null;

  const toggleAdditionalBranch = (branchId: string) => {
    setAdditionalBranchIds((prev) =>
      prev.includes(branchId) ? prev.filter((id) => id !== branchId) : [...prev, branchId],
    );
  };

  const addRoleRow = () => {
    const firstRole = opts.roles[0];
    if (!firstRole) return;
    setRoleAssignments((prev) => [
      ...prev,
      {
        roleId: firstRole.id,
        scopeType: primaryBranchId ? "branch" : "organization",
        branchId: primaryBranchId || null,
      },
    ]);
  };

  const addOverrideRow = () => {
    const firstPerm = opts.permissions[0];
    if (!firstPerm) return;
    setPermissionOverrides((prev) => [
      ...prev,
      {
        permissionId: firstPerm.id,
        effect: "grant",
        scopeType: "organization",
        branchId: null,
        reason: "Explicit onboarding override",
      },
    ]);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (createMutation.isPending) return;

    const payload = {
      employeeNumber: employeeNumber.trim() || undefined,
      primaryBranchId,
      additionalBranchIds: additionalBranchIds.filter((b) => b !== primaryBranchId),
      departmentId: departmentId === "__none__" ? null : departmentId,
      jobTitleId: jobTitleId === "__none__" ? null : jobTitleId,
      jobTitle: jobTitle.trim(),
      employmentType,
      hireDate: hireDate || null,
      notes: notes.trim() || null,
      onboardingMode: activationMethod === "invite" ? ("invite" as const) : ("admin_create" as const),
      activationMethod,
      saveAsPendingApproval: activationMethod === "invite" ? false : saveAsPendingApproval,
      invitationMessage:
        activationMethod === "invite" && invitationMessage.trim()
          ? invitationMessage.trim()
          : null,
      email: email.trim(),
      fullName: fullName.trim(),
      phone: phone.trim() || null,
      roleIds: [],
      roleAssignments,
      permissionOverrides,
    };

    const parsed = createEmployeeSchema.safeParse(payload);
    if (!parsed.success) {
      toast.error(
        parsed.error.issues[0]
          ? translateValidationError(parsed.error.issues[0], locale)
          : "Please check all required fields.",
      );
      return;
    }
    createMutation.mutate({ data: parsed.data });
  };

  const inheritedPermCodes = new Set<string>();
  for (const ra of roleAssignments) {
    const role = opts.roles.find((r) => r.id === ra.roleId);
    role?.permissionCodes.forEach((c) => inheritedPermCodes.add(c));
  }

  return (
    <>
      <form onSubmit={handleSubmit} className="space-y-6 pb-12">
        {/* Section 1: Personal Information */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("emp.wizard.secPersonal")}</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="ew-name">{t("emp.wizard.fullName")} *</Label>
              <Input
                id="ew-name"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ew-email">{t("emp.wizard.email")} *</Label>
              <Input
                id="ew-email"
                type="email"
                dir="ltr"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ew-phone">{t("emp.wizard.phone")}</Label>
              <Input
                id="ew-phone"
                dir="ltr"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
            </div>
          </CardContent>
        </Card>

        {/* Section 2: Employment Information */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("emp.wizard.secEmployment")}</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="ew-empnum">{t("emp.wizard.employeeNumber")}</Label>
              <Input
                id="ew-empnum"
                dir="ltr"
                value={employeeNumber}
                onChange={(e) => setEmployeeNumber(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">{t("emp.wizard.employeeNumberHint")}</p>
            </div>
            <div className="space-y-1.5">
              <Label>{t("emp.wizard.department")}</Label>
              <Select value={departmentId} onValueChange={setDepartmentId}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">—</SelectItem>
                  {opts.departments.map((d) => (
                    <SelectItem key={d.id} value={d.id}>
                      {d.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ew-job">{t("emp.wizard.jobTitle")} *</Label>
              <Input
                id="ew-job"
                value={jobTitle}
                onChange={(e) => setJobTitle(e.target.value)}
                required
              />
              {opts.jobTitles.length > 0 ? (
                <Select
                  value={jobTitleId}
                  onValueChange={(v) => {
                    setJobTitleId(v);
                    const match = opts.jobTitles.find((j) => j.id === v);
                    if (match) setJobTitle(match.name);
                  }}
                >
                  <SelectTrigger className="h-8 text-xs">
                    <SelectValue
                      placeholder={locale === "ar" ? "اختيار من القائمة" : "Or pick catalog title"}
                    />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">—</SelectItem>
                    {opts.jobTitles.map((j) => (
                      <SelectItem key={j.id} value={j.id}>
                        {j.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : null}
            </div>
            <div className="space-y-1.5">
              <Label>{t("emp.wizard.employmentType")}</Label>
              <Select
                value={employmentType}
                onValueChange={(v) => setEmploymentType(v as typeof employmentType)}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="full_time">Full-time</SelectItem>
                  <SelectItem value="part_time">Part-time</SelectItem>
                  <SelectItem value="contract">Contract</SelectItem>
                  <SelectItem value="intern">Intern</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ew-hire">{t("emp.wizard.hireDate")}</Label>
              <Input
                id="ew-hire"
                type="date"
                dir="ltr"
                value={hireDate}
                onChange={(e) => setHireDate(e.target.value)}
              />
            </div>
            <div className="space-y-1.5 sm:col-span-3">
              <Label htmlFor="ew-notes">{locale === "ar" ? "ملاحظات" : "Notes"}</Label>
              <Textarea
                id="ew-notes"
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </div>
          </CardContent>
        </Card>

        {/* Section 3: Branch Assignment */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("emp.wizard.secBranches")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="max-w-sm space-y-1.5">
              <Label>{t("emp.wizard.primaryBranch")} *</Label>
              <Select value={primaryBranchId} onValueChange={setPrimaryBranchId} required>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {opts.branches.map((b) => (
                    <SelectItem key={b.id} value={b.id}>
                      {b.name} ({b.branchCode})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {opts.branches.length > 1 ? (
              <div className="space-y-2">
                <Label>{t("emp.wizard.additionalBranches")}</Label>
                <div className="grid gap-2 sm:grid-cols-3">
                  {opts.branches
                    .filter((b) => b.id !== primaryBranchId)
                    .map((b) => (
                      <label
                        key={b.id}
                        className="flex cursor-pointer items-center gap-2 rounded-md border p-2.5 text-sm"
                      >
                        <Checkbox
                          checked={additionalBranchIds.includes(b.id)}
                          onCheckedChange={() => toggleAdditionalBranch(b.id)}
                        />
                        <span>{b.name}</span>
                      </label>
                    ))}
                </div>
              </div>
            ) : null}
          </CardContent>
        </Card>

        {/* Section 4: Role Assignment */}
        {canAssignRoles ? (
          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <div>
                <CardTitle className="text-base">{t("emp.wizard.secRoles")}</CardTitle>
                <CardDescription>
                  {locale === "ar"
                    ? "تُتحقق صلاحية التفويض لكل دور على الخادم."
                    : "Delegation authority is enforced server-side for every selected role."}
                </CardDescription>
              </div>
              <Button type="button" variant="outline" size="sm" onClick={addRoleRow}>
                <Plus className="size-4" aria-hidden="true" />
                {t("emp.wizard.addRole")}
              </Button>
            </CardHeader>
            <CardContent className="space-y-3">
              {roleAssignments.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  {locale === "ar"
                    ? "لم يتم تعيين أي أدوار بعد. يمكنك إضافتها الآن أو لاحقاً من صفحة التفاصيل."
                    : "No roles selected yet. Assign one or more roles now or later from the employee detail page."}
                </p>
              ) : null}
              {roleAssignments.map((ra, idx) => {
                const roleMeta = opts.roles.find((r) => r.id === ra.roleId);
                return (
                  <div key={idx} className="space-y-2 rounded-md border p-3">
                    <div className="grid gap-3 sm:grid-cols-4">
                      <Select
                        value={ra.roleId}
                        onValueChange={(v) =>
                          setRoleAssignments((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, roleId: v } : row)),
                          )
                        }
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {opts.roles.map((r) => (
                            <SelectItem key={r.id} value={r.id}>
                              {r.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>

                      <Select
                        value={ra.scopeType}
                        onValueChange={(v) =>
                          setRoleAssignments((prev) =>
                            prev.map((row, i) =>
                              i === idx
                                ? {
                                    ...row,
                                    scopeType: v as "organization" | "branch",
                                    branchId: v === "branch" ? primaryBranchId || null : null,
                                  }
                                : row,
                            ),
                          )
                        }
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="organization">{t("emp.wizard.scopeOrg")}</SelectItem>
                          <SelectItem value="branch">{t("emp.wizard.scopeBranch")}</SelectItem>
                        </SelectContent>
                      </Select>

                      {ra.scopeType === "branch" ? (
                        <Select
                          value={ra.branchId ?? primaryBranchId}
                          onValueChange={(v) =>
                            setRoleAssignments((prev) =>
                              prev.map((row, i) => (i === idx ? { ...row, branchId: v } : row)),
                            )
                          }
                        >
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {opts.branches.map((b) => (
                              <SelectItem key={b.id} value={b.id}>
                                {b.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      ) : (
                        <div className="flex items-center text-xs text-muted-foreground">
                          {locale === "ar" ? "يشمل جميع الفروع" : "Applies to all branches"}
                        </div>
                      )}

                      <div className="flex justify-end">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          onClick={() =>
                            setRoleAssignments((prev) => prev.filter((_, i) => i !== idx))
                          }
                        >
                          <Trash2 className="size-4 text-destructive" />
                        </Button>
                      </div>
                    </div>
                    {roleMeta ? (
                      <div className="flex flex-wrap gap-1 pt-1">
                        {roleMeta.permissionCodes.slice(0, 8).map((code) => (
                          <Badge key={code} variant="outline" className="font-mono text-[10px]">
                            {code}
                          </Badge>
                        ))}
                        {roleMeta.permissionCodes.length > 8 ? (
                          <Badge variant="secondary" className="text-[10px]">
                            +{roleMeta.permissionCodes.length - 8}
                          </Badge>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </CardContent>
          </Card>
        ) : null}

        {/* Section 5: Additional Permission Overrides */}
        {canOverridePerms ? (
          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <div>
                <CardTitle className="text-base">{t("emp.wizard.secPermissions")}</CardTitle>
                <CardDescription>
                  {locale === "ar"
                    ? "استثناءات صريحة (منح أو منع). المنع الصريح يتفوق دائماً على الأدوار."
                    : "Optional direct grant/deny overrides. Explicit deny always overrides role inheritance."}
                </CardDescription>
              </div>
              <Button type="button" variant="outline" size="sm" onClick={addOverrideRow}>
                <Plus className="size-4" aria-hidden="true" />
                {t("emp.wizard.addOverride")}
              </Button>
            </CardHeader>
            <CardContent className="space-y-3">
              {permissionOverrides.map((ov, idx) => {
                const perm = opts.permissions.find((p) => p.id === ov.permissionId);
                const isInherited = perm ? inheritedPermCodes.has(perm.code) : false;
                return (
                  <div key={idx} className="space-y-2 rounded-md border p-3">
                    <div className="grid gap-3 sm:grid-cols-4">
                      <Select
                        value={ov.permissionId}
                        onValueChange={(v) =>
                          setPermissionOverrides((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, permissionId: v } : row)),
                          )
                        }
                      >
                        <SelectTrigger className="sm:col-span-2">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {opts.permissions.map((p) => (
                            <SelectItem key={p.id} value={p.id}>
                              <span className="font-mono text-xs">{p.code}</span>
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <Select
                        value={ov.effect}
                        onValueChange={(v) =>
                          setPermissionOverrides((prev) =>
                            prev.map((row, i) =>
                              i === idx ? { ...row, effect: v as "grant" | "deny" } : row,
                            ),
                          )
                        }
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="grant">{t("emp.detail.permGrant")}</SelectItem>
                          <SelectItem value="deny">{t("emp.detail.permDeny")}</SelectItem>
                        </SelectContent>
                      </Select>
                      <div className="flex items-center justify-end gap-2">
                        {isInherited ? (
                          <Badge variant="secondary" className="text-[10px]">
                            {t("emp.detail.permInherited")}
                          </Badge>
                        ) : null}
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          onClick={() =>
                            setPermissionOverrides((prev) => prev.filter((_, i) => i !== idx))
                          }
                        >
                          <Trash2 className="size-4 text-destructive" />
                        </Button>
                      </div>
                    </div>
                    <Input
                      placeholder={locale === "ar" ? "سبب الاستثناء (إلزامي)" : "Override reason (min 5 chars)"}
                      value={ov.reason}
                      onChange={(e) =>
                        setPermissionOverrides((prev) =>
                          prev.map((row, i) => (i === idx ? { ...row, reason: e.target.value } : row)),
                        )
                      }
                      required
                    />
                  </div>
                );
              })}
            </CardContent>
          </Card>
        ) : null}

        {/* Section 6: Account Activation Method */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("emp.wizard.secActivation")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="grid gap-3 md:grid-cols-3">
              {canInvite ? (
                <button
                  type="button"
                  onClick={() => setActivationMethod("invite")}
                  className={`rounded-lg border p-4 text-start transition ${
                    activationMethod === "invite"
                      ? "border-primary bg-primary/5 ring-1 ring-primary"
                      : "hover:bg-muted/40"
                  }`}
                >
                  <div className="font-medium text-sm">{t("emp.wizard.activationInvite")}</div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {t("emp.wizard.activationInviteDesc")}
                  </p>
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => setActivationMethod("email_setup_link")}
                className={`rounded-lg border p-4 text-start transition ${
                  activationMethod === "email_setup_link"
                    ? "border-primary bg-primary/5 ring-1 ring-primary"
                    : "hover:bg-muted/40"
                }`}
              >
                <div className="font-medium text-sm">{t("emp.wizard.activationSetupLink")}</div>
                <p className="mt-1 text-xs text-muted-foreground">
                  {t("emp.wizard.activationSetupLinkDesc")}
                </p>
              </button>
              <button
                type="button"
                onClick={() => setActivationMethod("temp_password")}
                className={`rounded-lg border p-4 text-start transition ${
                  activationMethod === "temp_password"
                    ? "border-primary bg-primary/5 ring-1 ring-primary"
                    : "hover:bg-muted/40"
                }`}
              >
                <div className="font-medium text-sm">{t("emp.wizard.activationTempPw")}</div>
                <p className="mt-1 text-xs text-muted-foreground">
                  {t("emp.wizard.activationTempPwDesc")}
                </p>
              </button>
            </div>

            {activationMethod === "invite" ? (
              <div className="space-y-1.5 pt-2">
                <Label htmlFor="ew-msg">{t("emp.wizard.inviteMessage")}</Label>
                <Textarea
                  id="ew-msg"
                  rows={2}
                  maxLength={1000}
                  value={invitationMessage}
                  onChange={(e) => setInvitationMessage(e.target.value)}
                />
              </div>
            ) : (
              <div className="flex items-center justify-between rounded-md border p-3">
                <div>
                  <Label htmlFor="ew-pending">{t("emp.wizard.savePending")}</Label>
                  <p className="text-xs text-muted-foreground">{t("emp.wizard.savePendingDesc")}</p>
                </div>
                <Switch
                  id="ew-pending"
                  checked={saveAsPendingApproval}
                  onCheckedChange={setSaveAsPendingApproval}
                />
              </div>
            )}
          </CardContent>
        </Card>

        {/* Section 7: Review & Confirmation */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("emp.wizard.secReview")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <div className="text-xs text-muted-foreground">{t("emp.wizard.fullName")}</div>
                <div className="font-medium">{fullName || "—"}</div>
              </div>
              <div>
                <div className="text-xs text-muted-foreground">{t("emp.wizard.email")}</div>
                <div className="font-mono text-xs" dir="ltr">
                  {email || "—"}
                </div>
              </div>
              <div>
                <div className="text-xs text-muted-foreground">{t("emp.wizard.employeeNumber")}</div>
                <div className="font-mono text-xs" dir="ltr">
                  {employeeNumber || "(auto)"}
                </div>
              </div>
              <div>
                <div className="text-xs text-muted-foreground">{t("emp.colRole")}</div>
                <div>{roleAssignments.length} assigned</div>
              </div>
            </div>
            <Separator />
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <CheckCircle2 className="size-4 text-emerald-600" aria-hidden="true" />
                <span>
                  {locale === "ar"
                    ? "تُفرض المصادقة الثنائية (MFA) وتعيين كلمة المرور على الخادم عند أول تسجيل دخول."
                    : "Mandatory password setup and TOTP MFA enrollment are enforced server-side on first login."}
                </span>
              </div>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void navigate({ to: "/employees" })}
                >
                  {t("common.cancel")}
                </Button>
                <Button type="submit" disabled={createMutation.isPending}>
                  {createMutation.isPending ? (
                    <>
                      <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                      {t("common.saving")}
                    </>
                  ) : activationMethod === "invite" ? (
                    t("emp.wizard.submitInvite")
                  ) : (
                    t("emp.wizard.submitDirect")
                  )}
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      </form>

      <OneTimeSecretModal
        open={Boolean(postSubmitSecret)}
        title={postSubmitSecret?.title}
        secretLabel={postSubmitSecret?.label}
        secretValue={postSubmitSecret?.value ?? null}
        warning={postSubmitSecret?.warning}
        expiresAt={postSubmitSecret?.expiresAt}
        onClose={() => {
          const id = postSubmitSecret?.employeeId;
          setPostSubmitSecret(null);
          if (id) {
            void navigate({ to: "/employees/$employeeId", params: { employeeId: id } });
          }
        }}
      />
    </>
  );
}
