import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, KeyRound, Plus, ShieldAlert, ShieldCheck, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import {
  ResetEmployeeMfaDialog,
  ResetEmployeePasswordDialog,
} from "@/features/employees/components/admin-security-action-dialogs";
import {
  ApprovalStatusBadge,
  EmailDeliveryBadge,
  EmployeeStatusBadge,
  InvitationStatusBadge,
  MfaStatusBadge,
} from "@/features/employees/components/employee-status-badges";
import {
  ResendInvitationDialog,
  RevokeInvitationDialog,
} from "@/features/employees/components/invitation-actions-dialog";
import { employeeFormOptionsQueryOptions, employeeKeys } from "@/features/employees/queries";
import { useAuthorization } from "@/hooks/use-permission";
import { useI18n } from "@/lib/i18n";
import { formatLocaleDateTime, getLocalizedErrorMessage } from "@/lib/i18n-utils";
import {
  approveEmployeeFn,
  assignEmployeeBranchFn,
  endEmployeeBranchAssignmentFn,
  setEmployeeStatusFn,
  updateEmployeeFn,
} from "@/server/functions/employees";
import { assignUserRoleFn, revokeUserRoleFn } from "@/server/functions/rbac";

type DetailData = Awaited<ReturnType<typeof import("@/server/functions/employees").getEmployeeDetailFn>>;

