import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { ProtectedRoute } from "@/components/auth/permission-guard";
import { DataTable } from "@/components/shared/data-table";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
import { useAuthorization } from "@/hooks/use-permission";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import { formatStatusLabel, getLocalizedErrorMessage } from "@/lib/i18n-utils";
import {
  createPermissionOverrideFn,
  listAssignableUsersFn,
  listPermissionOverridesFn,
  listPermissionsFn,
  revokePermissionOverrideFn,
} from "@/server/functions/rbac";

export const Route = createFileRoute("/_app/rbac/overrides")({
  head: () => ({ meta: [{ title: `Permission Overrides · ${APP_NAME}` }] }),
  component: () => (
    <ProtectedRoute permission="permissions.override">
      <PermissionOverridesPage />
    </ProtectedRoute>
  ),
});

interface OverrideRow {
  id: string;
  userName: string;
  userEmail: string;
  permissionCode: string;
  effect: string;
  scopeType: string;
  branchName: string | null;
  reason: string;
  expiresAt: string | null;
}

function PermissionOverridesPage() {
  useDocumentTitle("rbac.overrides.title");
  const { locale, t } = useI18n();
  const auth = useAuthorization();
  const queryClient = useQueryClient();
  const [open, setOpen] = React.useState(false);
  const [userId, setUserId] = React.useState("");
  const [permissionId, setPermissionId] = React.useState("");
  const [effect, setEffect] = React.useState<"grant" | "deny">("grant");
  const [scopeType, setScopeType] = React.useState<"organization" | "branch">("organization");
  const [branchId, setBranchId] = React.useState("");
  const [reason, setReason] = React.useState("");
  const [expiresAt, setExpiresAt] = React.useState("");

  const query = useQuery({
    queryKey: ["rbac", "overrides"],
    queryFn: () => listPermissionOverridesFn({ data: {} }),
  });
  const usersQuery = useQuery({
    queryKey: ["rbac", "assignable-users"],
    queryFn: () => listAssignableUsersFn({ data: {} }),
    enabled: open,
  });
  const permsQuery = useQuery({
    queryKey: ["rbac", "permissions"],
    queryFn: () => listPermissionsFn(),
    enabled: open,
  });

  const revoke = useMutation({
    mutationFn: revokePermissionOverrideFn,
    onSuccess: async () => {
      toast.success(t("rbac.overrides.revokedToast"));
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["rbac", "overrides"] }),
        queryClient.invalidateQueries({ queryKey: ["authorization"] }),
      ]);
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  const createOverride = useMutation({
    mutationFn: createPermissionOverrideFn,
    onSuccess: async () => {
      toast.success(locale === "ar" ? "تم إنشاء الاستثناء بنجاح" : "Permission override created");
      setOpen(false);
      setUserId("");
      setPermissionId("");
      setReason("");
      setExpiresAt("");
      setBranchId("");
      setScopeType("organization");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["rbac", "overrides"] }),
        queryClient.invalidateQueries({ queryKey: ["authorization"] }),
      ]);
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  const columns = React.useMemo<ColumnDef<OverrideRow>[]>(
    () => [
      { accessorKey: "userName", header: t("rbac.overrides.colUser") },
      {
        accessorKey: "permissionCode",
        header: t("rbac.overrides.colPermission"),
        cell: ({ row }) => (
          <span className="font-mono text-xs" dir="ltr">
            {row.original.permissionCode}
          </span>
        ),
      },
      {
        accessorKey: "effect",
        header: t("rbac.overrides.colEffect"),
        cell: ({ row }) => (
          <Badge variant={row.original.effect === "deny" ? "destructive" : "default"}>
            {formatStatusLabel(row.original.effect, locale, "rbac.overrides.effect")}
          </Badge>
        ),
      },
      {
        accessorKey: "scopeType",
        header: t("rbac.overrides.colScope"),
        cell: ({ row }) => row.original.branchName ?? t("rbac.overrides.scopeOrg"),
      },
      { accessorKey: "reason", header: t("rbac.overrides.colReason") },
      {
        id: "actions",
        header: t("rbac.overrides.colActions"),
        cell: ({ row }) => (
          <Button
            size="sm"
            variant="outline"
            disabled={revoke.isPending}
            onClick={() => revoke.mutate({ data: { assignmentId: row.original.id } })}
          >
            {t("rbac.overrides.revoke")}
          </Button>
        ),
      },
    ],
    [locale, revoke, t],
  );

  if (query.isError) {
    return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("rbac.overrides.title")}
        description={t("rbac.overrides.subtitle")}
        actions={
          <Button onClick={() => setOpen(true)}>
            <Plus className="size-4" aria-hidden="true" />
            {locale === "ar" ? "إضافة استثناء" : "Add Override"}
          </Button>
        }
      />
      <DataTable
        columns={columns}
        data={query.data ?? []}
        isLoading={query.isPending}
        emptyMessage={t("rbac.overrides.empty")}
      />

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {locale === "ar" ? "إنشاء استثناء صلاحية مباشر" : "Create Permission Override"}
            </DialogTitle>
            <DialogDescription>
              {locale === "ar"
                ? "المنع الصريح (Deny) له أولوية على جميع الأدوار والمنح."
                : "Explicit deny overrides always take precedence over roles and grants."}
            </DialogDescription>
          </DialogHeader>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              createOverride.mutate({
                data: {
                  userId,
                  permissionId,
                  effect,
                  scopeType,
                  branchId: scopeType === "branch" ? branchId : null,
                  reason,
                  expiresAt: expiresAt ? new Date(expiresAt).toISOString() : null,
                },
              });
            }}
          >
            <div className="space-y-1.5">
              <Label>{locale === "ar" ? "المستخدم" : "User"}</Label>
              <Select value={userId} onValueChange={setUserId} required>
                <SelectTrigger>
                  <SelectValue placeholder={locale === "ar" ? "اختر مستخدماً" : "Select user"} />
                </SelectTrigger>
                <SelectContent>
                  {(usersQuery.data ?? []).map((u) => (
                    <SelectItem key={u.id} value={u.id}>
                      {u.fullName} ({u.email})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>{locale === "ar" ? "الصلاحية" : "Permission"}</Label>
              <Select value={permissionId} onValueChange={setPermissionId} required>
                <SelectTrigger>
                  <SelectValue placeholder={locale === "ar" ? "اختر صلاحية" : "Select permission"} />
                </SelectTrigger>
                <SelectContent>
                  {(permsQuery.data ?? []).map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      <span className="font-mono text-xs">{p.code}</span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>{locale === "ar" ? "التأثير" : "Effect"}</Label>
                <Select value={effect} onValueChange={(v) => setEffect(v as "grant" | "deny")}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="grant">{locale === "ar" ? "منح (Grant)" : "Grant"}</SelectItem>
                    <SelectItem value="deny">{locale === "ar" ? "منع (Deny)" : "Deny"}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>{locale === "ar" ? "النطاق" : "Scope"}</Label>
                <Select
                  value={scopeType}
                  onValueChange={(v) => {
                    setScopeType(v as "organization" | "branch");
                    if (v === "organization") setBranchId("");
                  }}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="organization">{t("rbac.overrides.scopeOrg")}</SelectItem>
                    <SelectItem value="branch">{locale === "ar" ? "فرع محدد" : "Specific Branch"}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            {scopeType === "branch" ? (
              <div className="space-y-1.5">
                <Label>{locale === "ar" ? "الفرع" : "Branch"}</Label>
                <Select value={branchId} onValueChange={setBranchId} required>
                  <SelectTrigger>
                    <SelectValue placeholder={locale === "ar" ? "اختر فرعاً" : "Select branch"} />
                  </SelectTrigger>
                  <SelectContent>
                    {auth.accessibleBranches.map((b) => (
                      <SelectItem key={b.id} value={b.id}>
                        {b.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : null}
            <div className="space-y-1.5">
              <Label htmlFor="ovr-expires">
                {locale === "ar" ? "تاريخ الانتهاء (اختياري)" : "Expires at (optional)"}
              </Label>
              <Input
                id="ovr-expires"
                type="datetime-local"
                value={expiresAt}
                onChange={(e) => setExpiresAt(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ovr-reason">{locale === "ar" ? "السبب (إلزامي)" : "Reason (required)"}</Label>
              <Textarea
                id="ovr-reason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                minLength={5}
                required
                rows={3}
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                {t("common.cancel")}
              </Button>
              <Button
                type="submit"
                disabled={
                  createOverride.isPending ||
                  !userId ||
                  !permissionId ||
                  reason.trim().length < 5 ||
                  (scopeType === "branch" && !branchId)
                }
              >
                {createOverride.isPending ? t("common.saving") : locale === "ar" ? "حفظ الاستثناء" : "Save Override"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
