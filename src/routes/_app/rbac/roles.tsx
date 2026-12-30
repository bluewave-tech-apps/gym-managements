import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { PermissionGuard, ProtectedRoute } from "@/components/auth/permission-guard";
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
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createCustomRoleSchema } from "@/features/rbac/schemas";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import { formatLocaleNumber, getLocalizedErrorMessage } from "@/lib/i18n-utils";
import { translateValidationError } from "@/lib/i18n/validation";
import { createCustomRoleFn, listRolesFn } from "@/server/functions/rbac";

export const Route = createFileRoute("/_app/rbac/roles")({
  head: () => ({ meta: [{ title: `Roles · ${APP_NAME}` }] }),
  component: RolesPage,
});

interface RoleRow {
  id: string;
  code: string;
  name: string;
  roleType: string;
  isSystem: boolean;
  permissionIds: string[];
  assignedUsersCount: number;
}

function RolesPage() {
  useDocumentTitle("rbac.roles.title");
  const { locale, t } = useI18n();
  const queryClient = useQueryClient();
  const [open, setOpen] = React.useState(false);
  const [code, setCode] = React.useState("");
  const [name, setName] = React.useState("");
  const [description, setDescription] = React.useState("");

  const query = useQuery({
    queryKey: ["rbac", "roles"],
    queryFn: () => listRolesFn({ data: {} }),
  });

  const createMutation = useMutation({
    mutationFn: createCustomRoleFn,
    onSuccess: async () => {
      toast.success(t("rbac.roles.createdToast"));
      setOpen(false);
      setCode("");
      setName("");
      setDescription("");
      await queryClient.invalidateQueries({ queryKey: ["rbac", "roles"] });
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  const columns = React.useMemo<ColumnDef<RoleRow>[]>(
    () => [
      { accessorKey: "name", header: t("rbac.roles.colRole") },
      {
        accessorKey: "code",
        header: t("rbac.roles.colCode"),
        cell: ({ row }) => (
          <span className="font-mono text-xs" dir="ltr">
            {row.original.code}
          </span>
        ),
      },
      {
        accessorKey: "roleType",
        header: t("rbac.roles.colType"),
        cell: ({ row }) => (
          <Badge variant={row.original.isSystem ? "default" : "secondary"}>
            {row.original.isSystem
              ? t("rbac.roles.typeSystem")
              : t("rbac.roles.typeCustom")}
          </Badge>
        ),
      },
      {
        id: "perms",
        header: t("rbac.roles.colPermissions"),
        cell: ({ row }) =>
          formatLocaleNumber(row.original.permissionIds.length, locale),
      },
      {
        accessorKey: "assignedUsersCount",
        header: t("rbac.roles.colAssignedUsers"),
        cell: ({ row }) =>
          formatLocaleNumber(row.original.assignedUsersCount, locale),
      },
    ],
    [locale, t],
  );

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = createCustomRoleSchema.safeParse({
      code,
      name,
      description: description || undefined,
      permissionIds: [],
    });
    if (!parsed.success) {
      toast.error(
        parsed.error.issues[0]
          ? translateValidationError(parsed.error.issues[0], locale)
          : t("rbac.roles.invalidFields"),
      );
      return;
    }
    createMutation.mutate({ data: parsed.data });
  };

  if (query.isError) {
    return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  }

  return (
    <ProtectedRoute permission="roles.view" screenCode="SCR-RBAC-01">
      <div className="space-y-6">
        <PageHeader
          title={t("rbac.roles.title")}
          description={t("rbac.roles.subtitle")}
          actions={
            <PermissionGuard permission="roles.manage">
              <Dialog open={open} onOpenChange={setOpen}>
                <DialogTrigger asChild>
                  <Button size="sm">
                    <Plus className="size-4" aria-hidden="true" />
                    {t("rbac.roles.newCustomRole")}
                  </Button>
                </DialogTrigger>
                <DialogContent>
                  <DialogHeader>
                    <DialogTitle>{t("rbac.roles.createTitle")}</DialogTitle>
                    <DialogDescription>
                      {t("rbac.roles.createDescription")}
                    </DialogDescription>
                  </DialogHeader>
                  <form onSubmit={handleCreate} className="space-y-4">
                    <div className="space-y-1.5">
                      <Label htmlFor="role-code">{t("rbac.roles.codeLabel")}</Label>
                      <Input
                        id="role-code"
                        dir="ltr"
                        placeholder={t("rbac.roles.codePlaceholder")}
                        value={code}
                        onChange={(e) => setCode(e.target.value.toLowerCase())}
                        required
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="role-name">{t("rbac.roles.nameLabel")}</Label>
                      <Input
                        id="role-name"
                        placeholder={t("rbac.roles.namePlaceholder")}
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        required
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="role-desc">
                        {t("rbac.roles.descriptionLabel")}
                      </Label>
                      <Input
                        id="role-desc"
                        placeholder={t("rbac.roles.descriptionPlaceholder")}
                        value={description}
                        onChange={(e) => setDescription(e.target.value)}
                      />
                    </div>
                    <DialogFooter>
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => setOpen(false)}
                      >
                        {t("common.cancel")}
                      </Button>
                      <Button type="submit" disabled={createMutation.isPending}>
                        {createMutation.isPending
                          ? t("common.creating")
                          : t("rbac.roles.createButton")}
                      </Button>
                    </DialogFooter>
                  </form>
                </DialogContent>
              </Dialog>
            </PermissionGuard>
          }
        />
        <DataTable
          columns={columns}
          data={query.data ?? []}
          isLoading={query.isPending}
          emptyMessage={t("rbac.roles.empty")}
        />
      </div>
    </ProtectedRoute>
  );
}