export function EmployeeDetailTabs({
  detail,
  onRefresh,
}: {
  detail: DetailData;
  onRefresh: () => void;
}) {
  const { locale, t } = useI18n();
  const auth = useAuthorization();
  const queryClient = useQueryClient();
  const optionsQuery = useQuery(employeeFormOptionsQueryOptions());

  const { profile, security } = detail;

  const canUpdate = auth.hasPermission("employees.update");
  const canApprove = auth.hasPermission("employees.requests.review");
  const canSuspend = auth.hasPermission("employees.suspend");
  const canTerminate = auth.hasPermission("employees.terminate");
  const canAssignBranches = auth.hasPermission("employees.branches.assign");
  const canAssignRoles = auth.hasPermission("employees.roles.assign");
  const canInvite = auth.hasPermission("employees.invite");
  const canResetPw = auth.hasPermission("employees.reset_password");
  const canManageMfa = auth.hasPermission("employees.manage_mfa");

  // Edit profile state
  const [editOpen, setEditOpen] = React.useState(false);
  const [editTitle, setEditTitle] = React.useState(profile.jobTitle);
  const [editPhone, setEditPhone] = React.useState(profile.phone ?? "");
  const [editType, setEditType] = React.useState(profile.employmentType);
  const [editDept, setEditDept] = React.useState(profile.departmentId ?? "__none__");

  // Status dialog
  const [statusTarget, setStatusTarget] = React.useState<"active" | "suspended" | "terminated" | null>(null);
  const [statusReason, setStatusReason] = React.useState("");
  const [terminationDate, setTerminationDate] = React.useState("");

  const openStatusDialog = (target: "active" | "suspended" | "terminated") => {
    setStatusTarget(target);
    setStatusReason("");
    if (target === "terminated") {
      const todayIso = new Date().toISOString().slice(0, 10);
      setTerminationDate(
        profile.hireDate && profile.hireDate > todayIso ? profile.hireDate : todayIso,
      );
    } else {
      setTerminationDate("");
    }
  };

  // Role assign dialog
  const [roleDialogOpen, setRoleDialogOpen] = React.useState(false);
  const [newRoleId, setNewRoleId] = React.useState("");
  const [newRoleScope, setNewRoleScope] = React.useState<"organization" | "branch">("branch");
  const [newRoleBranch, setNewRoleBranch] = React.useState(profile.primaryBranchId ?? "");

  // Branch assign dialog
  const [branchDialogOpen, setBranchDialogOpen] = React.useState(false);
  const [newBranchId, setNewBranchId] = React.useState("");
  const [newBranchPrimary, setNewBranchPrimary] = React.useState(false);

  // Security dialogs
  const [resetPwOpen, setResetPwOpen] = React.useState(false);
  const [resetMfaOpen, setResetMfaOpen] = React.useState(false);
  const [resendInv, setResendInv] = React.useState<{ id: string; email: string } | null>(null);
  const [revokeInv, setRevokeInv] = React.useState<{ id: string; email: string } | null>(null);

  const [permSearch, setPermSearch] = React.useState("");

  const invalidateAll = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: employeeKeys.detail(profile.id) }),
      queryClient.invalidateQueries({ queryKey: employeeKeys.lists() }),
      queryClient.invalidateQueries({ queryKey: ["authorization"] }),
    ]);
    onRefresh();
  };

  const approveMutation = useMutation({
    mutationFn: approveEmployeeFn,
    onSuccess: async () => {
      toast.success(locale === "ar" ? "تم اعتماد الموظف وتفعيله" : "Employee approved and activated");
      await invalidateAll();
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  const updateMutation = useMutation({
    mutationFn: updateEmployeeFn,
    onSuccess: async () => {
      toast.success(locale === "ar" ? "تم تحديث البيانات" : "Employee updated");
      setEditOpen(false);
      await invalidateAll();
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  const statusMutation = useMutation({
    mutationFn: setEmployeeStatusFn,
    onSuccess: async () => {
      toast.success(locale === "ar" ? "تم تحديث حالة الموظف" : "Employee status updated");
      setStatusTarget(null);
      setStatusReason("");
      setTerminationDate("");
      await invalidateAll();
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  const assignRoleMutation = useMutation({
    mutationFn: assignUserRoleFn,
    onSuccess: async () => {
      toast.success(locale === "ar" ? "تم تعيين الدور" : "Role assigned");
      setRoleDialogOpen(false);
      await invalidateAll();
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  const revokeRoleMutation = useMutation({
    mutationFn: revokeUserRoleFn,
    onSuccess: async () => {
      toast.success(locale === "ar" ? "تم سحب الدور" : "Role revoked");
      await invalidateAll();
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  const assignBranchMutation = useMutation({
    mutationFn: assignEmployeeBranchFn,
    onSuccess: async () => {
      toast.success(locale === "ar" ? "تم تعيين الفرع" : "Branch assigned");
      setBranchDialogOpen(false);
      await invalidateAll();
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  const endBranchMutation = useMutation({
    mutationFn: endEmployeeBranchAssignmentFn,
    onSuccess: async () => {
      toast.success(locale === "ar" ? "تم إنهاء تعيين الفرع" : "Branch assignment ended");
      await invalidateAll();
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  const filteredPerms = detail.effectivePermissions.filter(
    (p) =>
      !permSearch.trim() ||
      p.code.toLowerCase().includes(permSearch.trim().toLowerCase()) ||
      p.moduleName.toLowerCase().includes(permSearch.trim().toLowerCase()),
  );

  return (
    <>
      <Tabs defaultValue="profile" className="space-y-4">
        <TabsList className="flex h-auto flex-wrap justify-start gap-1">
          <TabsTrigger value="profile">{t("emp.detail.tabProfile")}</TabsTrigger>
          <TabsTrigger value="roles">{t("emp.detail.tabRoles")}</TabsTrigger>
          <TabsTrigger value="permissions">{t("emp.detail.tabPermissions")}</TabsTrigger>
          <TabsTrigger value="branches">{t("emp.detail.tabBranches")}</TabsTrigger>
          <TabsTrigger value="security">{t("emp.detail.tabSecurity")}</TabsTrigger>
          <TabsTrigger value="invitations">{t("emp.detail.tabInvitations")}</TabsTrigger>
          <TabsTrigger value="audit">{t("emp.detail.tabAudit")}</TabsTrigger>
        </TabsList>

        {/* TAB 1: Profile */}
        <TabsContent value="profile" className="space-y-4">
          <Card>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle>{profile.fullName}</CardTitle>
                <CardDescription dir="ltr">{profile.employeeNumber}</CardDescription>
              </div>
              <div className="flex flex-wrap gap-2">
                {canApprove && profile.approvalStatus === "pending" && profile.userId ? (
                  <Button
                    size="sm"
                    onClick={() => approveMutation.mutate({ data: { employeeId: profile.id } })}
                    disabled={approveMutation.isPending}
                  >
                    <CheckCircle2 className="size-4" aria-hidden="true" />
                    {t("emp.approve")}
                  </Button>
                ) : null}
                {canUpdate && profile.status !== "terminated" ? (
                  <Button size="sm" variant="outline" onClick={() => setEditOpen(true)}>
                    {t("common.edit")}
                  </Button>
                ) : null}
                {canSuspend && profile.status === "active" ? (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => openStatusDialog("suspended")}
                  >
                    {t("emp.suspend")}
                  </Button>
                ) : null}
                {canSuspend && profile.status === "suspended" ? (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => openStatusDialog("active")}
                  >
                    {t("emp.reinstate")}
                  </Button>
                ) : null}
                {canTerminate && profile.status !== "terminated" ? (
                  <Button
                    size="sm"
                    variant="destructive"
                    onClick={() => openStatusDialog("terminated")}
                  >
                    {t("emp.terminate")}
                  </Button>
                ) : null}
              </div>
            </CardHeader>
            <CardContent className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <div className="text-xs text-muted-foreground">{t("emp.wizard.email")}</div>
                <div dir="ltr">{profile.email ?? "(masked)"}</div>
              </div>
              <div>
                <div className="text-xs text-muted-foreground">{t("emp.wizard.phone")}</div>
                <div dir="ltr">{profile.phone ?? "—"}</div>
              </div>
              <div>
                <div className="text-xs text-muted-foreground">{t("emp.wizard.jobTitle")}</div>
                <div>{profile.jobTitle}</div>
              </div>
              <div>
                <div className="text-xs text-muted-foreground">{t("emp.wizard.department")}</div>
                <div>{profile.departmentName ?? "—"}</div>
              </div>
              <div>
                <div className="text-xs text-muted-foreground">{t("emp.wizard.primaryBranch")}</div>
                <div>{profile.primaryBranchName ?? "—"}</div>
              </div>
              <div>
                <div className="text-xs text-muted-foreground">{t("emp.wizard.employmentType")}</div>
                <div className="capitalize">{profile.employmentType.replace("_", " ")}</div>
              </div>
              <div>
                <div className="text-xs text-muted-foreground">{t("emp.colStatus")}</div>
                <EmployeeStatusBadge status={profile.status} />
              </div>
              <div>
                <div className="text-xs text-muted-foreground">{t("emp.colApproval")}</div>
                <ApprovalStatusBadge status={profile.approvalStatus} />
              </div>
              <div>
                <div className="text-xs text-muted-foreground">{t("emp.wizard.hireDate")}</div>
                <div>{profile.hireDate ?? "—"}</div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* TAB 2: Assigned Roles */}
        <TabsContent value="roles" className="space-y-4">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <CardTitle className="text-base">{t("emp.detail.tabRoles")}</CardTitle>
              {canAssignRoles && profile.userId ? (
                <Button size="sm" onClick={() => setRoleDialogOpen(true)}>
                  <Plus className="size-4" aria-hidden="true" />
                  {t("emp.wizard.addRole")}
                </Button>
              ) : null}
            </CardHeader>
            <CardContent>
              {!profile.userId ? (
                <p className="text-sm text-muted-foreground">
                  {locale === "ar"
                    ? "الحساب غير مفعل بعد. ستظهر الأدوار بعد قبول الدعوة."
                    : "Account not yet activated. Intended roles will activate upon invitation acceptance."}
                </p>
              ) : detail.roleAssignments.length === 0 ? (
                <p className="text-sm text-muted-foreground">—</p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("emp.colRole")}</TableHead>
                      <TableHead>{locale === "ar" ? "النطاق" : "Scope"}</TableHead>
                      <TableHead>{locale === "ar" ? "الصلاحيات" : "Permissions"}</TableHead>
                      <TableHead />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {detail.roleAssignments.map((ra) => (
                      <TableRow key={ra.id}>
                        <TableCell className="font-medium">{ra.roleName}</TableCell>
                        <TableCell>
                          <Badge variant="outline">
                            {ra.scopeType === "branch"
                              ? ra.branchName ?? "Branch"
                              : t("emp.wizard.scopeOrg")}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          <span className="text-xs text-muted-foreground">
                            {ra.permissionCodes.length}
                          </span>
                        </TableCell>
                        <TableCell className="text-end">
                          {canAssignRoles ? (
                            <Button
                              size="icon-sm"
                              variant="ghost"
                              onClick={() =>
                                revokeRoleMutation.mutate({ data: { assignmentId: ra.id } })
                              }
                            >
                              <Trash2 className="size-4 text-destructive" />
                            </Button>
                          ) : null}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* TAB 3: Effective Permissions */}
        <TabsContent value="permissions" className="space-y-4">
          <Card>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
              <CardTitle className="text-base">{t("emp.detail.tabPermissions")}</CardTitle>
              <Input
                className="max-w-xs"
                placeholder={locale === "ar" ? "بحث في الصلاحيات..." : "Search permissions..."}
                value={permSearch}
                onChange={(e) => setPermSearch(e.target.value)}
              />
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Permission</TableHead>
                    <TableHead>Origin</TableHead>
                    <TableHead>Effective</TableHead>
                    <TableHead>Reason</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredPerms.map((p) => (
                    <TableRow key={p.code}>
                      <TableCell>
                        <div className="font-mono text-xs" dir="ltr">
                          {p.code}
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap gap-1">
                          {p.inherited ? (
                            <Badge variant="outline">{t("emp.detail.permInherited")}</Badge>
                          ) : null}
                          {p.overrideEffect === "grant" ? (
                            <Badge variant="default">{t("emp.detail.permGrant")}</Badge>
                          ) : null}
                          {p.overrideEffect === "deny" ? (
                            <Badge variant="destructive">{t("emp.detail.permDeny")}</Badge>
                          ) : null}
                          {!p.inherited && !p.overrideEffect ? (
                            <span className="text-xs text-muted-foreground">—</span>
                          ) : null}
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge variant={p.allowed ? "default" : "secondary"}>
                          {p.allowed ? "Allow" : "Deny"}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">{p.reason}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        {/* TAB 4: Branches */}
        <TabsContent value="branches" className="space-y-4">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <CardTitle className="text-base">{t("emp.detail.tabBranches")}</CardTitle>
              {canAssignBranches ? (
                <Button size="sm" onClick={() => setBranchDialogOpen(true)}>
                  <Plus className="size-4" aria-hidden="true" />
                  {locale === "ar" ? "تعيين فرع" : "Assign Branch"}
                </Button>
              ) : null}
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{locale === "ar" ? "الفرع" : "Branch"}</TableHead>
                    <TableHead>{t("emp.colStatus")}</TableHead>
                    <TableHead>{locale === "ar" ? "رئيسي" : "Primary"}</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {detail.branchAssignments.map((ba) => (
                    <TableRow key={ba.id}>
                      <TableCell>
                        {ba.branchName} ({ba.branchCode})
                      </TableCell>
                      <TableCell>
                        <Badge variant={ba.status === "active" ? "default" : "outline"}>
                          {ba.status}
                        </Badge>
                      </TableCell>
                      <TableCell>{ba.isPrimary ? "Primary" : "—"}</TableCell>
                      <TableCell className="text-end">
                        {canAssignBranches && ba.status === "active" && !ba.isPrimary ? (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              endBranchMutation.mutate({ data: { assignmentId: ba.id } })
                            }
                          >
                            {locale === "ar" ? "إنهاء" : "End"}
                          </Button>
                        ) : null}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        {/* TAB 5: Account Security */}
        <TabsContent value="security" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <ShieldCheck className="size-5" aria-hidden="true" />
                {t("emp.detail.tabSecurity")}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 text-sm">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <div className="text-xs text-muted-foreground">Account Status</div>
                  <Badge variant="outline">{security.accountStatus}</Badge>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground">MFA</div>
                  <MfaStatusBadge enrolled={security.mfaEnrolled} hasAccount={Boolean(profile.userId)} />
                </div>
                <div>
                  <div className="text-xs text-muted-foreground">Password Change Required</div>
                  <Badge variant={security.mustChangePassword ? "destructive" : "outline"}>
                    {security.mustChangePassword ? "Required" : "OK"}
                  </Badge>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground">{t("emp.colLastLogin")}</div>
                  <div>
                    {security.lastLoginAt ? formatLocaleDateTime(security.lastLoginAt, locale) : "—"}
                  </div>
                </div>
              </div>
              {profile.userId ? (
                <div className="flex flex-wrap gap-2 pt-2">
                  {canResetPw ? (
                    <Button variant="outline" onClick={() => setResetPwOpen(true)}>
                      <KeyRound className="size-4" aria-hidden="true" />
                      {t("emp.detail.resetPassword")}
                    </Button>
                  ) : null}
                  {canManageMfa ? (
                    <Button variant="destructive" onClick={() => setResetMfaOpen(true)}>
                      <ShieldAlert className="size-4" aria-hidden="true" />
                      {t("emp.detail.resetMfa")}
                    </Button>
                  ) : null}
                </div>
              ) : null}
            </CardContent>
          </Card>
        </TabsContent>

        {/* TAB 6: Invitations */}
        <TabsContent value="invitations" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t("emp.detail.tabInvitations")}</CardTitle>
            </CardHeader>
            <CardContent>
              {detail.invitations.length === 0 ? (
                <p className="text-sm text-muted-foreground">—</p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Email</TableHead>
                      <TableHead>{t("emp.colStatus")}</TableHead>
                      <TableHead>Delivery</TableHead>
                      <TableHead>Resends</TableHead>
                      <TableHead>Expires</TableHead>
                      <TableHead />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {detail.invitations.map((inv) => (
                      <TableRow key={inv.id}>
                        <TableCell dir="ltr">{inv.email}</TableCell>
                        <TableCell>
                          <InvitationStatusBadge status={inv.status} />
                        </TableCell>
                        <TableCell>
                          <div className="space-y-0.5">
                            <EmailDeliveryBadge status={inv.emailDeliveryStatus} />
                            {inv.emailLastError ? (
                              <div
                                className="max-w-44 truncate text-[10px] text-destructive"
                                title={inv.emailLastError}
                              >
                                {inv.emailLastError}
                              </div>
                            ) : null}
                          </div>
                        </TableCell>
                        <TableCell>{inv.resendCount}</TableCell>
                        <TableCell>{formatLocaleDateTime(inv.expiresAt, locale)}</TableCell>
                        <TableCell className="flex justify-end gap-1">
                          {canInvite && (inv.status === "pending" || inv.status === "expired") ? (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => setResendInv({ id: inv.id, email: inv.email })}
                            >
                              {t("emp.invitations.resend")}
                            </Button>
                          ) : null}
                          {canInvite && inv.status === "pending" ? (
                            <Button
                              size="sm"
                              variant="destructive"
                              onClick={() => setRevokeInv({ id: inv.id, email: inv.email })}
                            >
                              {t("emp.invitations.revoke")}
                            </Button>
                          ) : null}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* TAB 7: Audit History */}
        <TabsContent value="audit" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t("emp.detail.tabAudit")}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {detail.auditLogs.map((a) => (
                <div key={a.id} className="rounded-md border p-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-xs font-semibold" dir="ltr">
                      {a.action}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {formatLocaleDateTime(a.createdAt, locale)}
                    </span>
                  </div>
                  <div className="text-xs text-muted-foreground">{a.actorName}</div>
                  {a.changes.length > 0 ? (
                    <div className="mt-2 flex flex-wrap gap-2">
                      {a.changes.map((c, idx) => (
                        <Badge key={idx} variant="outline" className="font-mono text-[10px]">
                          {c.fieldName}:{" "}
                          {c.oldValue === null
                            ? "∅"
                            : typeof c.oldValue === "object"
                              ? JSON.stringify(c.oldValue)
                              : String(c.oldValue)}{" "}
                          →{" "}
                          {c.newValue === null
                            ? "∅"
                            : typeof c.newValue === "object"
                              ? JSON.stringify(c.newValue)
                              : String(c.newValue)}
                        </Badge>
                      ))}
                    </div>
                  ) : null}
                </div>
              ))}
              {detail.auditLogs.length === 0 ? (
                <p className="text-sm text-muted-foreground">—</p>
              ) : null}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Edit profile dialog */}
      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("common.edit")}</DialogTitle>
          </DialogHeader>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              updateMutation.mutate({
                data: {
                  employeeId: profile.id,
                  jobTitle: editTitle,
                  phone: editPhone || null,
                  employmentType: editType as "full_time" | "part_time" | "contract" | "intern",
                  departmentId: editDept === "__none__" ? null : editDept,
                },
              });
            }}
          >
            <div className="space-y-1.5">
              <Label>{t("emp.wizard.jobTitle")}</Label>
              <Input value={editTitle} onChange={(e) => setEditTitle(e.target.value)} required />
            </div>
            <div className="space-y-1.5">
              <Label>{t("emp.wizard.phone")}</Label>
              <Input dir="ltr" value={editPhone} onChange={(e) => setEditPhone(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>{t("emp.wizard.department")}</Label>
              <Select value={editDept} onValueChange={setEditDept}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">—</SelectItem>
                  {(optionsQuery.data?.departments ?? []).map((d) => (
                    <SelectItem key={d.id} value={d.id}>
                      {d.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>{t("emp.wizard.employmentType")}</Label>
              <Select value={editType} onValueChange={setEditType}>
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
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setEditOpen(false)}>
                {t("common.cancel")}
              </Button>
              <Button type="submit" disabled={updateMutation.isPending}>
                {t("common.save")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Status transition dialog */}
      <Dialog
        open={Boolean(statusTarget)}
        onOpenChange={(o) => {
          if (!o) {
            setStatusTarget(null);
            setTerminationDate("");
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="capitalize">{statusTarget}</DialogTitle>
          </DialogHeader>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (!statusTarget) return;
              if (
                statusTarget === "terminated" &&
                (!terminationDate || (profile.hireDate && terminationDate < profile.hireDate))
              ) {
                return;
              }
              statusMutation.mutate({
                data: {
                  employeeId: profile.id,
                  status: statusTarget,
                  reason: statusReason,
                  ...(statusTarget === "terminated" ? { terminationDate } : {}),
                },
              });
            }}
          >
            {statusTarget === "terminated" ? (
              <div className="space-y-1.5">
                <Label htmlFor="emp-term-date">{t("emp.terminationDate")}</Label>
                <Input
                  id="emp-term-date"
                  type="date"
                  dir="ltr"
                  value={terminationDate}
                  min={profile.hireDate ?? undefined}
                  onChange={(e) => setTerminationDate(e.target.value)}
                  required
                />
                {profile.hireDate ? (
                  <p className="text-xs text-muted-foreground">
                    {t("emp.terminationDateHint")} ({profile.hireDate})
                  </p>
                ) : null}
              </div>
            ) : null}
            <div className="space-y-1.5">
              <Label>{locale === "ar" ? "السبب (5 أحرف على الأقل)" : "Reason (min 5 chars)"}</Label>
              <Textarea
                value={statusReason}
                onChange={(e) => setStatusReason(e.target.value)}
                minLength={5}
                required
              />
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setStatusTarget(null);
                  setTerminationDate("");
                }}
              >
                {t("common.cancel")}
              </Button>
              <Button
                type="submit"
                variant={statusTarget === "active" ? "default" : "destructive"}
                disabled={
                  statusMutation.isPending ||
                  statusReason.trim().length < 5 ||
                  (statusTarget === "terminated" &&
                    (!terminationDate ||
                      Boolean(profile.hireDate && terminationDate < profile.hireDate)))
                }
              >
                {t("common.confirm")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Assign role dialog */}
      <Dialog open={roleDialogOpen} onOpenChange={setRoleDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("emp.wizard.addRole")}</DialogTitle>
          </DialogHeader>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (!profile.userId || !newRoleId) return;
              assignRoleMutation.mutate({
                data: {
                  userId: profile.userId,
                  roleId: newRoleId,
                  scopeType: newRoleScope,
                  branchId: newRoleScope === "branch" ? newRoleBranch : null,
                },
              });
            }}
          >
            <div className="space-y-1.5">
              <Label>{t("emp.colRole")}</Label>
              <Select value={newRoleId} onValueChange={setNewRoleId} required>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(optionsQuery.data?.roles ?? []).map((r) => (
                    <SelectItem key={r.id} value={r.id}>
                      {r.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>{locale === "ar" ? "النطاق" : "Scope"}</Label>
              <Select
                value={newRoleScope}
                onValueChange={(v) => setNewRoleScope(v as "organization" | "branch")}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="organization">{t("emp.wizard.scopeOrg")}</SelectItem>
                  <SelectItem value="branch">{t("emp.wizard.scopeBranch")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {newRoleScope === "branch" ? (
              <div className="space-y-1.5">
                <Label>{locale === "ar" ? "الفرع" : "Branch"}</Label>
                <Select value={newRoleBranch} onValueChange={setNewRoleBranch} required>
                  <SelectTrigger>
                    <SelectValue />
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
            ) : null}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setRoleDialogOpen(false)}>
                {t("common.cancel")}
              </Button>
              <Button type="submit" disabled={assignRoleMutation.isPending || !newRoleId}>
                {t("common.save")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Assign branch dialog */}
      <Dialog open={branchDialogOpen} onOpenChange={setBranchDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{locale === "ar" ? "تعيين فرع" : "Assign Branch"}</DialogTitle>
          </DialogHeader>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (!newBranchId) return;
              assignBranchMutation.mutate({
                data: {
                  employeeId: profile.id,
                  branchId: newBranchId,
                  isPrimary: newBranchPrimary,
                },
              });
            }}
          >
            <Select value={newBranchId} onValueChange={setNewBranchId} required>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(optionsQuery.data?.branches ?? []).map((b) => (
                  <SelectItem key={b.id} value={b.id}>
                    {b.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={newBranchPrimary}
                onChange={(e) => setNewBranchPrimary(e.target.checked)}
              />
              <span>{locale === "ar" ? "تعيين كفرع رئيسي" : "Set as primary branch"}</span>
            </label>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setBranchDialogOpen(false)}>
                {t("common.cancel")}
              </Button>
              <Button type="submit" disabled={assignBranchMutation.isPending || !newBranchId}>
                {t("common.save")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ResetEmployeePasswordDialog
        open={resetPwOpen}
        onOpenChange={setResetPwOpen}
        employeeId={profile.id}
        employeeName={profile.fullName}
        onCompleted={() => void invalidateAll()}
      />
      <ResetEmployeeMfaDialog
        open={resetMfaOpen}
        onOpenChange={setResetMfaOpen}
        employeeId={profile.id}
        employeeName={profile.fullName}
        onCompleted={() => void invalidateAll()}
      />
      <ResendInvitationDialog
        invitation={resendInv}
        onClose={() => setResendInv(null)}
        onSuccess={() => void invalidateAll()}
      />
      <RevokeInvitationDialog
        invitation={revokeInv}
        onClose={() => setRevokeInv(null)}
        onSuccess={() => void invalidateAll()}
      />
    </>
  );
}
